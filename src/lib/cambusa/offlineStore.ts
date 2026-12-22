import { supabase } from '@/lib/supabase';
import { isOnline } from '@/lib/offline';
import {
    CambusaPlan,
    PersistedShoppingRowState,
    PriceOrigin,
    ShoppingSummary,
} from './types';

export interface CambusaOfflineSnapshot {
    version: 1;
    userId: string;
    groupId: string;
    pianoId: string;
    revisione: number;
    savedAt: string;
    expiresAt: string;
    lastSyncedAt: string;
    pendingVerificationsOnlineRequired: boolean;
    callerPermesso: 'creatore' | 'gestore' | 'solo_spesa';
    minimalPlan: {
        id: string;
        groupId: string;
        createdBy: string;
        titolo: string;
        branca: CambusaPlan['branca'];
        attivitaTipo: CambusaPlan['attivitaTipo'];
        dataInizio: string;
        dataFine: string;
        stato: CambusaPlan['stato'];
        revisione: number;
        configurazione: Omit<CambusaPlan['configurazione'], 'customPriceOverrides'>;
    };
    rowStates: Record<string, PersistedShoppingRowState>;
}

export interface CambusaOfflineCheckoffOp {
    opId: string;
    userId: string;
    groupId: string;
    pianoId: string;
    rigaId: string;
    chiaveRiga: string;
    expectedRevision: number;
    desiredState: {
        preso: boolean;
        quantitaPresaConfezioni: number;
        quantitaPresaUnita: number;
        prezzoUnitarioCentesimi: number | null;
        prezzoOrigine: PriceOrigin;
        verificaEtichettaFatta: boolean;
        negozioId: string | null;
    };
    createdAt: number;
}

export interface CambusaSyncConflict {
    op: CambusaOfflineCheckoffOp;
    serverPreso: boolean;
    serverQuantitaPresaConfezioni: number;
    serverRevisione: number;
}

const OFFLINE_PREFIX = 'cambusa_offline::';
const OPS_PREFIX = 'cambusa_ops::';
const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 giorni

function safeLs(): Storage | null {
    try {
        return typeof localStorage !== 'undefined' ? localStorage : null;
    } catch {
        return null;
    }
}

export function buildOfflineKey(userId: string, groupId: string, pianoId: string): string {
    return `${OFFLINE_PREFIX}${userId}::${groupId}::${pianoId}`;
}

export function buildOpsKey(userId: string, groupId: string, pianoId: string): string {
    return `${OPS_PREFIX}${userId}::${groupId}::${pianoId}`;
}

export function getOfflineSnapshot(
    userId: string,
    groupId: string,
    pianoId: string
): CambusaOfflineSnapshot | null {
    const ls = safeLs();
    if (!ls || !userId || !groupId || !pianoId) return null;
    const key = buildOfflineKey(userId, groupId, pianoId);
    try {
        const raw = ls.getItem(key);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as CambusaOfflineSnapshot;
        if (
            !parsed ||
            parsed.userId !== userId ||
            parsed.groupId !== groupId ||
            parsed.pianoId !== pianoId
        ) {
            ls.removeItem(key);
            return null;
        }
        if (parsed.expiresAt && Date.now() > new Date(parsed.expiresAt).getTime()) {
            ls.removeItem(key);
            return null;
        }
        return parsed;
    } catch {
        return null;
    }
}

