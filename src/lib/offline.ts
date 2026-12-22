import { supabase } from './supabase';

export interface OfflineOperation {
    id: string;
    action: 'insert' | 'update' | 'delete' | 'upsert';
    table: string;
    data: any;
    filter?: Record<string, any>;
    timestamp: number;
    ownerUserId: string;
    ownerGroupId: string;
}

/**
 * Only explicitly public catalog projections are permitted in shared localStorage cache.
 * Private / tenant / minor / user tables MUST NEVER be persisted in shared caches or queues.
 */
const PUBLIC_CACHE_KEYS = new Set(['locations', 'locations_public']);

const PRIVATE_TABLES = new Set([
    'users',
    'verbali',
    'membri',
    'impostazioni_verbali',
    'lista_attesa',
    'impostazioni_iscrizione',
    'bilancio',
    'cambusa_piani',
    'cambusa_piano_autorizzazioni',
    'cambusa_vincoli_riservati',
    'cambusa_spesa_righe',
    'cambusa_ricette_gruppo',
    'cambusa_prezzi_gruppo',
    'eventi_calendario',
    'storico_eventi',
    'inventario_attrezzi',
    'inventario_luoghi',
    'evento_attrezzi',
    'servizi_trasporto',
    'preventivi_trasporto',
    'storico_prezzi_trasporto',
    'location_private_contacts',
    'notifications',
    'group_invites',
    'backups',
    'segnalazioni_problemi',
]);

const ALLOWED_OFFLINE_QUEUE_TABLES = new Set(['locations']);

const LEGACY_PWA_CACHE_PREFIXES = ['orme-cache-', 'supabase-db-cache'];

export function isPublicCacheKey(key: string): boolean {
    return PUBLIC_CACHE_KEYS.has(key);
}

export function isPrivateTable(table: string): boolean {
    return PRIVATE_TABLES.has(table);
}

// Check network status
export function isOnline(): boolean {
    return typeof navigator !== 'undefined' && navigator.onLine;
}

function safeLocalStorage(): Storage | null {
    try {
        return typeof localStorage !== 'undefined' ? localStorage : null;
    } catch {
        return null;
    }
}

// Track which authenticated user currently owns this browser context
export function setActiveSessionUserId(userId: string | null): void {
    const ls = safeLocalStorage();
    if (!ls) return;
    try {
        if (userId) {
            ls.setItem('orme_active_user_id', userId);
        } else {
            ls.removeItem('orme_active_user_id');
        }
    } catch {
        // ignore storage quota / private mode errors
    }
}

export function getActiveSessionUserId(): string | null {
    const ls = safeLocalStorage();
    if (!ls) return null;
    try {
        return ls.getItem('orme_active_user_id');
    } catch {
        return null;
    }
}

// Local Cache helper — strictly restricted to PUBLIC catalog data
export function getCachedData<T>(key: string): T | null {
    const ls = safeLocalStorage();
    if (!ls) return null;
    if (!isPublicCacheKey(key)) {
        // Actively scrub any legacy private cache entry if still present
        try {
            ls.removeItem(`cache_${key}`);
        } catch {
            // ignore
        }
        return null;
    }
    try {
        const val = ls.getItem(`cache_${key}`);
        return val ? JSON.parse(val) : null;
    } catch {
        return null;
    }
}

export function setCachedData<T>(key: string, data: T): void {
    const ls = safeLocalStorage();
    if (!ls) return;
    if (!isPublicCacheKey(key)) {
        // Never persist private/tenant/user records into shared localStorage cache
        try {
            ls.removeItem(`cache_${key}`);
        } catch {
            // ignore
        }
        return;
    }
    try {
        ls.setItem(`cache_${key}`, JSON.stringify(data));
    } catch {
        // ignore quota errors
    }
}

