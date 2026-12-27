import { supabase } from '@/lib/supabase';
import { ensureFreshAuthSession, getUser, isActiveGroupMember } from '@/lib/data';
import { isOnline } from '@/lib/offline';
import {
    CambusaPlan,
    CambusaPlanConfig,
    CambusaReservedConstraints,
    PersistedShoppingRowState,
    PriceOrigin,
    ShoppingItemCalculated,
    ShoppingSummary,
} from './types';

export type ExternalShareScope = 'solo_spesa' | 'menu_e_spesa';

export interface CambusaExternalShareEntry {
    id: string;
    pianoId: string;
    label: string;
    scope: ExternalShareScope;
    expiresAt: string;
    revokedAt: string | null;
    lastUsedAt: string | null;
    createdAt: string;
}

export interface CreatedExternalShareResult {
    id: string;
    token: string;
    label: string;
    scope: ExternalShareScope;
    expiresAt: string;
    shareUrl: string;
}

export interface GuestLoadedCambusaResult {
    status: 'ok' | 'invalid_or_expired' | 'offline';
    share?: {
        label: string;
        scope: ExternalShareScope;
        expiresAt: string;
    };
    plan?: CambusaPlan;
    rawRows?: GuestRawSpesaRow[];
}

interface RawSpesaRow {
    id: string;
    chiave_riga: string;
    preso: boolean;
    quantita_presa_confezioni: number;
    quantita_presa_unita: number;
    prezzo_unitario_centesimi: number | null;
    prezzo_origine: PriceOrigin;
    negozio_id: string | null;
    verifica_etichetta_fatta: boolean;
    assegnato_a?: string | null;
    riga_revisione: number;
    last_op_id?: string | null;
}

function mapRawRowsToStates(rows: RawSpesaRow[]): Record<string, PersistedShoppingRowState> {
    const out: Record<string, PersistedShoppingRowState> = {};
    for (const r of rows) {
        out[r.chiave_riga] = {
            chiaveRiga: r.chiave_riga,
            id: r.id,
            preso: Boolean(r.preso),
            quantitaPresaConfezioni: Number(r.quantita_presa_confezioni || 0),
            quantitaPresaUnita: Number(r.quantita_presa_unita || 0),
            prezzoUnitarioCentesimi:
                r.prezzo_unitario_centesimi !== null && r.prezzo_unitario_centesimi !== undefined
                    ? Number(r.prezzo_unitario_centesimi)
                    : null,
            prezzoOrigine: r.prezzo_origine || 'mancante',
            negozioId: r.negozio_id,
            verificaEtichettaFatta: Boolean(r.verifica_etichetta_fatta),
            assegnatoA: r.assegnato_a || null,
            rigaRevisione: Number(r.riga_revisione || 1),
            lastOpId: r.last_op_id || null,
        };
    }
    return out;
}

export async function listPlanExternalShares(pianoId: string): Promise<CambusaExternalShareEntry[]> {
    if (!isOnline()) return [];
    const currentUser = await getUser().catch(() => null);
    if (!isActiveGroupMember(currentUser) || !currentUser?.groupId) return [];

    try {
        await ensureFreshAuthSession();
        const { data, error } = await supabase
            .from('cambusa_external_shares')
            .select('id, piano_id, label, scope, expires_at, revoked_at, last_used_at, created_at')
            .eq('piano_id', pianoId)
            .eq('group_id', String(currentUser.groupId))
            .order('created_at', { ascending: false });

        if (error || !Array.isArray(data)) return [];
        return data.map((row) => ({
            id: String(row.id),
            pianoId: String(row.piano_id),
            label: String(row.label),
            scope: row.scope as ExternalShareScope,
            expiresAt: String(row.expires_at),
            revokedAt: row.revoked_at ? String(row.revoked_at) : null,
            lastUsedAt: row.last_used_at ? String(row.last_used_at) : null,
            createdAt: String(row.created_at),
        }));
    } catch {
        return [];
    }
}

