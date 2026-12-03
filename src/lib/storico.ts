import { supabase } from './supabase';
import { getUser, ensureFreshAuthSession, isActiveGroupMember } from './data';
import { isOnline } from './offline';

export interface EventoStorico {
    id: string;
    groupId: string;
    annoScout: number; // e.g., 2024
    branca: string;
    tipoEvento: string;
    luogoNome: string;
    dataInizio: string;
    dataFine?: string;
    autoreId?: string;
    autoreNome?: string;
    autoreAvatar?: string;
    createdAt: string;
}

function mapRow(row: any): EventoStorico {
    return {
        id: row.id,
        groupId: row.group_id,
        annoScout: row.anno_scout,
        branca: row.branca,
        tipoEvento: row.tipo_evento,
        luogoNome: row.luogo_nome,
        dataInizio: row.data_inizio,
        dataFine: row.data_fine,
        autoreId: row.autore_id,
        autoreNome: row.autore?.nickname || (row.autore?.first_name ? `${row.autore.first_name} ${row.autore.last_name || ''}`.trim() : null),
        autoreAvatar: row.autore?.profile_picture,
        createdAt: row.created_at
    };
}

export async function getStorico(forceRefresh = false): Promise<EventoStorico[]> {
    if (!isOnline()) return [];
    try {
        await ensureFreshAuthSession(forceRefresh);
        const usr = await getUser(undefined, forceRefresh).catch(() => null);
        if (!isActiveGroupMember(usr) || !usr?.groupId) return [];

        const { data, error } = await supabase
            .from('storico_eventi')
            .select(`
                *,
                autore:users(first_name, last_name, nickname, profile_picture)
            `)
            .eq('group_id', String(usr.groupId))
            .order('data_inizio', { ascending: false });

        if (error) return [];
        return (data || []).map(mapRow);
    } catch {
        return [];
    }
}

export async function salvaEventoStorico(evento: Partial<EventoStorico>): Promise<void> {
    const usr = await getUser();
    if (!isActiveGroupMember(usr) || !usr.groupId) {
        throw new Error('Solo i capi con Comunità Capi attiva possono modificare lo storico.');
    }
    const resolvedGroupId = String(usr.groupId).trim();
    
    const record = {
        group_id: resolvedGroupId,
        anno_scout: evento.annoScout,
        branca: evento.branca,
        tipo_evento: evento.tipoEvento,
        luogo_nome: evento.luogoNome,
        data_inizio: evento.dataInizio,
        data_fine: evento.dataFine || null,
        ...(evento.id ? {} : { autore_id: usr.id })
    };

    if (evento.id) {
        const { error } = await supabase.from('storico_eventi').update(record).eq('id', evento.id);
        if (error) throw error;
    } else {
        const { error } = await supabase.from('storico_eventi').insert(record);
        if (error) throw error;
    }
}

export async function eliminaEventoStorico(id: string): Promise<void> {
    const { error } = await supabase.from('storico_eventi').delete().eq('id', id);
    if (error) throw error;
}
