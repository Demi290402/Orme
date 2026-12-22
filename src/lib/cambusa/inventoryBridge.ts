import { EventoAttrezzoRelation } from '@/types';
import { KitchenEquipmentId, KitchenEquipmentLink } from './types';

function inferEquipmentTypeFromName(name: string, category: string): KitchenEquipmentId | undefined {
    const text = `${name} ${category}`.toLowerCase();
    if (text.includes('fornellone') || text.includes('3 fuochi') || text.includes('tre fuochi')) return 'fornellone';
    if (text.includes('fornell')) return 'fornello';
    if (text.includes('pentol')) return 'pentola_grande';
    if (text.includes('padell')) return 'padella';
    if (text.includes('frigo')) return 'frigo_portatile';
    if (text.includes('tanic') || text.includes('borracc') || text.includes('acqua')) return 'borracce_taniche';
    if (text.includes('tavol')) return 'tavolo_campo';
    return undefined;
}

/**
 * Converte gli attrezzi collegati a un evento di Calendario (da getAttrezziForEvento)
 * in suggerimenti operativi per la cucina di Cambusa, evidenziando eventuali materiali da confermare.
 */
export function mapEventoAttrezziToKitchenSuggestions(
    relations: EventoAttrezzoRelation[]
): KitchenEquipmentLink[] {
    return relations.map((rel) => {
        const nome = rel.attrezzo?.name || 'Attrezzo inventario';
        const category = rel.attrezzo?.category || '';
        const status = rel.attrezzo?.status || 'disponibile';
        const availableQty = rel.attrezzo?.quantity ?? 0;
        const mappedEquipment = inferEquipmentTypeFromName(nome, category);

        const requiresConfirmation =
            status !== 'disponibile' || availableQty < rel.quantity || !rel.attrezzo;

        return {
            attrezzoId: rel.attrezzoId,
            nome,
            quantita: rel.quantity,
            status,
            requiresConfirmation,
            mappedEquipment,
        };
    });
}