// Local queue helper
export function getOfflineQueue(): OfflineOperation[] {
    const ls = safeLocalStorage();
    if (!ls) return [];
    try {
        const val = ls.getItem('offline_write_queue');
        if (!val) return [];
        const parsed = JSON.parse(val);
        if (!Array.isArray(parsed)) return [];
        // Strip any legacy untagged or private-table operations immediately
        return parsed.filter((op: any) =>
            op &&
            typeof op.table === 'string' &&
            ALLOWED_OFFLINE_QUEUE_TABLES.has(op.table) &&
            typeof op.ownerUserId === 'string' &&
            op.ownerUserId.length > 0 &&
            typeof op.ownerGroupId === 'string' &&
            op.ownerGroupId.length > 0
        );
    } catch {
        return [];
    }
}

export function setOfflineQueue(queue: OfflineOperation[]): void {
    const ls = safeLocalStorage();
    if (!ls) return;
    try {
        if (!queue || queue.length === 0) {
            ls.removeItem('offline_write_queue');
        } else {
            ls.setItem('offline_write_queue', JSON.stringify(queue));
        }
    } catch {
        // ignore
    }
}

/**
 * Queue an offline write ONLY for explicitly allowed public-domain tables and
 * ONLY when bound to a verified active user + canonical group.
 * Private / tenant / minor tables are NEVER queued offline.
 */
export function enqueueOfflineWrite(
    action: OfflineOperation['action'],
    table: string,
    data: any,
    filter?: Record<string, any>,
    ownerContext?: { userId: string; groupId: string }
): boolean {
    if (!ALLOWED_OFFLINE_QUEUE_TABLES.has(table) || isPrivateTable(table)) {
        return false;
    }
    if (!ownerContext?.userId || !ownerContext?.groupId) {
        return false;
    }

    // Never persist private contact fields inside the offline queue even on locations
    const sanitizedData = data && typeof data === 'object' ? { ...data } : data;
    if (sanitizedData && typeof sanitizedData === 'object') {
        delete sanitizedData.contacts;
        delete sanitizedData.email;
        delete sanitizedData.emails;
    }

    const queue = getOfflineQueue();
    const operation: OfflineOperation = {
        id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
        action,
        table,
        data: sanitizedData,
        filter,
        timestamp: Date.now(),
        ownerUserId: ownerContext.userId,
        ownerGroupId: ownerContext.groupId,
    };
    queue.push(operation);
    setOfflineQueue(queue);

    applyOperationToCache(operation);

    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('offline_queue_changed'));
    }
    return true;
}

/**
 * Purges legacy PWA caches (`orme-cache-*`) and API data caches (`supabase-db-cache`)
 * from Cache Storage so private REST responses can never be served from SW cache.
 */
export async function purgeLegacyPwaCaches(): Promise<string[]> {
    const deleted: string[] = [];
    if (typeof caches === 'undefined') return deleted;
    try {
        const names = await caches.keys();
        for (const name of names) {
            const shouldDelete = LEGACY_PWA_CACHE_PREFIXES.some(prefix => name === prefix || name.startsWith(prefix));
            if (shouldDelete) {
                const ok = await caches.delete(name);
                if (ok) deleted.push(name);
            }
        }
    } catch {
        // ignore CacheStorage errors in restricted environments
    }
    return deleted;
}

/**
 * Clears ALL private/tenant client state on logout, account switch, revocation, or offline exit:
 * - Private `cache_*` keys in localStorage (preserving only UI theme preference & public locations catalog if requested)
 * - Drafts (`verbale_draft_*`), `offline_write_queue`, export metadata, notification prefs, Akela history
 * - sessionStorage
 * - IndexedDB `orme_backup_db`
 * - Legacy / API CacheStorage entries (`supabase-db-cache`, `orme-cache-*`)
 */
