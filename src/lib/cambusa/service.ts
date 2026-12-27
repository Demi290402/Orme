import { supabase } from '@/lib/supabase';
import { ensureFreshAuthSession, getUser, isActiveGroupMember } from '@/lib/data';
import { isOnline } from '@/lib/offline';
import {
    CambusaPlan,
    CambusaPlanConfig,
    CambusaReservedConstraints,
    PersistedShoppingRowState,
    PriceOrigin,
    RecipeDefinition,
    ShoppingItemCalculated,
    ShoppingSummary,
} from './types';
import {
    CambusaOfflineSnapshot,
    CambusaSyncConflict,
    enqueueCambusaCheckoffOp,
    getOfflineSnapshot,
    syncPendingCambusaOps,
} from './offlineStore';
import { GroupPriceMemoryItem } from './shopping';

export interface CambusaPlanListEntry {
    id: string;
    groupId: string;
    createdBy: string;
    eventoId?: string | null;
    titolo: string;
    branca: CambusaPlan['branca'];
    attivitaTipo: CambusaPlan['attivitaTipo'];
    dataInizio: string;
    dataFine: string;
    stato: CambusaPlan['stato'];
    revisione: number;
    callerPermesso: 'creatore' | 'gestore' | 'solo_spesa';
    updatedAt: string;
    hasOfflineCopy: boolean;
}

export interface CambusaPlanAuthorization {
    id: string;
    pianoId: string;
    groupId: string;
    userId: string;
    permesso: 'gestore' | 'solo_spesa';
    grantedBy: string;
    createdAt: string;
}

export interface LoadedCambusaPlanResult {
    status: 'ok' | 'offline_snapshot' | 'offline_not_available' | 'unauthorized' | 'not_found';
    plan?: CambusaPlan;
    callerPermesso?: 'creatore' | 'gestore' | 'solo_spesa';
    offlineSnapshot?: CambusaOfflineSnapshot;
    syncResult?: { synced: number; dropped: number; conflicts: CambusaSyncConflict[]; failed: number };
}

interface DbSummaryRow {
    id: string;
    group_id: string;
    created_by: string;
    evento_id: string | null;
    titolo: string;
    branca: CambusaPlan['branca'];
    attivita_tipo: CambusaPlan['attivitaTipo'];
    data_inizio: string;
    data_fine: string;
    stato: CambusaPlan['stato'];
    revisione: number;
    finestre_spesa: CambusaPlanConfig['finestreSpesa'];
    negozi: CambusaPlanConfig['negozi'];
    caller_permesso: 'creatore' | 'gestore' | 'solo_spesa' | 'nessuno';
    updated_at: string;
}

interface DbPlanRow {
    id: string;
    group_id: string;
    created_by: string;
    evento_id: string | null;
    location_id: string | null;
    titolo: string;
    branca: CambusaPlan['branca'];
    attivita_tipo: CambusaPlan['attivitaTipo'];
    data_inizio: string;
    data_fine: string;
    stato: CambusaPlan['stato'];
    revisione: number;
    client_request_id: string | null;
    configurazione: CambusaPlanConfig;
    created_at: string;
    updated_at: string;
}

interface DbVincoliRow {
    piano_id: string;
    group_id: string;
    verifica_staff_stato: 'da_verificare' | 'confermata';
    verifica_staff_at: string | null;
    verifica_staff_by: string | null;
    vincoli: CambusaReservedConstraints['vincoli'];
    sovrapposizioni: CambusaReservedConstraints['sovrapposizioni'];
}

interface DbSpesaRow {
    id: string;
    piano_id: string;
    group_id: string;
    chiave_riga: string;
    finestra_id: string;
    negozio_id: string | null;
    reparto: string;
    ingrediente_id: string | null;
    nome: string;
    is_manuale: boolean;
    is_non_alimentare: boolean;
    unita: string;
    fabbisogno_lordo: number;
    dispensa_allocata: number;
    fabbisogno_netto: number;
    formato_contenuto: number | null;
    formato_unita: string | null;
    formato_label: string | null;
    confezioni_richieste: number;
    quantita_presa_confezioni: number;
    quantita_presa_unita: number;
    preso: boolean;
    stato_riga: ShoppingItemCalculated['statoRiga'];
    prezzo_unitario_centesimi: number | null;
    prezzo_origine: PriceOrigin;
    prezzo_pagato_centesimi: number | null;
    requisiti_prodotto: string[];
    verifica_etichetta_richiesta: boolean;
    verifica_etichetta_fatta: boolean;
    assegnato_a: string | null;
    destinazioni: ShoppingItemCalculated['destinazioni'];
    riga_revisione: number;
    last_op_id: string | null;
}