export async function createPlanExternalShare(params: {
    pianoId: string;
    label: string;
    scope: ExternalShareScope;
    expiresDays?: number;
}): Promise<{ ok: true; share: CreatedExternalShareResult } | { ok: false; error: string }> {
    if (!isOnline()) {
        return { ok: false, error: 'Serve la connessione per generare un link di condivisione esterno.' };
    }
    try {
        await ensureFreshAuthSession();
        const { data, error } = await supabase.rpc('create_cambusa_external_share', {
            p_piano_id: params.pianoId,
            p_label: params.label.trim() || 'Genitori / Cambusieri esterni',
            p_scope: params.scope,
            p_expires_days: params.expiresDays ?? 30,
        });

        if (error || !data) {
            const msg = error?.message || 'Impossibile creare il link esterno. Verifica di aver eseguito la migrazione SQL su Supabase.';
            return { ok: false, error: msg };
        }

        const res = data as {
            id: string;
            token: string;
            label: string;
            scope: ExternalShareScope;
            expires_at: string;
        };
        const origin = typeof window !== 'undefined' ? window.location.origin : 'https://orme.pages.dev';
        return {
            ok: true,
            share: {
                id: res.id,
                token: res.token,
                label: res.label,
                scope: res.scope,
                expiresAt: res.expires_at,
                shareUrl: `${origin}/cambusa-ospite/${res.token}`,
            },
        };
    } catch (err) {
        return {
            ok: false,
            error: err instanceof Error ? err.message : 'Errore nella generazione del link esterno.',
        };
    }
}

export async function revokePlanExternalShare(shareId: string): Promise<boolean> {
    if (!isOnline()) return false;
    try {
        await ensureFreshAuthSession();
        const { error } = await supabase.rpc('revoke_cambusa_external_share', {
            p_share_id: shareId,
        });
        return !error;
    } catch {
        return false;
    }
}

export async function loadGuestCambusaByToken(token: string): Promise<GuestLoadedCambusaResult> {
    if (!isOnline()) return { status: 'offline' };
    if (!token || token.trim().length < 16) return { status: 'invalid_or_expired' };

    try {
        const { data, error } = await supabase.rpc('get_cambusa_by_external_token', {
            p_token: token.trim(),
        });

        if (error || !data || (data as { status?: string }).status !== 'ok') {
            return { status: 'invalid_or_expired' };
        }

        const payload = data as {
            status: 'ok';
            share: { label: string; scope: ExternalShareScope; expires_at: string };
            plan: {
                id: string;
                titolo: string;
                branca: CambusaPlan['branca'];
                attivita_tipo: CambusaPlan['attivitaTipo'];
                data_inizio: string;
                data_fine: string;
                stato: CambusaPlan['stato'];
                revisione: number;
                configurazione?: CambusaPlanConfig;
                finestre_spesa?: CambusaPlanConfig['finestreSpesa'];
                negozi?: CambusaPlanConfig['negozi'];
                extra_manuali?: CambusaPlanConfig['extraManuali'];
                created_at?: string;
                updated_at: string;
            };
            vincoli: {
                verifica_staff_stato: 'da_verificare' | 'confermata';
                vincoli: CambusaReservedConstraints['vincoli'];
                sovrapposizioni: CambusaReservedConstraints['sovrapposizioni'];
            } | null;
            spesa_righe: RawSpesaRow[];
        };

        const rowStates = mapRawRowsToStates(payload.spesa_righe || []);
        const isOnlyShop = payload.share.scope === 'solo_spesa';

        const cfg: CambusaPlanConfig = isOnlyShop
            ? {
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
                  finestreSpesa: payload.plan.finestre_spesa || [],
                  negozi: payload.plan.negozi || [],
                  dispensa: [],
                  extraManuali: payload.plan.extra_manuali || [],
                  marginPercent: 0,
                  budgetCentesimi: null,
                  budgetModalita: 'totale',
                  budgetPersoneRiferimento: null,
                  proposalSeed: 1,
                  menuAssignments: [],
                  customPriceOverrides: {},
                  shoppingRowStates: rowStates,
              }
            : {
                  ...(payload.plan.configurazione as CambusaPlanConfig),
                  shoppingRowStates: rowStates,
              };

        // Per la proiezione `solo_spesa` ricostruiamo le righe come extra o da `spesa_righe` salvate
        // così `calculateShoppingSummary` (o il render della lista) mostra tutte le righe reali del server!
        const guestPlan: CambusaPlan = {
            id: payload.plan.id,
            groupId: 'guest_scoped',
            createdBy: 'guest_scoped',
            titolo: payload.plan.titolo,
            branca: payload.plan.branca,
            attivitaTipo: payload.plan.attivita_tipo,
            dataInizio: payload.plan.data_inizio,
            dataFine: payload.plan.data_fine,
            stato: payload.plan.stato,
            revisione: payload.plan.revisione,
            configurazione: cfg,
            vincoliRiservati: payload.vincoli
                ? {
                      verificaStaffStato: payload.vincoli.verifica_staff_stato,
                      vincoli: payload.vincoli.vincoli || [],
                      sovrapposizioni: payload.vincoli.sovrapposizioni || [],
                  }
                : {
                      verificaStaffStato: 'confermata',
                      vincoli: [],
                      sovrapposizioni: [],
                  },
            createdAt: payload.plan.created_at || payload.plan.updated_at,
            updatedAt: payload.plan.updated_at,
        };

        return {
            status: 'ok',
            share: {
                label: payload.share.label,
                scope: payload.share.scope,
                expiresAt: payload.share.expires_at,
            },
            plan: guestPlan,
            ...(isOnlyShop ? { rawRows: (payload.spesa_righe || []) as unknown as GuestRawSpesaRow[] } : {}),
        };
    } catch {
        return { status: 'invalid_or_expired' };
    }
}

