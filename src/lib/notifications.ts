import { supabase } from './supabase';
import { getUser } from './data';
import {
    NotificationCategory,
    UserNotificationPreferences,
    DEFAULT_NOTIFICATION_PREFERENCES,
} from '@/types';
import { sendGroupEmailNotification } from './emailNotification';

export interface AppNotification {
    id: string;
    userId: string;
    groupId: string;
    type:
        | 'verbale_saved'
        | 'location_added'
        | 'proposal'
        | 'calendario_evento'
        | 'generic'
        | 'nuovo_capo'
        | 'richiesta_accesso'
        | 'lista_attesa'
        | 'location_updated';
    title: string;
    body: string;
    data?: Record<string, any>;
    isRead: boolean;
    createdAt: string;
}

function mapRow(row: any): AppNotification {
    return {
        id: row.id,
        userId: row.user_id,
        groupId: row.group_id,
        type: row.type,
        title: row.title,
        body: row.body,
        data: row.data,
        isRead: row.is_read,
        createdAt: row.created_at,
    };
}

/** Read preferences from local storage with safe fallback to defaults */
export function getLocalNotificationPreferences(): UserNotificationPreferences {
    try {
        const saved = localStorage.getItem('orme_settings');
        if (saved) {
            const parsed = JSON.parse(saved);
            if (parsed.notificationPreferences) {
                return {
                    ...DEFAULT_NOTIFICATION_PREFERENCES,
                    ...parsed.notificationPreferences,
                };
            }
        }
        const direct = localStorage.getItem('orme_notification_preferences');
        if (direct) {
            return {
                ...DEFAULT_NOTIFICATION_PREFERENCES,
                ...JSON.parse(direct),
            };
        }
    } catch {
        // ignore storage errors
    }
    return DEFAULT_NOTIFICATION_PREFERENCES;
}

/** Save preferences and tone locally to all storage keys */
export function saveLocalNotificationPreferences(prefs: UserNotificationPreferences, tone?: string) {
    try {
        localStorage.setItem('orme_notification_preferences', JSON.stringify(prefs));
        const saved = JSON.parse(localStorage.getItem('orme_settings') || '{}');
        saved.notificationPreferences = prefs;
        if (tone) {
            saved.suonoNotifica = tone;
            saved.notifTone = tone;
            saved.notificationTone = tone;
        }
        localStorage.setItem('orme_settings', JSON.stringify(saved));
    } catch {
        // ignore storage errors
    }
}

/** Fetch all notifications for the current user (most recent first) */
export async function getNotifications(): Promise<AppNotification[]> {
    try {
        const user = await getUser();
        const { data, error } = await supabase
            .from('notifications')
            .select('*')
            .eq('user_id', user.id)
            .order('created_at', { ascending: false })
            .limit(50);
        if (error) return [];
        return (data || []).map(mapRow);
    } catch {
        return [];
    }
}

/** Mark a single notification as read */
export async function markAsRead(id: string): Promise<void> {
    await supabase.from('notifications').update({ is_read: true }).eq('id', id);
}

/** Mark all notifications of the current user as read */
export async function markAllAsRead(): Promise<void> {
    const user = await getUser();
    await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('user_id', user.id)
        .eq('is_read', false);
}

/**
 * Legacy single-user helper kept for compatibility; direct client inserts into `notifications`
 * are blocked by RLS. Server-side RPCs (vote_approve_member, submit_public_waitlist_entry,
 * dispatch_group_in_app_notification) generate notifications securely.
 */
export async function createNotification(
    _userId: string,
    _groupId: string,
    _type: AppNotification['type'],
    _title: string,
    _body: string,
    _data?: Record<string, any>
): Promise<void> {
    // No-op on client: server-side RPCs own notification generation.
}

export async function createNotificationsForGroup(
    groupId: string,
    type: AppNotification['type'],
    title: string,
    body: string,
    data?: Record<string, any>,
    excludeUserId?: string
): Promise<void> {
    await dispatchGroupNotification({
        groupId,
        category: type === 'verbale_saved' ? 'verbali' : 'aggiornamento_luoghi',
        type,
        title,
        body,
        data,
        excludeUserId,
        channels: ['in_app'],
    });
}

export interface DispatchNotificationParams {
    groupId: string;
    groupName?: string;
    category: NotificationCategory;
    type: AppNotification['type'];
    title: string;
    body: string;
    data?: Record<string, any>;
    actionUrl?: string;
    actionLabel?: string;
    excludeUserId?: string;
    channels?: ('in_app' | 'email')[];
    idempotencyKey?: string;
}

/**
 * Dispatcher unificato lato server:
 * - In-app: invoca `dispatch_group_in_app_notification` (verifica membership attiva, gruppo canonico,
 *   preferenze e idempotenza lato DB; nessuna lettura/scrittura diretta di destinatari dal client).
 * - Email: invoca `send-email-notification` con JWT autenticato, idempotenza e destinatari calcolati dal server.
 */