export async function clearAllPrivateClientState(options: { keepPublicLocations?: boolean } = {}): Promise<void> {
    const keepPublicLocations = options.keepPublicLocations ?? true;
    const ls = safeLocalStorage();

    if (ls) {
        try {
            const keysToRemove: string[] = [];
            for (let i = 0; i < ls.length; i++) {
                const k = ls.key(i);
                if (!k) continue;

                // Preserve strictly non-sensitive UI theme preferences
                if (k === 'theme' || k === 'orme_theme' || k === 'darkMode') continue;

                // Optionally keep strictly public catalog projection
                if (keepPublicLocations && (k === 'cache_locations' || k === 'cache_locations_public')) continue;

                if (
                    k.startsWith('cache_') ||
                    k.startsWith('verbale_draft_') ||
                    k.startsWith('cambusa_offline::') ||
                    k.startsWith('cambusa_ops::') ||
                    k.startsWith('orme_last_export_') ||
                    k.startsWith('unique_location_view_') ||
                    k.startsWith('akela_') ||
                    k === 'offline_write_queue' ||
                    k === 'orme_notification_preferences' ||
                    k === 'orme_active_user_id' ||
                    k === 'orme_settings'
                ) {
                    keysToRemove.push(k);
                }
            }
            for (const k of keysToRemove) {
                ls.removeItem(k);
            }
        } catch {
            // ignore
        }
    }

    try {
        if (typeof sessionStorage !== 'undefined') {
            sessionStorage.clear();
        }
    } catch {
        // ignore
    }

    // Delete IndexedDB backup handle database
    try {
        if (typeof indexedDB !== 'undefined' && typeof indexedDB.deleteDatabase === 'function') {
            await new Promise<void>((resolve) => {
                try {
                    const req = indexedDB.deleteDatabase('orme_backup_db');
                    req.onsuccess = () => resolve();
                    req.onerror = () => resolve();
                    req.onblocked = () => resolve();
                } catch {
                    resolve();
                }
            });
        }
    } catch {
        // ignore
    }

    await purgeLegacyPwaCaches();

    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('offline_queue_changed'));
    }
}

export interface SyncSessionContext {
    userId: string | null;
    groupId: string | null;
    membershipStatus: string | null;
}

async function resolveCurrentSyncContext(): Promise<SyncSessionContext> {
    try {
        const { data: authData, error: authErr } = await supabase.auth.getUser();
        if (authErr || !authData?.user) {
            return { userId: null, groupId: null, membershipStatus: null };
        }
        const { data: profile, error: profErr } = await supabase
            .from('users')
            .select('id, group_id, membership_status')
            .eq('id', authData.user.id)
            .maybeSingle();

        if (profErr || !profile) {
            return { userId: authData.user.id, groupId: null, membershipStatus: null };
        }
        return {
            userId: profile.id,
            groupId: profile.group_id ? String(profile.group_id) : null,
            membershipStatus: profile.membership_status ?? null,
        };
    } catch {
        return { userId: null, groupId: null, membershipStatus: null };
    }
}

