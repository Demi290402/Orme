import { supabase } from './supabase';
import { getUser, ensureFreshAuthSession } from './data';
import { isOnline, getCachedData, setCachedData } from './offline';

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
    let cacheKey = 'storico';
    try {
        if (isOnline()) {
            await ensureFreshAuthSession(forceRefresh);
        }

        const usr = await getUser(undefined, forceRefresh).catch(() => null);
        if (!usr) return [];

        const userGroupId = usr.groupId ? String(usr.groupId).trim() : '';
        const userGroupName = usr.groupName ? String(usr.groupName).trim() : '';
        if (!userGroupId && !userGroupName) return [];

        cacheKey = `storico_${userGroupId || userGroupName}`;

        if (!isOnline()) {
            const cached = getCachedData<any[]>(cacheKey) || getCachedData<any[]>('storico');
            if (cached) return cached.map(mapRow);
            return [];
        }

        let query = supabase
            .from('storico_eventi')
            .select(`
                *,
                autore:users(first_name, last_name, nickname, profile_picture)
            `);

        const orClauses: string[] = [];
        if (userGroupId) orClauses.push(`group_id.eq.${userGroupId}`);
        if (userGroupName && userGroupName !== userGroupId) orClauses.push(`group_id.eq.${userGroupName}`);

        if (orClauses.length > 0) {
            query = query.or(orClauses.join(','));
        }

        const { data, error } = await query.order('data_inizio', { ascending: false });
            
        if (error) {
            console.error('Error fetching storico:', error);
            const cached = getCachedData<any[]>(cacheKey) || getCachedData<any[]>('storico');
            if (cached) return cached.map(mapRow);
            return [];
        }

        setCachedData(cacheKey, data);
        setCachedData('storico', data);
        return (data || []).map(mapRow);
    } catch (err) {
        console.error('getStorico: Unexpected error', err);
        const cached = getCachedData<any[]>(cacheKey) || getCachedData<any[]>('storico');
        if (cached) return cached.map(mapRow);
        return [];
    }
}

export async function salvaEventoStorico(evento: Partial<EventoStorico>): Promise<void> {
    const usr = await getUser();
    const resolvedGroupId = (usr?.groupId ? String(usr.groupId).trim() : '') || (usr?.groupName ? String(usr.groupName).trim() : '');
    if (!resolvedGroupId) throw new Error('Utente non autorizzato o gruppo non trovato');
    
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
