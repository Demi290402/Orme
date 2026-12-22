import { supabase } from '@/lib/supabase';
import { getUser, isActiveGroupMember } from '@/lib/data';
import { isOnline } from '@/lib/offline';

export interface LinkedCambusaPlanSummary {
    id: string;
    titolo: string;
    stato: string;
}

/**
 * Restituisce i piani cambusa gia collegati a uno specifico evento calendario
 * per il gruppo canonico attivo dell'utente.
 */
export async function getLinkedCambusaPlansForEvento(eventoId: string): Promise<LinkedCambusaPlanSummary[]> {
    if (!eventoId || !isOnline()) return [];
    try {
        const user = await getUser().catch(() => null);
        if (!isActiveGroupMember(user) || !user?.groupId) return [];

        const { data, error } = await supabase
            .from('cambusa_piani')
            .select('id, titolo, stato')
            .eq('group_id', String(user.groupId))
            .eq('evento_id', eventoId)
            .order('updated_at', { ascending: false });

        if (error || !Array.isArray(data)) return [];
        return data.map((row) => ({
            id: String(row.id),
            titolo: String(row.titolo || 'Cambusa'),
            stato: String(row.stato || 'bozza'),
        }));
    } catch {
        return [];
    }
}