export interface GuestRawSpesaRow {
    id: string;
    chiave_riga: string;
    finestra_id: string;
    negozio_id: string | null;
    reparto: ShoppingItemCalculated['reparto'];
    ingrediente_id: string | null;
    nome: string;
    is_manuale: boolean;
    is_non_alimentare: boolean;
    unita: ShoppingItemCalculated['unita'];
    fabbisogno_lordo: number;
    dispensa_allocata: number;
    fabbisogno_netto: number;
    formato_contenuto: number | null;
    formato_unita: 'g' | 'ml' | 'pz' | null;
    formato_label: string | null;
    confezioni_richieste: number;
    quantita_presa_confezioni: number;
    quantita_presa_unita: number;
    preso: boolean;
    stato_riga: ShoppingItemCalculated['statoRiga'];
    prezzo_unitario_centesimi: number | null;
    prezzo_origine: PriceOrigin;
    requisiti_prodotto: string[];
    verifica_etichetta_richiesta: boolean;
    verifica_etichetta_fatta: boolean;
    riga_revisione: number;
}

export function buildGuestOnlyShopSummary(
    plan: CambusaPlan,
    rows: GuestRawSpesaRow[]
): ShoppingSummary {
    const winMap = new Map(
        (plan.configurazione.finestreSpesa || []).map((w) => [w.id, w.label])
    );
    const activeExtraIds = new Set((plan.configurazione.extraManuali || []).map((ex) => ex.id));
    const filteredRows = rows.filter((r) => {
        if (r.is_manuale && r.chiave_riga.startsWith('manual::')) {
            const id = r.chiave_riga.slice('manual::'.length);
            return activeExtraIds.has(id);
        }
        return true;
    });
    const seenKeys = new Set<string>();
    const items: ShoppingItemCalculated[] = filteredRows.map((r) => {
        seenKeys.add(r.chiave_riga);
        const persisted = plan.configurazione.shoppingRowStates?.[r.chiave_riga];
        const preso = persisted ? persisted.preso : Boolean(r.preso);
        const qPresaConf = persisted
            ? persisted.quantitaPresaConfezioni
            : Number(r.quantita_presa_confezioni || 0);
        const qPresaUni = persisted
            ? persisted.quantitaPresaUnita
            : Number(r.quantita_presa_unita || 0);
        const unitPrice =
            persisted && persisted.prezzoUnitarioCentesimi !== undefined
                ? persisted.prezzoUnitarioCentesimi
                : r.prezzo_unitario_centesimi !== null && r.prezzo_unitario_centesimi !== undefined
                ? Number(r.prezzo_unitario_centesimi)
                : null;
        const confReq = Number(r.confezioni_richieste || 1);
        const costoStimato = unitPrice !== null ? confReq * unitPrice : null;
        const costoPreso = unitPrice !== null ? (preso ? confReq : qPresaConf) * unitPrice : 0;
        const remaining = preso ? 0 : Math.max(0, confReq - qPresaConf);
        const costoRestante = unitPrice !== null ? remaining * unitPrice : null;

        return {
            chiaveRiga: r.chiave_riga,
            persistedId: r.id,
            finestraId: r.finestra_id,
            finestraLabel: winMap.get(r.finestra_id) || 'Spesa evento',
            negozioId: persisted?.negozioId ?? r.negozio_id,
            reparto: r.reparto,
            ingredienteId: r.ingrediente_id,
            nome: r.nome,
            isManuale: Boolean(r.is_manuale),
            isNonFood: Boolean(r.is_non_alimentare),
            lotKey: 'base',
            lotLabel: 'Base',
            purchasingUnitId: 'comune',
            purchasingUnitName: 'Comune',
            unita: r.unita,
            statoMateriaPrima: 'netto',
            fabbisognoLordo: Number(r.fabbisogno_lordo || 0),
            dispensaAllocata: Number(r.dispensa_allocata || 0),
            avanzoPreAllocato: 0,
            fabbisognoNetto: Number(r.fabbisogno_netto || 0),
            formatoScelto:
                r.formato_label && r.formato_contenuto && r.formato_unita
                    ? {
                          label: r.formato_label,
                          contenutoUtile: Number(r.formato_contenuto),
                          unitaContenuto: r.formato_unita,
                      }
                    : null,
            formatiDisponibili: [],
            formatoMissing: false,
            confezioniRichieste: confReq,
            residuoConfezione: 0,
            quantitaPresaConfezioni: qPresaConf,
            quantitaPresaUnita: qPresaUni,
            preso,
            statoRiga: preso ? 'preso' : qPresaConf > 0 ? 'parziale' : 'da_comprare',
            prezzoUnitarioCentesimi: unitPrice,
            prezzoOrigine: persisted?.prezzoOrigine || r.prezzo_origine || 'mancante',
            costoStimatoRigaCentesimi: costoStimato,
            costoGiaAcquistatoCentesimi: costoPreso,
            costoAncoraDaComprareCentesimi: costoRestante,
            requisitiProdotto: Array.isArray(r.requisiti_prodotto) ? r.requisiti_prodotto : [],
            verificaEtichettaRichiesta: Boolean(r.verifica_etichetta_richiesta),
            verificaEtichettaFatta: persisted
                ? persisted.verificaEtichettaFatta
                : Boolean(r.verifica_etichetta_fatta),
            destinazioni: [],
            rigaRevisione: persisted?.rigaRevisione ?? Number(r.riga_revisione || 1),
            pesoNettoGrams: null,
            pesoLordoGrams: null,
            pesoMancante: true,
            warnings: [],
        };
    });

    // Includi anche gli extra manuali appena aggiunti dall'ospite (non ancora nei rawRows)
    for (const m of plan.configurazione.extraManuali || []) {
        const key = `manual::${m.id}`;
        if (seenKeys.has(key)) continue;
        const persisted = plan.configurazione.shoppingRowStates?.[key];
        const qtyConf = Math.max(1, Math.ceil(m.quantita));
        const takenPacks = persisted?.quantitaPresaConfezioni ?? (persisted?.preso ? qtyConf : 0);
        const preso = Boolean(persisted?.preso || takenPacks >= qtyConf);
        const unitPrice = persisted?.prezzoUnitarioCentesimi ?? m.prezzoUnitarioCentesimi ?? null;
        const costoStimato = unitPrice !== null ? qtyConf * unitPrice : null;
        const costoPreso = unitPrice !== null ? takenPacks * unitPrice : 0;
        const remPacks = Math.max(0, qtyConf - takenPacks);
        const costoRestante = remPacks === 0 ? 0 : unitPrice !== null ? remPacks * unitPrice : null;
        items.push({
            chiaveRiga: key,
            persistedId: persisted?.id,
            finestraId: m.finestraId || 'win_iniziale',
            finestraLabel: winMap.get(m.finestraId) || 'Spesa evento',
            negozioId: persisted?.negozioId ?? m.negozioId ?? null,
            reparto: m.reparto,
            ingredienteId: null,
            nome: m.nome,
            isManuale: true,
            isNonFood: Boolean(m.isNonFood),
            lotKey: 'base',
            lotLabel: 'Base',
            purchasingUnitId: 'comune',
            purchasingUnitName: 'Comune',
            unita: m.unita,
            statoMateriaPrima: 'netto',
            fabbisognoLordo: m.quantita,
            dispensaAllocata: 0,
            avanzoPreAllocato: 0,
            fabbisognoNetto: m.quantita,
            formatoScelto: null,
            formatiDisponibili: [],
            formatoMissing: false,
            confezioniRichieste: qtyConf,
            residuoConfezione: 0,
            quantitaPresaConfezioni: takenPacks,
            quantitaPresaUnita: persisted?.quantitaPresaUnita ?? 0,
            preso,
            statoRiga: preso ? 'preso' : takenPacks > 0 ? 'parziale' : 'da_comprare',
            prezzoUnitarioCentesimi: unitPrice,
            prezzoOrigine: persisted?.prezzoOrigine || m.prezzoOrigine || 'mancante',
            costoStimatoRigaCentesimi: costoStimato,
            costoGiaAcquistatoCentesimi: costoPreso,
            costoAncoraDaComprareCentesimi: costoRestante,
            requisitiProdotto: [],
            verificaEtichettaRichiesta: false,
            verificaEtichettaFatta: false,
            destinazioni: [],
            rigaRevisione: persisted?.rigaRevisione ?? 1,
            pesoNettoGrams: null,
            pesoLordoGrams: null,
            pesoMancante: true,
            warnings: [],
        });
    }

    let giaAcquistatoCentesimi = 0;
    let ancoraDaComprareCentesimi = 0;
    let totalePrevistoCentesimi = 0;
    let prezziMancantiCount = 0;

    for (const it of items) {
        giaAcquistatoCentesimi += it.costoGiaAcquistatoCentesimi;
        if (it.costoStimatoRigaCentesimi === null) {
            prezziMancantiCount += 1;
        } else {
            totalePrevistoCentesimi += it.costoStimatoRigaCentesimi;
            ancoraDaComprareCentesimi += it.costoAncoraDaComprareCentesimi ?? 0;
        }
    }

    return {
        items,
        giaAcquistatoCentesimi,
        ancoraDaComprareCentesimi,
        totalePrevistoCentesimi,
        prezziMancantiCount,
        budgetTotaleCentesimi: null,
        budgetDisponibileCentesimi: null,
        budgetSforato: false,
        budgetNonDichiarabile: prezziMancantiCount > 0,
        personeRiferimentoBudget: 1,
    };
}