function extractErrorMessage(err: unknown, fallback: string): string {
    if (err instanceof Error && err.message) return err.message;
    if (err && typeof err === 'object') {
        const rec = err as { message?: unknown; details?: unknown; code?: unknown };
        const msg = typeof rec.message === 'string' && rec.message.trim() ? rec.message.trim() : '';
        const details = typeof rec.details === 'string' && rec.details.trim() ? rec.details.trim() : '';
        const code = typeof rec.code === 'string' && rec.code.trim() ? rec.code.trim() : '';
        if (msg) {
            return code ? `${msg} (${code})` : details ? `${msg}: ${details}` : msg;
        }
    }
    return fallback;
}

function mapSpesaRowsToStateMap(rows: DbSpesaRow[]): Record<string, PersistedShoppingRowState> {
    const out: Record<string, PersistedShoppingRowState> = {};
    for (const r of rows) {
        out[r.chiave_riga] = {
            chiaveRiga: r.chiave_riga,
            id: r.id,
            preso: Boolean(r.preso),
            quantitaPresaConfezioni: Number(r.quantita_presa_confezioni || 0),
            quantitaPresaUnita: Number(r.quantita_presa_unita || 0),
            prezzoUnitarioCentesimi: r.prezzo_unitario_centesimi !== null && r.prezzo_unitario_centesimi !== undefined
                ? Number(r.prezzo_unitario_centesimi)
                : null,
            prezzoOrigine: r.prezzo_origine || 'mancante',
            negozioId: r.negozio_id,
            verificaEtichettaFatta: Boolean(r.verifica_etichetta_fatta),
            assegnatoA: r.assegnato_a,
            rigaRevisione: Number(r.riga_revisione || 1),
            lastOpId: r.last_op_id,
        };
    }
    return out;
}

export async function listAccessibleCambusaPlans(): Promise<CambusaPlanListEntry[]> {
    const currentUser = await getUser().catch(() => null);
    if (!isActiveGroupMember(currentUser) || !currentUser?.groupId || !currentUser.id) {
        return [];
    }
    const gid = String(currentUser.groupId);

    if (!isOnline()) {
        // Offline: mostra solo le copie esplicitamente rese disponibili offline sul dispositivo per questo utente e gruppo
        const entries: CambusaPlanListEntry[] = [];
        try {
            const prefix = `cambusa_offline::${currentUser.id}::${gid}::`;
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (!k || !k.startsWith(prefix)) continue;
                const pianoId = k.slice(prefix.length);
                const snap = getOfflineSnapshot(currentUser.id, gid, pianoId);
                if (!snap) continue;
                entries.push({
                    id: snap.minimalPlan.id,
                    groupId: snap.minimalPlan.groupId,
                    createdBy: snap.minimalPlan.createdBy,
                    titolo: snap.minimalPlan.titolo,
                    branca: snap.minimalPlan.branca,
                    attivitaTipo: snap.minimalPlan.attivitaTipo,
                    dataInizio: snap.minimalPlan.dataInizio,
                    dataFine: snap.minimalPlan.dataFine,
                    stato: snap.minimalPlan.stato,
                    revisione: snap.minimalPlan.revisione,
                    callerPermesso: snap.callerPermesso,
                    updatedAt: snap.savedAt,
                    hasOfflineCopy: true,
                });
            }
        } catch {
            // ignore
        }
        return entries.sort((a, b) => a.dataInizio.localeCompare(b.dataInizio));
    }

    try {
        await ensureFreshAuthSession();
        const { data, error } = await supabase.rpc('get_cambusa_accessible_summaries');
        if (error || !Array.isArray(data)) return [];

        return (data as DbSummaryRow[])
            .filter((row) => row.caller_permesso !== 'nessuno')
            .map((row) => ({
                id: row.id,
                groupId: row.group_id,
                createdBy: row.created_by,
                eventoId: row.evento_id,
                titolo: row.titolo,
                branca: row.branca,
                attivitaTipo: row.attivita_tipo,
                dataInizio: row.data_inizio,
                dataFine: row.data_fine,
                stato: row.stato,
                revisione: row.revisione,
                callerPermesso: row.caller_permesso === 'nessuno' ? 'solo_spesa' : row.caller_permesso,
                updatedAt: row.updated_at,
                hasOfflineCopy: Boolean(getOfflineSnapshot(currentUser.id, gid, row.id)),
            }));
    } catch {
        return [];
    }
}