export function saveOfflineSnapshot(
    userId: string,
    plan: CambusaPlan,
    summary: ShoppingSummary,
    callerPermesso: 'creatore' | 'gestore' | 'solo_spesa'
): CambusaOfflineSnapshot | null {
    const ls = safeLs();
    if (!ls || !userId || !plan.groupId) return null;

    const now = Date.now();
    const rowStates: Record<string, PersistedShoppingRowState> = {};
    for (const it of summary.items) {
        rowStates[it.chiaveRiga] = {
            chiaveRiga: it.chiaveRiga,
            id: it.persistedId,
            preso: it.preso,
            quantitaPresaConfezioni: it.quantitaPresaConfezioni,
            quantitaPresaUnita: it.quantitaPresaUnita,
            prezzoUnitarioCentesimi: it.prezzoUnitarioCentesimi,
            prezzoOrigine: it.prezzoOrigine,
            negozioId: it.negozioId,
            verificaEtichettaFatta: it.verificaEtichettaFatta,
            rigaRevisione: it.rigaRevisione,
        };
    }

    // Proiezione minima: ESCLUDE espressamente vincoliRiservati e note sanitarie/identità
    const snapshot: CambusaOfflineSnapshot = {
        version: 1,
        userId,
        groupId: plan.groupId,
        pianoId: plan.id,
        revisione: plan.revisione,
        savedAt: new Date(now).toISOString(),
        expiresAt: new Date(now + DEFAULT_TTL_MS).toISOString(),
        lastSyncedAt: new Date(now).toISOString(),
        pendingVerificationsOnlineRequired: plan.vincoliRiservati.verificaStaffStato === 'da_verificare',
        callerPermesso,
        minimalPlan: {
            id: plan.id,
            groupId: plan.groupId,
            createdBy: plan.createdBy,
            titolo: plan.titolo,
            branca: plan.branca,
            attivitaTipo: plan.attivitaTipo,
            dataInizio: plan.dataInizio,
            dataFine: plan.dataFine,
            stato: plan.stato,
            revisione: plan.revisione,
            configurazione: {
                cookingMode: plan.configurazione.cookingMode,
                purchasingMode: plan.configurazione.purchasingMode,
                presenze: plan.configurazione.presenze,
                eccezioni: plan.configurazione.eccezioni,
                pasti: plan.configurazione.pasti,
                cucina: plan.configurazione.cucina,
                tappe: plan.configurazione.tappe,
                finestreSpesa: plan.configurazione.finestreSpesa,
                negozi: plan.configurazione.negozi,
                dispensa: plan.configurazione.dispensa,
                extraManuali: plan.configurazione.extraManuali,
                marginPercent: plan.configurazione.marginPercent,
                budgetCentesimi: plan.configurazione.budgetCentesimi,
                budgetModalita: plan.configurazione.budgetModalita,
                budgetPersoneRiferimento: plan.configurazione.budgetPersoneRiferimento,
                proposalSeed: plan.configurazione.proposalSeed,
                menuAssignments: callerPermesso === 'solo_spesa' ? [] : plan.configurazione.menuAssignments,
                shoppingRowStates: rowStates,
            },
        },
        rowStates,
    };

    try {
        ls.setItem(buildOfflineKey(userId, plan.groupId, plan.id), JSON.stringify(snapshot));
        return snapshot;
    } catch {
        return null;
    }
}

export function removeOfflineSnapshot(userId: string, groupId: string, pianoId: string): void {
    const ls = safeLs();
    if (!ls) return;
    try {
        ls.removeItem(buildOfflineKey(userId, groupId, pianoId));
        ls.removeItem(buildOpsKey(userId, groupId, pianoId));
    } catch {
        // ignore
    }
}

export function getPendingCambusaOps(
    userId: string,
    groupId: string,
    pianoId: string
): CambusaOfflineCheckoffOp[] {
    const ls = safeLs();
    if (!ls || !userId || !groupId || !pianoId) return [];
    try {
        const raw = ls.getItem(buildOpsKey(userId, groupId, pianoId));
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(
            (op: CambusaOfflineCheckoffOp) =>
                op && op.userId === userId && op.groupId === groupId && op.pianoId === pianoId && op.opId
        );
    } catch {
        return [];
    }
}

export function hasAnyPendingCambusaOps(userId?: string): boolean {
    const ls = safeLs();
    if (!ls) return false;
    try {
        for (let i = 0; i < ls.length; i++) {
            const k = ls.key(i);
            if (!k || !k.startsWith(OPS_PREFIX)) continue;
            if (userId && !k.startsWith(`${OPS_PREFIX}${userId}::`)) continue;
            const val = ls.getItem(k);
            if (val && val !== '[]') return true;
        }
    } catch {
        return false;
    }
    return false;
}

export function enqueueCambusaCheckoffOp(op: CambusaOfflineCheckoffOp): void {
    const ls = safeLs();
    if (!ls) return;
    const key = buildOpsKey(op.userId, op.groupId, op.pianoId);
    const existing = getPendingCambusaOps(op.userId, op.groupId, op.pianoId);
    // Sostituisci eventuale op precedente non ancora inviata sulla stessa riga mantenendo lo stato desiderato più recente
    const filtered = existing.filter((e) => e.chiaveRiga !== op.chiaveRiga);
    filtered.push(op);
    try {
        ls.setItem(key, JSON.stringify(filtered));
        // Aggiorna anche la copia offline locale se presente
        const snap = getOfflineSnapshot(op.userId, op.groupId, op.pianoId);
        if (snap) {
            snap.rowStates[op.chiaveRiga] = {
                ...(snap.rowStates[op.chiaveRiga] || { chiaveRiga: op.chiaveRiga, rigaRevisione: op.expectedRevision }),
                id: op.rigaId,
                preso: op.desiredState.preso,
                quantitaPresaConfezioni: op.desiredState.quantitaPresaConfezioni,
                quantitaPresaUnita: op.desiredState.quantitaPresaUnita,
                prezzoUnitarioCentesimi: op.desiredState.prezzoUnitarioCentesimi,
                prezzoOrigine: op.desiredState.prezzoOrigine,
                verificaEtichettaFatta: op.desiredState.verificaEtichettaFatta,
                negozioId: op.desiredState.negozioId,
                lastOpId: op.opId,
            };
            snap.minimalPlan.configurazione.shoppingRowStates = snap.rowStates;
            ls.setItem(buildOfflineKey(op.userId, op.groupId, op.pianoId), JSON.stringify(snap));
        }
    } catch {
        // ignore
    }
}

