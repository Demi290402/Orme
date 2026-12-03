import { supabase } from './supabase';

export interface GroupEmailNotificationParams {
    groupId: string;
    groupName?: string;
    excludeUserId?: string;
    type?: 'richiesta_accesso' | 'nuovo_capo' | 'verbale' | 'lista_attesa' | 'aggiornamento_luoghi' | 'generic';
    subject?: string;
    title?: string;
    body: string;
    actionUrl?: string;
    actionLabel?: string;
    idempotencyKey?: string;
}

export interface IssueReportParams {
    userId?: string;
    reporterName: string;
    reporterEmail: string;
    reporterGroup?: string;
    reporterRole?: string;
    category: string;
    title: string;
    description: string;
    deviceInfo?: {
        browser?: string;
        os?: string;
        screenSize?: string;
        currentUrl?: string;
        userAgent?: string;
    };
}

function generateIdempotencyKey(prefix: string): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return `${prefix}:${crypto.randomUUID()}`;
    }
    return `${prefix}:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Invia una notifica email ai destinatari autorizzati della Comunità Capi.
 * - Richiede una sessione JWT autenticata (nessun fallback con anon key).
 * - I destinatari sono calcolati ESCLUSIVAMENTE lato server sul gruppo canonico.
 * - Non espone errori interni del provider email al client.
 */
export async function sendGroupEmailNotification(
    params: GroupEmailNotificationParams
): Promise<{ success: boolean; error?: string; deduplicated?: boolean }> {
    try {
        const { data: sessionData } = await supabase.auth.getSession();
        if (!sessionData?.session?.access_token) {
            return { success: false, error: 'Sessione non autenticata' };
        }

        // Non inviare mai liste di destinatari dal client
        const payload = {
            groupId: params.groupId,
            groupName: params.groupName,
            excludeUserId: params.excludeUserId,
            type: params.type || 'generic',
            subject: params.subject,
            title: params.title,
            body: params.body,
            actionUrl: params.actionUrl,
            actionLabel: params.actionLabel,
            idempotencyKey: params.idempotencyKey || generateIdempotencyKey(`email:${params.type || 'generic'}:${params.groupId}`),
        };

        const { data, error } = await supabase.functions.invoke('send-email-notification', {
            body: payload,
        });

        if (error) {
            return { success: false, error: 'Invio email non riuscito. Riprova più tardi.' };
        }
        if (data && data.error) {
            return { success: false, error: 'Invio email non autorizzato o non disponibile.' };
        }
        return { success: true, deduplicated: Boolean(data?.deduplicated) };
    } catch {
        return { success: false, error: 'Servizio email temporaneamente non disponibile.' };
    }
}

/**
 * Invia una segnalazione di problema/feedback al team Orme (destinatario fisso lato server).
 * Richiede sessione autenticata; nessun destinatario è passato dal client.
 */
export async function sendIssueReportNotification(
    params: IssueReportParams
): Promise<{ success: boolean; error?: string }> {
    try {
        const { data: sessionData } = await supabase.auth.getSession();
        const authUser = sessionData?.session?.user;
        if (!authUser) {
            return { success: false, error: 'Accedi per inviare una segnalazione.' };
        }

        // 1. Salva la segnalazione sul database (user_id sempre dall'identità autenticata)
        try {
            await supabase.from('segnalazioni_problemi').insert({
                user_id: authUser.id,
                reporter_name: params.reporterName,
                reporter_email: params.reporterEmail,
                reporter_group: params.reporterGroup || null,
                category: params.category,
                title: params.title,
                description: params.description,
                device_info: params.deviceInfo || null,
                status: 'aperta',
            });
        } catch {
            // Non blocca l'invio email se la tabella storica non è raggiungibile
        }

        // 2. Invio email tramite Edge Function con destinatario determinato lato server
        const payload = {
            type: 'segnalazione_problema',
            subject: `[Segnalazione Orme] ${params.category}: ${params.title}`,
            title: params.title,
            body: params.description,
            reporterName: params.reporterName,
            reporterGroup: params.reporterGroup,
            reporterRole: params.reporterRole,
            issueCategory: params.category,
            diagnosticInfo: params.deviceInfo,
            idempotencyKey: generateIdempotencyKey(`issue:${authUser.id}`),
        };

        const { data, error } = await supabase.functions.invoke('send-email-notification', {
            body: payload,
        });

        if (error || data?.error) {
            return { success: false, error: 'Impossibile inviare la segnalazione al momento. Usa il link email di emergenza.' };
        }

        return { success: true };
    } catch {
        return { success: false, error: 'Impossibile inviare la segnalazione al momento.' };
    }
}

/**
 * Crea un link mailto: precompilato per consentire all'utente di inviare
 * la segnalazione direttamente dalla propria applicazione di posta.
 */
export function buildReportMailtoUrl(params: {
    category: string;
    title: string;
    description: string;
    reporterName?: string;
    reporterGroup?: string;
    deviceInfo?: {
        browser?: string;
        os?: string;
        screenSize?: string;
        currentUrl?: string;
    };
}): string {
    const subject = `[Segnalazione Orme] ${params.category}: ${params.title || 'Richiesta di supporto'}`;
    const bodyLines = [
        'Ciao team di Orme,',
        '',
        'Desidero inviare la seguente segnalazione:',
        '',
        `CATEGORIA: ${params.category}`,
        `TITOLO: ${params.title}`,
        '',
        'DESCRIZIONE DETTAGLIATA:',
        params.description,
        '',
        '----------------------------------------',
        'DATI SEGNALATORE:',
        `Nome: ${params.reporterName || 'Utente Orme'}`,
        `Gruppo: ${params.reporterGroup || 'Non specificato'}`,
        '',
        ...(params.deviceInfo ? [
            'DATI TECNICI DEL DISPOSITIVO:',
            `- Sistema Operativo: ${params.deviceInfo.os || 'N/A'}`,
            `- Browser: ${params.deviceInfo.browser || 'N/A'}`,
            `- Risoluzione Schermo: ${params.deviceInfo.screenSize || 'N/A'}`,
            `- Pagina da cui è partita la segnalazione: ${params.deviceInfo.currentUrl || 'N/A'}`,
            '',
        ] : []),
        'Buona caccia e buona strada! 🐾',
    ];

    return `mailto:appormescout@gmail.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyLines.join('\n'))}`;
}