export async function loadCambusaPlanById(pianoId: string): Promise<LoadedCambusaPlanResult> {
    const currentUser = await getUser().catch(() => null);
    if (!isActiveGroupMember(currentUser) || !currentUser?.groupId || !currentUser.id) {
        return { status: 'unauthorized' };
    }
    const userId = currentUser.id;
    const groupId = String(currentUser.groupId);

    if (!isOnline()) {
        const snap = getOfflineSnapshot(userId, groupId, pianoId);
        if (!snap) {
            return { status: 'offline_not_available' };
        }
        const plan: CambusaPlan = {
            id: snap.minimalPlan.id,
            groupId: snap.minimalPlan.groupId,
            createdBy: snap.minimalPlan.createdBy,
            titolo: snap.minimalPlan.titolo,
            branca: snap.minimalPlan.branca,
            attivitaTipo: snap.minimalPlan.attivitaTipo,
            dataInizio: snap.minimalPlan.dataInizio,
            dataFine: snap.minimalPlan.dataFine,
            stato: snap.minimalPlan.stato,
            revisione: snap.minimalPlan.revisione,
            configurazione: {
                ...snap.minimalPlan.configurazione,
                customPriceOverrides: {},
                shoppingRowStates: snap.rowStates,
            },
            vincoliRiservati: {
                verificaStaffStato: snap.pendingVerificationsOnlineRequired ? 'da_verificare' : 'confermata',
                vincoli: [],
                sovrapposizioni: [],
            },
            createdAt: snap.savedAt,
            updatedAt: snap.lastSyncedAt,
        };
        return {
            status: 'offline_snapshot',
            plan,
            callerPermesso: snap.callerPermesso,
            offlineSnapshot: snap,
        };
    }

    // Online: prima sincronizza eventuali operazioni offline pendenti in sicurezza
    const syncResult = await syncPendingCambusaOps({
        userId,
        groupId,
        pianoId,
        membershipStatus: currentUser.membershipStatus || null,
    });

    await ensureFreshAuthSession();

    const { data: summaries } = await supabase.rpc('get_cambusa_accessible_summaries');
    const summaryRow = Array.isArray(summaries)
        ? (summaries as DbSummaryRow[]).find((s) => s.id === pianoId)
        : undefined;

    if (!summaryRow || summaryRow.caller_permesso === 'nessuno') {
        return { status: 'unauthorized' };
    }

    const callerPermesso = summaryRow.caller_permesso;

    const { data: spesaRows } = await supabase
        .from('cambusa_spesa_righe')
        .select('*')
        .eq('piano_id', pianoId)
        .eq('group_id', groupId);

    const rowStates = mapSpesaRowsToStateMap((spesaRows || []) as DbSpesaRow[]);

    if (callerPermesso === 'solo_spesa') {
        // Proiezione sicura solo spesa: NON legge cambusa_piani.configurazione o cambusa_vincoli_riservati
        const shoppingOnlyPlan: CambusaPlan = {
            id: summaryRow.id,
            groupId: summaryRow.group_id,
            createdBy: summaryRow.created_by,
            eventoId: summaryRow.evento_id,
            titolo: summaryRow.titolo,
            branca: summaryRow.branca,
            attivitaTipo: summaryRow.attivita_tipo,
            dataInizio: summaryRow.data_inizio,
            dataFine: summaryRow.data_fine,
            stato: summaryRow.stato,
            revisione: summaryRow.revisione,
            configurazione: {
                cookingMode: 'centralizzata',
                purchasingMode: 'unica',
                presenze: {
                    lc: { lupetti: 0, vecchiLupi: 0, rsServizio: 0, cambusieri: 0, ospiti: 0 },
                    eg: { squadriglie: [], altaSquadrigliaSubsetCount: 0, staff: 0, cambusieri: 0, ospiti: 0 },
                    rs: { rs: 0, capi: 0, ospiti: 0, portatoriSelezionati: 0 },
                    generic: { partecipanti: 0, capi: 0, ospiti: 0 },
                },
                eccezioni: [],
                pasti: [],
                cucina: {
                    profile: 'casa_attrezzata',
                    fuochiCount: 2,
                    capienzaPentolaPorzioni: null,
                    hasFrigo: false,
                    hasAcquaPotabile: true,
                    divietoFuochi: false,
                    tempoMaxMin: null,
                    cuochiCount: 1,
                    attrezziConfermati: [],
                    inventarioLinks: [],
                },
                tappe: [],
                finestreSpesa: summaryRow.finestre_spesa || [],
                negozi: summaryRow.negozi || [],
                dispensa: [],
                extraManuali: [],
                marginPercent: 0,
                budgetCentesimi: null,
                budgetModalita: 'totale',
                budgetPersoneRiferimento: null,
                proposalSeed: 1,
                menuAssignments: [],
                customPriceOverrides: {},
                shoppingRowStates: rowStates,
            },
            vincoliRiservati: {
                verificaStaffStato: 'confermata',
                vincoli: [],
                sovrapposizioni: [],
            },
            createdAt: summaryRow.updated_at,
            updatedAt: summaryRow.updated_at,
        };
        return {
            status: 'ok',
            plan: shoppingOnlyPlan,
            callerPermesso,
            syncResult,
        };
    }

    const [{ data: planRow, error: planErr }, { data: vincoliRow }] = await Promise.all([
        supabase.from('cambusa_piani').select('*').eq('id', pianoId).eq('group_id', groupId).maybeSingle(),
        supabase.from('cambusa_vincoli_riservati').select('*').eq('piano_id', pianoId).eq('group_id', groupId).maybeSingle(),
    ]);

    if (planErr || !planRow) {
        return { status: 'not_found' };
    }

    const p = planRow as DbPlanRow;
    const v = (vincoliRow as DbVincoliRow | null) || null;

    const fullPlan: CambusaPlan = {
        id: p.id,
        groupId: p.group_id,
        createdBy: p.created_by,
        eventoId: p.evento_id,
        locationId: p.location_id,
        titolo: p.titolo,
        branca: p.branca,
        attivitaTipo: p.attivita_tipo,
        dataInizio: p.data_inizio,
        dataFine: p.data_fine,
        stato: p.stato,
        revisione: p.revisione,
        clientRequestId: p.client_request_id || undefined,
        configurazione: {
            ...p.configurazione,
            shoppingRowStates: rowStates,
        },
        vincoliRiservati: v
            ? {
                  verificaStaffStato: v.verifica_staff_stato,
                  verificaStaffAt: v.verifica_staff_at,
                  verificaStaffBy: v.verifica_staff_by,
                  vincoli: v.vincoli || [],
                  sovrapposizioni: v.sovrapposizioni || [],
              }
            : {
                  verificaStaffStato: 'da_verificare',
                  vincoli: [],
                  sovrapposizioni: [],
              },
        createdAt: p.created_at,
        updatedAt: p.updated_at,
    };

    return {
        status: 'ok',
        plan: fullPlan,
        callerPermesso,
        syncResult,
    };
}