export async function guestSyncCheckoff(params: {
    token: string;
    item: ShoppingItemCalculated;
    preso: boolean;
    quantitaPresaConfezioni: number;
    quantitaPresaUnita: number;
    prezzoUnitarioCentesimi: number | null;
    prezzoOrigine: PriceOrigin;
    verificaEtichettaFatta: boolean;
    negozioId: string | null;
}): Promise<{ ok: true; updatedState: PersistedShoppingRowState } | { ok: false; error: string }> {
    const rigaId = params.item.persistedId;
    if (!rigaId) {
        return { ok: false, error: 'Riga spesa non sincronizzata con il server.' };
    }

    try {
        const { data, error } = await supabase.rpc('guest_sync_cambusa_checkoff', {
            p_token: params.token.trim(),
            p_riga_id: rigaId,
            p_expected_revision: params.item.rigaRevisione,
            p_op_id: crypto.randomUUID(),
            p_preso: params.preso,
            p_quantita_presa_confezioni: params.quantitaPresaConfezioni,
            p_quantita_presa_unita: params.quantitaPresaUnita,
            p_prezzo_unitario_centesimi: params.prezzoUnitarioCentesimi,
            p_prezzo_origine: params.prezzoOrigine,
            p_verifica_etichetta_fatta: params.verificaEtichettaFatta,
            p_negozio_id: params.negozioId,
        });

        if (error || !data) {
            return { ok: false, error: error?.message || 'Errore aggiornamento spunta.' };
        }
        const res = data as { status: string; row?: RawSpesaRow; serverRow?: RawSpesaRow };
        const row = res.row || res.serverRow;
        if (!row) {
            return { ok: false, error: 'Articolo non trovato.' };
        }
        return {
            ok: true,
            updatedState: {
                chiaveRiga: params.item.chiaveRiga,
                id: row.id,
                preso: Boolean(row.preso),
                quantitaPresaConfezioni: Number(row.quantita_presa_confezioni || 0),
                quantitaPresaUnita: Number(row.quantita_presa_unita || 0),
                prezzoUnitarioCentesimi:
                    row.prezzo_unitario_centesimi !== null && row.prezzo_unitario_centesimi !== undefined
                        ? Number(row.prezzo_unitario_centesimi)
                        : null,
                prezzoOrigine: row.prezzo_origine || params.prezzoOrigine,
                negozioId: row.negozio_id,
                verificaEtichettaFatta: Boolean(row.verifica_etichetta_fatta),
                rigaRevisione: Number(row.riga_revisione || params.item.rigaRevisione + 1),
            },
        };
    } catch (err) {
        return {
            ok: false,
            error: err instanceof Error ? err.message : 'Errore durante la sincronizzazione.',
        };
    }
}