export async function dispatchGroupNotification(params: DispatchNotificationParams): Promise<void> {
    const {
        groupId,
        groupName,
        category,
        type,
        title,
        body,
        data,
        actionUrl,
        actionLabel,
        excludeUserId,
        channels,
        idempotencyKey,
    } = params;
    if (!groupId) return;

    const allowInApp = !channels || channels.includes('in_app');
    const allowEmail = !channels || channels.includes('email');
    const baseKey =
        idempotencyKey ||
        `${type}:${groupId}:${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now()}`;

    try {
        if (allowInApp) {
            await supabase.rpc('dispatch_group_in_app_notification', {
                p_category: category,
                p_type: type,
                p_title: title,
                p_body: body,
                p_data: data ?? null,
                p_exclude_self: Boolean(excludeUserId),
                p_idempotency_key: `inapp:${baseKey}`,
            });
        }

        if (allowEmail) {
            await sendGroupEmailNotification({
                groupId,
                groupName,
                excludeUserId,
                type: (category === 'verbali' ? 'verbale' : category) as any,
                subject: title,
                title,
                body,
                actionUrl,
                actionLabel,
                idempotencyKey: `email:${baseKey}`,
            });
        }
    } catch {
        // Non esporre errori interni di notifica al flusso UI principale
    }
}

/** Synthesize and play a notification chime using native Web Audio API */
export function playNotificationSound(tone: string) {
    try {
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioContextClass) return;
        const ctx = new AudioContextClass();
        if (ctx.state === 'suspended') {
            ctx.resume().catch(() => {});
        }
        const now = ctx.currentTime;

        if (tone === 'scout_horn') {
            const osc1 = ctx.createOscillator();
            const osc2 = ctx.createOscillator();
            const gainNode = ctx.createGain();
            osc1.type = 'sawtooth';
            osc2.type = 'triangle';
            osc1.frequency.setValueAtTime(392, now);
            osc2.frequency.setValueAtTime(440, now);
            gainNode.gain.setValueAtTime(0, now);
            gainNode.gain.linearRampToValueAtTime(0.2, now + 0.05);
            gainNode.gain.setValueAtTime(0.2, now + 0.35);
            gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.6);
            osc1.connect(gainNode);
            osc2.connect(gainNode);
            gainNode.connect(ctx.destination);
            osc1.start(now);
            osc2.start(now);
            osc1.stop(now + 0.6);
            osc2.stop(now + 0.6);
        } else if (tone === 'camp_bell') {
            const bellFreqs = [659.25, 1318.5, 1975.5, 2637];
            const bellDecays = [1.2, 0.9, 0.6, 0.4];
            bellFreqs.forEach((freq, i) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sine';
                osc.frequency.value = freq;
                gain.gain.setValueAtTime(0.12 / (i + 1), now);
                gain.gain.exponentialRampToValueAtTime(0.0001, now + bellDecays[i]);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(now);
                osc.stop(now + bellDecays[i]);
            });
        } else if (tone === 'campfire') {
            const bufferSize = ctx.sampleRate * 0.5;
            const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
            const data = buffer.getChannelData(0);
            for (let i = 0; i < bufferSize; i++) {
                data[i] = Math.random() * 2 - 1;
            }
            const noise = ctx.createBufferSource();
            noise.buffer = buffer;
            const filter = ctx.createBiquadFilter();
            filter.type = 'bandpass';
            filter.frequency.value = 1000;
            const gainNode = ctx.createGain();
            gainNode.gain.setValueAtTime(0.05, now);
            noise.connect(filter);
            filter.connect(gainNode);
            gainNode.connect(ctx.destination);
            noise.start(now);
            noise.stop(now + 0.5);
        } else if (tone === 'nature_birds') {
            const osc = ctx.createOscillator();
            const gainNode = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(2000, now);
            osc.frequency.exponentialRampToValueAtTime(3000, now + 0.1);
            osc.frequency.setValueAtTime(2500, now + 0.12);
            osc.frequency.exponentialRampToValueAtTime(3500, now + 0.22);
            gainNode.gain.setValueAtTime(0, now);
            gainNode.gain.linearRampToValueAtTime(0.15, now + 0.02);
            gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.28);
            osc.connect(gainNode);
            gainNode.connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.28);
        } else if (tone === 'guitar_chord') {
            const freqs = [261.63, 329.63, 392.0, 523.25];
            freqs.forEach((freq, idx) => {
                const osc = ctx.createOscillator();
                const gainNode = ctx.createGain();
                osc.type = 'triangle';
                osc.frequency.value = freq;
                const noteStart = now + idx * 0.05;
                gainNode.gain.setValueAtTime(0, now);
                gainNode.gain.setValueAtTime(0, noteStart);
                gainNode.gain.linearRampToValueAtTime(0.12, noteStart + 0.02);
                gainNode.gain.exponentialRampToValueAtTime(0.001, noteStart + 0.7);
                osc.connect(gainNode);
                gainNode.connect(ctx.destination);
                osc.start(noteStart);
                osc.stop(noteStart + 0.7);
            });
        } else {
            const osc = ctx.createOscillator();
            const gainNode = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(880, now);
            gainNode.gain.setValueAtTime(0, now);
            gainNode.gain.linearRampToValueAtTime(0.15, now + 0.05);
            gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.25);
            osc.connect(gainNode);
            gainNode.connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.25);
        }
    } catch {
        // ignore audio context errors
    }
}