export async function saveCambusaPlan(
    plan: CambusaPlan,
    summary: ShoppingSummary
): Promise<{ ok: true; plan: CambusaPlan } | { ok: false; error: string }> {
    if (!isOnline()) {
        return { ok: false, error: 'Connettiti a Internet per salvare le modifiche al piano.' };
    }
    const currentUser = await getUser().catch(() => null);
    if (!isActiveGroupMember(currentUser) || !currentUser?.groupId || !currentUser.id) {
        return { ok: false, error: 'Solo i capi attivi della Comunità Capi possono salvare una cambusa.' };
    }

    const groupId = String(currentUser.groupId);
    const { shoppingRowStates: _omitStates, ...configWithoutRowStates } = plan.configurazione;
    void _omitStates;

    const nextRevision = (plan.revisione || 1) + 1;

    try {
        await ensureFreshAuthSession();
        // Upsert cambusa_piani rispettando client_request_id per evitare duplicati da doppio tocco
        const { data: existingPlan } = await supabase
            .from('cambusa_piani')
            .select('id, revisione')
            .eq('id', plan.id)
            .maybeSingle();

        if (!existingPlan) {
            const { error: insErr } = await supabase.from('cambusa_piani').insert({
                id: plan.id,
                group_id: groupId,
                created_by: currentUser.id,
                evento_id: plan.eventoId || null,
                location_id: plan.locationId || null,
                titolo: plan.titolo.trim() || 'Cambusa',
                branca: plan.branca,
                attivita_tipo: plan.attivitaTipo,
                data_inizio: plan.dataInizio,
                data_fine: plan.dataFine,
                stato: plan.stato,
                revisione: 1,
                client_request_id: plan.clientRequestId || null,
                configurazione: configWithoutRowStates,
                updated_by: currentUser.id,
            });
            if (insErr) throw insErr;
        } else {
            const { error: updErr } = await supabase
                .from('cambusa_piani')
                .update({
                    evento_id: plan.eventoId || null,
                    location_id: plan.locationId || null,
                    titolo: plan.titolo.trim() || 'Cambusa',
                    branca: plan.branca,
                    attivita_tipo: plan.attivitaTipo,
                    data_inizio: plan.dataInizio,
                    data_fine: plan.dataFine,
                    stato: plan.stato,
                    revisione: nextRevision,
                    configurazione: configWithoutRowStates,
                    updated_by: currentUser.id,
                })
                .eq('id', plan.id)
                .eq('group_id', groupId);
            if (updErr) throw updErr;
        }

        // Upsert vincoli riservati separati
        const { error: vinErr } = await supabase.from('cambusa_vincoli_riservati').upsert(
            {
                piano_id: plan.id,
                group_id: groupId,
                verifica_staff_stato: plan.vincoliRiservati.verificaStaffStato,
                verifica_staff_at: plan.vincoliRiservati.verificaStaffAt || null,
                verifica_staff_by: plan.vincoliRiservati.verificaStaffBy || null,
                vincoli: plan.vincoliRiservati.vincoli || [],
                sovrapposizioni: plan.vincoliRiservati.sovrapposizioni || [],
                updated_at: new Date().toISOString(),
            },
            { onConflict: 'piano_id' }
        );
        if (vinErr) throw vinErr;

        // Riconcilia righe spesa mantenendo ID persistenti e spunte esistenti
        const { data: existingRows } = await supabase
            .from('cambusa_spesa_righe')
            .select('id, chiave_riga, preso, quantita_presa_confezioni, riga_revisione')
            .eq('piano_id', plan.id)
            .eq('group_id', groupId);

        const existingMap = new Map<string, { id: string; preso: boolean; qty: number; rev: number }>();
        for (const er of (existingRows || []) as Array<{ id: string; chiave_riga: string; preso: boolean; quantita_presa_confezioni: number; riga_revisione: number }>) {
            existingMap.set(er.chiave_riga, {
                id: er.id,
                preso: er.preso,
                qty: er.quantita_presa_confezioni,
                rev: er.riga_revisione,
            });
        }

        const activeKeys = new Set(summary.items.map((i) => i.chiaveRiga));
        const staleIds: string[] = [];
        for (const [k, er] of existingMap.entries()) {
            // Rimuovi solo righe non ancora acquistate che non servono più
            if (!activeKeys.has(k) && !er.preso && er.qty === 0) {
                staleIds.push(er.id);
            }
        }
        if (staleIds.length > 0) {
            const { error: delErr } = await supabase
                .from('cambusa_spesa_righe')
                .delete()
                .in('id', staleIds)
                .eq('piano_id', plan.id)
                .eq('group_id', groupId);
            if (delErr) throw delErr;
        }

        if (summary.items.length > 0) {
            // Deduplica per chiaveRiga (evita 21000 ON CONFLICT DO UPDATE duplicate row)
            // e omette `id` da TUTTI gli oggetti per garantire chiavi identiche su PostgREST (evita PGRST102)
            // preservando automaticamente l'`id` esistente su ON CONFLICT (piano_id, chiave_riga) DO UPDATE.
            const dedupedItems = Array.from(
                new Map(summary.items.map((it) => [it.chiaveRiga, it])).values()
            );
            const upserts = dedupedItems.map((it) => ({
                piano_id: plan.id,
                group_id: groupId,
                chiave_riga: it.chiaveRiga,
                finestra_id: it.finestraId,
                negozio_id: it.negozioId || null,
                reparto: it.reparto,
                ingrediente_id: it.ingredienteId || null,
                nome: it.nome.trim() || 'Articolo',
                is_manuale: Boolean(it.isManuale),
                is_non_alimentare: Boolean(it.isNonFood),
                unita: it.unita,
                fabbisogno_lordo: Math.max(0, Number(it.fabbisognoLordo) || 0),
                dispensa_allocata: Math.max(0, Number(it.dispensaAllocata) || 0),
                fabbisogno_netto: Math.max(0, Number(it.fabbisognoNetto) || 0),
                formato_contenuto:
                    it.formatoScelto?.contenutoUtile && it.formatoScelto.contenutoUtile > 0
                        ? it.formatoScelto.contenutoUtile
                        : null,
                formato_unita: it.formatoScelto?.unitaContenuto || null,
                formato_label: it.formatoScelto?.label || null,
                confezioni_richieste: Math.max(0, Math.round(Number(it.confezioniRichieste) || 0)),
                quantita_presa_confezioni: Math.max(0, Math.round(Number(it.quantitaPresaConfezioni) || 0)),
                quantita_presa_unita: Math.max(0, Number(it.quantitaPresaUnita) || 0),
                preso: Boolean(it.preso),
                stato_riga: it.statoRiga,
                prezzo_unitario_centesimi:
                    it.prezzoUnitarioCentesimi !== null && it.prezzoUnitarioCentesimi !== undefined
                        ? Math.max(0, Math.round(Number(it.prezzoUnitarioCentesimi)))
                        : null,
                prezzo_origine: it.prezzoOrigine,
                requisiti_prodotto: Array.isArray(it.requisitiProdotto) ? it.requisitiProdotto : [],
                verifica_etichetta_richiesta: Boolean(it.verificaEtichettaRichiesta),
                verifica_etichetta_fatta: Boolean(it.verificaEtichettaFatta),
                destinazioni: Array.isArray(it.destinazioni) ? it.destinazioni : [],
                updated_by: currentUser.id,
            }));

            const { data: savedRows, error: rowsErr } = await supabase
                .from('cambusa_spesa_righe')
                .upsert(upserts, { onConflict: 'piano_id,chiave_riga' })
                .select('*');
            if (rowsErr) throw rowsErr;

            const newStates = mapSpesaRowsToStateMap((savedRows || []) as DbSpesaRow[]);
            return {
                ok: true,
                plan: {
                    ...plan,
                    groupId,
                    revisione: existingPlan ? nextRevision : 1,
                    configurazione: {
                        ...plan.configurazione,
                        shoppingRowStates: newStates,
                    },
                },
            };
        }

        return {
            ok: true,
            plan: {
                ...plan,
                groupId,
                revisione: existingPlan ? nextRevision : 1,
            },
        };
    } catch (err) {
        return {
            ok: false,
            error: extractErrorMessage(err, 'Errore durante il salvataggio della cambusa.'),
        };
    }
}