// Synchronize the queue with Supabase — strictly verifying active identity & tenant match
let isSyncing = false;
export async function syncOfflineQueue(
    overrideContext?: SyncSessionContext
): Promise<{ synced: number; dropped: number; failed: number }> {
    if (isSyncing || !isOnline()) return { synced: 0, dropped: 0, failed: 0 };
    const queue = getOfflineQueue();
    if (queue.length === 0) return { synced: 0, dropped: 0, failed: 0 };

    isSyncing = true;
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('offline_sync_status', { detail: 'syncing' }));
    }

    let synced = 0;
    let dropped = 0;
    const failedOperations: OfflineOperation[] = [];

    try {
        const ctx = overrideContext ?? await resolveCurrentSyncContext();

        // If user is logged out, revoked, pending, or without an active canonical group,
        // NEVER sync queued operations — purge them to prevent cross-account / revoked replay.
        if (!ctx.userId || !ctx.groupId || ctx.membershipStatus !== 'attivo') {
            dropped = queue.length;
            setOfflineQueue([]);
            return { synced: 0, dropped, failed: 0 };
        }

        for (const op of queue) {
            // Never auto-sync records belonging to another account or another group
            if (
                op.ownerUserId !== ctx.userId ||
                op.ownerGroupId !== ctx.groupId ||
                !ALLOWED_OFFLINE_QUEUE_TABLES.has(op.table) ||
                isPrivateTable(op.table)
            ) {
                dropped++;
                continue;
            }

            try {
                let error: any = null;

                if (op.action === 'insert') {
                    const res = await supabase.from(op.table).insert(op.data);
                    error = res.error;
                } else if (op.action === 'update') {
                    let query = supabase.from(op.table).update(op.data);
                    if (op.filter) {
                        Object.entries(op.filter).forEach(([k, v]) => {
                            query = query.eq(k, v);
                        });
                    }
                    const res = await query;
                    error = res.error;
                } else if (op.action === 'upsert') {
                    const res = await supabase.from(op.table).upsert(op.data);
                    error = res.error;
                } else if (op.action === 'delete') {
                    let query = supabase.from(op.table).delete();
                    if (op.filter) {
                        Object.entries(op.filter).forEach(([k, v]) => {
                            query = query.eq(k, v);
                        });
                    }
                    const res = await query;
                    error = res.error;
                }

                if (error) {
                    // Authorization / RLS denial (401/403/42501): drop instead of infinite retry
                    const code = String(error.code || '');
                    const status = Number(error.status || 0);
                    if (status === 401 || status === 403 || code === '42501') {
                        dropped++;
                    } else {
                        failedOperations.push(op);
                    }
                } else {
                    synced++;
                }
            } catch {
                failedOperations.push(op);
            }
        }

        setOfflineQueue(failedOperations);
        return { synced, dropped, failed: failedOperations.length };
    } finally {
        isSyncing = false;
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('offline_queue_changed'));
            window.dispatchEvent(new CustomEvent('offline_sync_status', { detail: failedOperations.length > 0 ? 'error' : 'done' }));
        }
    }
}

// Automatically apply queued write operations ONLY to public read cache (locations)
function applyOperationToCache(op: OfflineOperation) {
    if (op.table !== 'locations') return;
    const cacheData = getCachedData<any[]>('locations');
    if (!cacheData) return;

    let updatedCache = [...cacheData];

    if (op.action === 'insert') {
        updatedCache.unshift({ ...op.data, id: op.data?.id || crypto.randomUUID(), created_at: new Date().toISOString() });
    } else if (op.action === 'update') {
        updatedCache = updatedCache.map(item => {
            if (op.filter && matchFilter(item, op.filter)) {
                return { ...item, ...op.data, updated_at: new Date().toISOString() };
            }
            return item;
        });
    } else if (op.action === 'upsert') {
        const matches = op.filter ? updatedCache.filter(item => matchFilter(item, op.filter!)) : [];
        if (matches.length > 0) {
            updatedCache = updatedCache.map(item => {
                if (op.filter && matchFilter(item, op.filter)) {
                    return { ...item, ...op.data };
                }
                return item;
            });
        } else {
            updatedCache.unshift({ ...op.data, id: op.data?.id || crypto.randomUUID() });
        }
    } else if (op.action === 'delete') {
        if (op.filter) {
            updatedCache = updatedCache.filter(item => !matchFilter(item, op.filter!));
        }
    }

    setCachedData('locations', updatedCache);
}

function matchFilter(item: any, filter: Record<string, any>): boolean {
    return Object.entries(filter).every(([k, v]) => {
        const itemVal = item[k] !== undefined ? item[k] : item[camelToSnake(k)];
        return String(itemVal) === String(v);
    });
}

function camelToSnake(str: string): string {
    return str.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
}

// Auto-sync setup on online event (strictly gated by active verified identity inside syncOfflineQueue)
if (typeof window !== 'undefined') {
    window.addEventListener('online', () => {
        syncOfflineQueue().catch(() => {});
    });
}
