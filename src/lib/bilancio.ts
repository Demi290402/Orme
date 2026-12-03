import { supabase } from './supabase';
import { BilancioMovimento, BrancaType } from '@/types';
import { getUser, ensureFreshAuthSession, isActiveGroupMember } from './data';
import { isOnline } from './offline';

/**
 * Recupera tutti i movimenti di bilancio associati al gruppo canonico attivo dell'utente.
 * Nessun dato finanziario viene salvato in cache condivisa localStorage.
 */
export async function getMovimenti(forceRefresh = false): Promise<BilancioMovimento[]> {
    if (!isOnline()) return [];
    try {
        await ensureFreshAuthSession(forceRefresh);
        const currentUser = await getUser(undefined, forceRefresh).catch(() => null);
        if (!isActiveGroupMember(currentUser) || !currentUser?.groupId) return [];

        const { data, error } = await supabase
            .from('bilancio')
            .select('*')
            .eq('group_id', String(currentUser.groupId))
            .order('data', { ascending: false })
            .order('created_at', { ascending: false });

        if (error) throw error;
        return (data || []).map(mapDbMovimentoToMovimento);
    } catch {
        return [];
    }
}

export async function addMovimento(
    movimento: Omit<BilancioMovimento, 'id' | 'groupId' | 'createdBy' | 'createdAt'>
): Promise<BilancioMovimento | null> {
    if (!isOnline()) return null;
    try {
        const currentUser = await getUser();
        if (!isActiveGroupMember(currentUser) || !currentUser.groupId) {
            throw new Error('Solo i capi con Comunità Capi attiva possono modificare il bilancio.');
        }

        const { data, error } = await supabase
            .from('bilancio')
            .insert({
                group_id: String(currentUser.groupId),
                titolo: movimento.titolo.trim(),
                importo: movimento.importo,
                tipo: movimento.tipo,
                branca: movimento.branca,
                categoria: movimento.categoria || 'Altro',
                data: movimento.data,
                note: (movimento.note || '').trim(),
                created_by: currentUser.id,
            })
            .select()
            .single();

        if (error) throw error;
        return mapDbMovimentoToMovimento(data);
    } catch {
        return null;
    }
}

export async function updateMovimento(movimento: BilancioMovimento): Promise<BilancioMovimento | null> {
    if (!isOnline()) return null;
    try {
        const currentUser = await getUser();
        if (!isActiveGroupMember(currentUser)) return null;

        const { data, error } = await supabase
            .from('bilancio')
            .update({
                titolo: movimento.titolo.trim(),
                importo: movimento.importo,
                tipo: movimento.tipo,
                branca: movimento.branca,
                categoria: movimento.categoria || 'Altro',
                data: movimento.data,
                note: (movimento.note || '').trim(),
            })
            .eq('id', movimento.id)
            .select()
            .single();

        if (error) throw error;
        return mapDbMovimentoToMovimento(data);
    } catch {
        return null;
    }
}

export async function deleteMovimento(id: string): Promise<boolean> {
    if (!isOnline()) return false;
    try {
        const currentUser = await getUser();
        if (!isActiveGroupMember(currentUser)) return false;

        const { error } = await supabase.from('bilancio').delete().eq('id', id);
        if (error) throw error;
        return true;
    } catch {
        return false;
    }
}

function mapDbMovimentoToMovimento(row: any): BilancioMovimento {
    return {
        id: row.id,
        groupId: row.group_id,
        titolo: row.titolo,
        importo: Number(row.importo),
        tipo: row.tipo,
        branca: row.branca as BrancaType,
        categoria: row.categoria,
        data: row.data,
        note: row.note,
        createdBy: row.created_by,
        createdAt: row.created_at,
    };
}