export async function syncRowCheckoff(params: {
    plan: CambusaPlan;
    item: ShoppingItemCalculated;
    preso: boolean;
    quantitaPresaConfezioni: number;
    quantitaPresaUnita: number;
    prezzoUnitarioCentesimi: number | null;
    prezzoOrigine: PriceOrigin;
    verificaEtichettaFatta: boolean;
    negozioId: string | null;
}): Promise<
    | { status: 'ok'; updatedState: PersistedShoppingRowState }
    | { status: 'queued_offline'; updatedState: PersistedShoppingRowState }
    | { status: 'conflict'; conflict: CambusaSyncConflict }
    | { status: 'rejected'; message: string }
> {
    const currentUser = await getUser().catch(() => null);
    if (!isActiveGroupMember(currentUser) || !currentUser?.groupId || !currentUser.id) {
        return { status: 'rejected', message: 'Sessione non valida o appartenenza revocata.' };
    }

    const opId = crypto.randomUUID();
    const desiredState = {
        preso: params.preso,
        quantitaPresaConfezioni: params.quantitaPresaConfezioni,
        quantitaPresaUnita: params.quantitaPresaUnita,
        prezzoUnitarioCentesimi: params.prezzoUnitarioCentesimi,
        prezzoOrigine: params.prezzoOrigine,
        verificaEtichettaFatta: params.verificaEtichettaFatta,
        negozioId: params.negozioId,
    };

    const optimisticState: PersistedShoppingRowState = {
        chiaveRiga: params.item.chiaveRiga,
        id: params.item.persistedId,
        preso: params.preso,
        quantitaPresaConfezioni: params.quantitaPresaConfezioni,
        quantitaPresaUnita: params.quantitaPresaUnita,
        prezzoUnitarioCentesimi: params.prezzoUnitarioCentesimi,
        prezzoOrigine: params.prezzoOrigine,
        negozioId: params.negozioId,
        verificaEtichettaFatta: params.verificaEtichettaFatta,
        rigaRevisione: params.item.rigaRevisione,
        lastOpId: opId,
    };

    if (!isOnline() || !params.item.persistedId) {
        if (!params.item.persistedId) {
            return { status: 'ok', updatedState: optimisticState };
        }
        enqueueCambusaCheckoffOp({
            opId,
            userId: currentUser.id,
            groupId: String(currentUser.groupId),
            pianoId: params.plan.id,
            rigaId: params.item.persistedId,
            chiaveRiga: params.item.chiaveRiga,
            expectedRevision: params.item.rigaRevisione,
            desiredState,
            createdAt: Date.now(),
        });
        return { status: 'queued_offline', updatedState: optimisticState };
    }

    try {
        const { data: res, error } = await supabase.rpc('sync_cambusa_spesa_checkoff', {
            p_riga_id: params.item.persistedId,
            p_expected_revision: params.item.rigaRevisione,
            p_op_id: opId,
            p_preso: params.preso,
            p_quantita_presa_confezioni: params.quantitaPresaConfezioni,
            p_quantita_presa_unita: params.quantitaPresaUnita,
            p_prezzo_unitario_centesimi: params.prezzoUnitarioCentesimi,
            p_prezzo_origine: params.prezzoOrigine,
            p_verifica_etichetta_fatta: params.verificaEtichettaFatta,
            p_negozio_id: params.negozioId,
        });

        if (error) {
            if (String(error.code || '') === '42501') {
                return { status: 'rejected', message: 'Permesso negato su questa lista spesa.' };
            }
            enqueueCambusaCheckoffOp({
                opId,
                userId: currentUser.id,
                groupId: String(currentUser.groupId),
                pianoId: params.plan.id,
                rigaId: params.item.persistedId,
                chiaveRiga: params.item.chiaveRiga,
                expectedRevision: params.item.rigaRevisione,
                desiredState,
                createdAt: Date.now(),
            });
            return { status: 'queued_offline', updatedState: optimisticState };
        }

        if (res?.status === 'conflict' && res.serverRow) {
            return {
                status: 'conflict',
                conflict: {
                    op: {
                        opId,
                        userId: currentUser.id,
                        groupId: String(currentUser.groupId),
                        pianoId: params.plan.id,
                        rigaId: params.item.persistedId,
                        chiaveRiga: params.item.chiaveRiga,
                        expectedRevision: params.item.rigaRevisione,
                        desiredState,
                        createdAt: Date.now(),
                    },
                    serverPreso: Boolean(res.serverRow.preso),
                    serverQuantitaPresaConfezioni: Number(res.serverRow.quantita_presa_confezioni ?? 0),
                    serverRevisione: Number(res.serverRow.riga_revisione ?? params.item.rigaRevisione),
                },
            };
        }

        const serverRow = res?.row as DbSpesaRow | undefined;
        return {
            status: 'ok',
            updatedState: {
                ...optimisticState,
                rigaRevisione: serverRow?.riga_revisione ?? params.item.rigaRevisione + 1,
            },
        };
    } catch {
        enqueueCambusaCheckoffOp({
            opId,
            userId: currentUser.id,
            groupId: String(currentUser.groupId),
            pianoId: params.plan.id,
            rigaId: params.item.persistedId,
            chiaveRiga: params.item.chiaveRiga,
            expectedRevision: params.item.rigaRevisione,
            desiredState,
            createdAt: Date.now(),
        });
        return { status: 'queued_offline', updatedState: optimisticState };
    }
}

