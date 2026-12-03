import { supabase } from './supabase';
import { sanitizeInternalRedirect } from './sanitize';

export interface AIMessage {
    role: 'user' | 'model';
    text: string;
}

export interface AkelaChatResponse {
    reply: string;
    remainingDaily: number;
    maxDaily: number;
    redirectPath?: string;
}

export function isAkelaFeatureEnabled(): boolean {
    const flag = (import.meta as any).env?.VITE_AKELA_ENABLED;
    if (flag === undefined || flag === null || flag === '') return true;
    return String(flag).trim().toLowerCase() !== 'false';
}

/**
 * Invia una richiesta all'assistente Akela tramite la Supabase Edge Function sicura.
 * - Identità e quota giornaliera atomica sono gestite ESCLUSIVAMENTE lato server (JWT).
 * - Non invia mai clientUserId e non espone errori interni o nomi di segreti al client.
 */
export async function askAkelaBot(
    history: AIMessage[],
    prompt: string
): Promise<AkelaChatResponse> {
    if (!isAkelaFeatureEnabled()) {
        throw new Error('Akela è temporaneamente disabilitato dall\'amministratore.');
    }

    const cleanPrompt = prompt.trim().slice(0, 1500);
    if (!cleanPrompt) {
        throw new Error('Inserisci una domanda per Akela.');
    }

    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData?.session?.access_token) {
        throw new Error('Accedi con una Comunità Capi attiva per usare Akela.');
    }

    // Limita la cronologia inviata agli ultimi 8 turni e 1000 caratteri per turno
    const trimmedHistory = history.slice(-8).map((m) => ({
        role: m.role === 'model' ? 'model' : 'user',
        text: String(m.text || '').slice(0, 1000),
    }));

    const { data, error } = await supabase.functions.invoke('akela-chat', {
        body: {
            prompt: cleanPrompt,
            history: trimmedHistory,
        },
    });

    if (error) {
        const status = Number((error as any)?.context?.status || 0);
        if (status === 401 || status === 403) {
            throw new Error('Akela è riservato ai capi con Comunità Capi attiva.');
        }
        if (status === 429) {
            throw new Error('Hai raggiunto il limite giornaliero di messaggi per Akela. Torna domani!');
        }
        if (status === 503) {
            throw new Error('Akela è temporaneamente disabilitato.');
        }
        throw new Error('Impossibile contattare Akela al momento. Riprova tra poco.');
    }

    if (!data || data.error) {
        if (data?.code === 'QUOTA_EXCEEDED') {
            throw new Error('Hai raggiunto il limite giornaliero di messaggi per Akela. Torna domani!');
        }
        if (data?.code === 'AKELA_DISABLED') {
            throw new Error('Akela è temporaneamente disabilitato.');
        }
        throw new Error('Nessuna risposta ricevuta da Akela. Riprova più tardi.');
    }

    let reply = String(data.reply || '');
    let redirectPath: string | undefined = undefined;

    const redirectMatch = reply.match(/\[REDIRECT:\s*(\/[a-zA-Z0-9_\-/]*)\]/i);
    if (redirectMatch) {
        const safePath = sanitizeInternalRedirect(redirectMatch[1], '');
        if (safePath) redirectPath = safePath;
        reply = reply.replace(redirectMatch[0], '').trim();
    }

    return {
        reply,
        remainingDaily: typeof data.remainingDaily === 'number' ? data.remainingDaily : 25,
        maxDaily: typeof data.maxDaily === 'number' ? data.maxDaily : 25,
        redirectPath,
    };
}