export async function syncPendingCambusaOps(params: {
    userId: string;
    groupId: string;
    pianoId: string;
    membershipStatus: string | null;
}): Promise<{
    synced: number;
    dropped: number;
    conflicts: CambusaSyncConflict[];
    failed: number;
}> {
    if (!isOnline()) return { synced: 0, dropped: 0, conflicts: [], failed: 0 };
    const { userId, groupId, pianoId, membershipStatus } = params;
    const ops = getPendingCambusaOps(userId, groupId, pianoId);
    if (ops.length === 0) return { synced: 0, dropped: 0, conflicts: [], failed: 0 };

    const ls = safeLs();
    if (!userId || !groupId || membershipStatus !== 'attivo') {
        if (ls) ls.removeItem(buildOpsKey(userId, groupId, pianoId));
        return { synced: 0, dropped: ops.length, conflicts: [], failed: 0 };
    }

    // Rivalida la sessione server prima della sincronizzazione
    const { data: authData, error: authErr } = await supabase.auth.getUser();
    if (authErr || !authData?.user || authData.user.id !== userId) {
        if (ls) ls.removeItem(buildOpsKey(userId, groupId, pianoId));
        return { synced: 0, dropped: ops.length, conflicts: [], failed: 0 };
    }

    const { data: profile } = await supabase
        .from('users')
        .select('group_id, membership_status')
        .eq('id', authData.user.id)
        .maybeSingle();

    if (!profile || String(profile.group_id) !== String(groupId) || profile.membership_status !== 'attivo') {
        if (ls) ls.removeItem(buildOpsKey(userId, groupId, pianoId));
        return { synced: 0, dropped: ops.length, conflicts: [], failed: 0 };
    }

    let synced = 0;
    let dropped = 0;
    const conflicts: CambusaSyncConflict[] = [];
    const remainingOps: CambusaOfflineCheckoffOp[] = [];

    for (const op of ops) {
        if (op.userId !== userId || op.groupId !== groupId || op.pianoId !== pianoId) {
            dropped++;
            continue;
        }
        try {
            const { data: res, error } = await supabase.rpc('sync_cambusa_spesa_checkoff', {
                p_riga_id: op.rigaId,
                p_expected_revision: op.expectedRevision,
                p_op_id: op.opId,
                p_preso: op.desiredState.preso,
                p_quantita_presa_confezioni: op.desiredState.quantitaPresaConfezioni,
                p_quantita_presa_unita: op.desiredState.quantitaPresaUnita,
                p_prezzo_unitario_centesimi: op.desiredState.prezzoUnitarioCentesimi,
                p_prezzo_origine: op.desiredState.prezzoOrigine,
                p_verifica_etichetta_fatta: op.desiredState.verificaEtichettaFatta,
                p_negozio_id: op.desiredState.negozioId,
            });

            if (error) {
                const code = String(error.code || '');
                if (code === '42501') {
                    dropped++;
                } else {
                    remainingOps.push(op);
                }
                continue;
            }

            if (res?.status === 'conflict' && res.serverRow) {
                conflicts.push({
                    op,
                    serverPreso: Boolean(res.serverRow.preso),
                    serverQuantitaPresaConfezioni: Number(res.serverRow.quantita_presa_confezioni ?? 0),
                    serverRevisione: Number(res.serverRow.riga_revisione ?? op.expectedRevision),
                });
            } else if (res?.status === 'ok' || res?.status === 'idempotent_ok') {
                synced++;
            } else if (res?.status === 'not_found') {
                dropped++;
            } else {
                remainingOps.push(op);
            }
        } catch {
            remainingOps.push(op);
        }
    }

    if (ls) {
        if (remainingOps.length === 0) {
            ls.removeItem(buildOpsKey(userId, groupId, pianoId));
        } else {
            ls.setItem(buildOpsKey(userId, groupId, pianoId), JSON.stringify(remainingOps));
        }
    }

    return {
        synced,
        dropped,
        conflicts,
        failed: remainingOps.length,
    };
}