export async function wipeReservedConstraintsOnClose(pianoId: string): Promise<boolean> {
    if (!isOnline()) return false;
    try {
        const user = await getUser();
        if (!isActiveGroupMember(user) || !user.groupId) return false;
        const { error } = await supabase
            .from('cambusa_vincoli_riservati')
            .update({
                vincoli: [],
                sovrapposizioni: [],
                verifica_staff_stato: 'da_verificare',
                verifica_staff_at: null,
                verifica_staff_by: null,
                updated_at: new Date().toISOString(),
            })
            .eq('piano_id', pianoId)
            .eq('group_id', String(user.groupId));
        return !error;
    } catch {
        return false;
    }
}

export async function listGroupCustomRecipes(): Promise<RecipeDefinition[]> {
    if (!isOnline()) return [];
    try {
        const user = await getUser();
        if (!isActiveGroupMember(user) || !user.groupId) return [];
        const { data, error } = await supabase
            .from('cambusa_ricette_gruppo')
            .select('*')
            .eq('group_id', String(user.groupId))
            .order('titolo', { ascending: true });
        if (error || !Array.isArray(data)) return [];
        return data.map((r) => {
            const raw = (r.dati || {}) as Partial<RecipeDefinition>;
            return {
                id: String(r.id),
                version: Number(r.versione || 1),
                nome: String(r.titolo || raw.nome || 'Ricetta gruppo'),
                descrizioneBreve: raw.descrizioneBreve || 'Ricetta del gruppo',
                categoria: raw.categoria || 'primo',
                momentiAdatti: Array.isArray(raw.momentiAdatti) ? raw.momentiAdatti : ['pranzo', 'cena'],
                resaBasePorzioni: Number(raw.resaBasePorzioni || 10),
                ingredienti: Array.isArray(raw.ingredienti) ? raw.ingredienti : [],
                passaggi: Array.isArray(raw.passaggi) ? raw.passaggi : [],
                tempoPrepMin: Number(raw.tempoPrepMin ?? 15),
                tempoCotturaMin: Number(raw.tempoCotturaMin ?? 15),
                maxPorzioniPerLotto: raw.maxPorzioniPerLotto ?? 35,
                cottura: raw.cottura || 'un_fuoco',
                unaPentola: Boolean(raw.unaPentola),
                attrezziRichiesti: Array.isArray(raw.attrezziRichiesti) ? raw.attrezziRichiesti : [],
                acquaPreparazioneMlPerPorzione: Number(raw.acquaPreparazioneMlPerPorzione ?? 200),
                trasportabile: Boolean(raw.trasportabile),
                conservazione: raw.conservazione || 'ambiente',
                richiedeAcquaPotabile: raw.richiedeAcquaPotabile ?? true,
                svgMotif: raw.svgMotif || 'pasta',
                isGroupRecipe: true,
            };
        });
    } catch {
        return [];
    }
}