export async function guestSavePlan(
    token: string,
    plan: CambusaPlan,
    summary: ShoppingSummary
): Promise<{ ok: true; plan: CambusaPlan; rawRows: GuestRawSpesaRow[] } | { ok: false; error: string }> {
    const { shoppingRowStates: prevStates, ...configWithoutRowStates } = plan.configurazione;

    const activeKeys = new Set(summary.items.map((i) => i.chiaveRiga));
    const staleIds: string[] = [];
    for (const [k, st] of Object.entries(prevStates || {})) {
        if (!activeKeys.has(k) && st.id && !st.preso && st.quantitaPresaConfezioni === 0) {
            staleIds.push(st.id);
        }
    }

    const dedupedItems = Array.from(
        new Map(summary.items.map((it) => [it.chiaveRiga, it])).values()
    );
    const spesaPayload = dedupedItems.map((it) => ({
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
    }));

    try {
        const { data, error } = await supabase.rpc('guest_save_cambusa_plan', {
            p_token: token.trim(),
            p_configurazione: configWithoutRowStates,
            p_spesa_righe: spesaPayload,
            p_stale_row_ids: staleIds,
        });

        if (error || !data || (data as { status?: string }).status !== 'ok') {
            return {
                ok: false,
                error: error?.message || 'Errore durante il salvataggio delle modifiche ospite.',
            };
        }

        const res = data as {
            status: 'ok';
            revisione: number;
            spesa_righe: GuestRawSpesaRow[];
        };
        const newStates = mapRawRowsToStates(res.spesa_righe || []);
        return {
            ok: true,
            rawRows: res.spesa_righe || [],
            plan: {
                ...plan,
                revisione: Number(res.revisione || plan.revisione + 1),
                configurazione: {
                    ...plan.configurazione,
                    shoppingRowStates: newStates,
                },
            },
        };
    } catch (err) {
        return {
            ok: false,
            error: err instanceof Error ? err.message : 'Errore nel salvataggio ospite.',
        };
    }
}