export async function saveGroupCustomRecipe(recipe: RecipeDefinition): Promise<RecipeDefinition | null> {
    if (!isOnline()) return null;
    try {
        const user = await getUser();
        if (!isActiveGroupMember(user) || !user.groupId) return null;
        const gid = String(user.groupId);
        const payload = {
            id: recipe.id,
            group_id: gid,
            created_by: user.id,
            versione: recipe.version || 1,
            titolo: recipe.nome.trim(),
            dati: { ...recipe, isGroupRecipe: true },
            updated_at: new Date().toISOString(),
        };
        const { data, error } = await supabase
            .from('cambusa_ricette_gruppo')
            .upsert(payload, { onConflict: 'id' })
            .select()
            .single();
        if (error || !data) return null;
        return {
            ...(data.dati as RecipeDefinition),
            id: String(data.id),
            nome: String(data.titolo),
            version: Number(data.versione || 1),
            isGroupRecipe: true,
        };
    } catch {
        return null;
    }
}

export async function listGroupPriceMemory(): Promise<GroupPriceMemoryItem[]> {
    if (!isOnline()) return [];
    try {
        const user = await getUser();
        if (!isActiveGroupMember(user) || !user.groupId) return [];
        const { data, error } = await supabase
            .from('cambusa_prezzi_gruppo')
            .select('*')
            .eq('group_id', String(user.groupId));
        if (error || !Array.isArray(data)) return [];
        return data.map((r) => ({
            ingredienteId: String(r.ingrediente_id),
            negozioLabel: String(r.negozio_label || ''),
            formatoContenuto: Number(r.formato_contenuto),
            formatoUnita: String(r.formato_unita),
            prezzoCentesimi: Number(r.prezzo_centesimi),
        }));
    } catch {
        return [];
    }
}

export async function saveGroupPriceMemoryItem(item: GroupPriceMemoryItem): Promise<void> {
    if (!isOnline()) return;
    try {
        const user = await getUser();
        if (!isActiveGroupMember(user) || !user.groupId) return;
        await supabase.from('cambusa_prezzi_gruppo').upsert(
            {
                group_id: String(user.groupId),
                ingrediente_id: item.ingredienteId,
                negozio_label: item.negozioLabel,
                formato_contenuto: item.formatoContenuto,
                formato_unita: item.formatoUnita,
                prezzo_centesimi: item.prezzoCentesimi,
                updated_by: user.id,
                updated_at: new Date().toISOString(),
            },
            { onConflict: 'group_id,ingrediente_id,negozio_label,formato_contenuto,formato_unita' }
        );
    } catch {
        // ignore price memory persistence error
    }
}

export async function listPlanAuthorizations(pianoId: string): Promise<CambusaPlanAuthorization[]> {
    if (!isOnline()) return [];
    try {
        const user = await getUser();
        if (!isActiveGroupMember(user) || !user.groupId) return [];
        const { data, error } = await supabase
            .from('cambusa_piano_autorizzazioni')
            .select('*')
            .eq('piano_id', pianoId)
            .eq('group_id', String(user.groupId));
        if (error || !Array.isArray(data)) return [];
        return data.map((r) => ({
            id: String(r.id),
            pianoId: String(r.piano_id),
            groupId: String(r.group_id),
            userId: String(r.user_id),
            permesso: r.permesso === 'gestore' ? 'gestore' : 'solo_spesa',
            grantedBy: String(r.granted_by),
            createdAt: String(r.created_at),
        }));
    } catch {
        return [];
    }
}

export async function upsertPlanAuthorization(
    pianoId: string,
    targetUserId: string,
    permesso: 'gestore' | 'solo_spesa'
): Promise<boolean> {
    if (!isOnline()) return false;
    try {
        const user = await getUser();
        if (!isActiveGroupMember(user) || !user.groupId) return false;
        const { error } = await supabase.from('cambusa_piano_autorizzazioni').upsert(
            {
                piano_id: pianoId,
                group_id: String(user.groupId),
                user_id: targetUserId,
                permesso,
                granted_by: user.id,
            },
            { onConflict: 'piano_id,user_id' }
        );
        return !error;
    } catch {
        return false;
    }
}

export async function removePlanAuthorization(pianoId: string, targetUserId: string): Promise<boolean> {
    if (!isOnline()) return false;
    try {
        const user = await getUser();
        if (!isActiveGroupMember(user) || !user.groupId) return false;
        const { error } = await supabase
            .from('cambusa_piano_autorizzazioni')
            .delete()
            .eq('piano_id', pianoId)
            .eq('user_id', targetUserId);
        return !error;
    } catch {
        return false;
    }
}

export async function deleteCambusaPlan(pianoId: string): Promise<boolean> {
    if (!isOnline()) return false;
    try {
        const user = await getUser();
        if (!isActiveGroupMember(user) || !user.groupId) return false;
        const { error } = await supabase
            .from('cambusa_piani')
            .delete()
            .eq('id', pianoId)
            .eq('group_id', String(user.groupId));
        return !error;
    } catch {
        return false;
    }
}
