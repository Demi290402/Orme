import {
    AttendanceException,
    CambusaPlanConfig,
    CambusaReservedConstraints,
    DietaryLot,
    DietaryRequirement,
    MealSlotConfig,
    MealType,
} from './types';
import { BrancaType } from '@/types';

const MEAL_ORDER: MealType[] = ['colazione', 'spuntino', 'pranzo', 'merenda', 'cena', 'extra'];

export function mealOrderIndex(meal: MealType): number {
    const idx = MEAL_ORDER.indexOf(meal);
    return idx === -1 ? 99 : idx;
}

export function compareMealPoints(dateA: string, mealA: MealType, dateB: string, mealB: MealType): number {
    if (dateA < dateB) return -1;
    if (dateA > dateB) return 1;
    return mealOrderIndex(mealA) - mealOrderIndex(mealB);
}

export function isCookedByCambusa(source: MealSlotConfig['source']): boolean {
    return source === 'cucina_noi' || source === 'sacco_nostro';
}

export function getBaseReferenceHeadcount(branca: BrancaType, config: CambusaPlanConfig): number {
    if (branca === 'L/C') {
        const lc = config.presenze.lc;
        return Math.max(0, lc.lupetti + lc.vecchiLupi + lc.rsServizio + lc.cambusieri + lc.ospiti);
    }
    if (branca === 'E/G') {
        const eg = config.presenze.eg;
        // Alta squadriglia è un sottoinsieme delle squadriglie: NON si somma una seconda volta
        const ragazzi = eg.squadriglie.reduce((sum, sq) => sum + Math.max(0, sq.ragazzi), 0);
        return Math.max(0, ragazzi + eg.staff + eg.cambusieri + eg.ospiti);
    }
    if (branca === 'R/S') {
        const rs = config.presenze.rs;
        return Math.max(0, rs.rs + rs.capi + rs.ospiti);
    }
    const gen = config.presenze.generic;
    return Math.max(0, gen.partecipanti + gen.capi + gen.ospiti);
}

export interface CookingUnitSummary {
    unitId: string;
    unitName: string;
    baseCount: number;
    isStaffOrCommon: boolean;
}

export function getCookingUnits(branca: BrancaType, config: CambusaPlanConfig): CookingUnitSummary[] {
    if (config.cookingMode === 'squadriglie' && branca === 'E/G') {
        const units: CookingUnitSummary[] = config.presenze.eg.squadriglie.map((sq) => ({
            unitId: sq.id,
            unitName: sq.nome || 'Squadriglia',
            baseCount: Math.max(0, sq.ragazzi),
            isStaffOrCommon: false,
        }));
        const staffTotal = Math.max(0, config.presenze.eg.staff + config.presenze.eg.cambusieri + config.presenze.eg.ospiti);
        if (staffTotal > 0 || units.length === 0) {
            units.push({
                unitId: 'staff',
                unitName: 'Staff e Cambusa',
                baseCount: staffTotal,
                isStaffOrCommon: true,
            });
        }
        return units;
    }

    return [
        {
            unitId: 'comune',
            unitName: branca === 'E/G' ? 'Cucina comune di Reparto' : 'Cucina di gruppo',
            baseCount: getBaseReferenceHeadcount(branca, config),
            isStaffOrCommon: false,
        },
    ];
}

function exceptionAppliesToSlot(ex: AttendanceException, date: string, meal: MealType): boolean {
    if (ex.count <= 0) return false;
    if (ex.tipo === 'salta_pasto') {
        return ex.singleDate === date && ex.singleMeal === meal;
    }
    if (ex.tipo === 'arriva_dopo' && ex.fromDate && ex.fromMeal) {
        // Assente per tutti i pasti STRETTAMENTE prima di (fromDate, fromMeal)
        return compareMealPoints(date, meal, ex.fromDate, ex.fromMeal) < 0;
    }
    if (ex.tipo === 'parte_prima' && ex.toDate && ex.toMeal) {
        // Assente per tutti i pasti STRETTAMENTE dopo (toDate, toMeal)
        return compareMealPoints(date, meal, ex.toDate, ex.toMeal) > 0;
    }
    return false;
}

export interface SlotAttendanceResult {
    slotId: string;
    date: string;
    meal: MealType;
    cookedPorzioni: number;
    externalPorzioni: number;
    perUnitCooked: Record<string, number>;
}

export function resolveSlotAttendance(
    branca: BrancaType,
    config: CambusaPlanConfig,
    slot: MealSlotConfig
): SlotAttendanceResult {
    const units = getCookingUnits(branca, config);
    const totalBase = units.reduce((acc, u) => acc + u.baseCount, 0);

    // Applica eccezioni per unità (o proporzionalmente se non assegnate a una singola unità)
    const perUnitAvailable: Record<string, number> = {};
    let unassignedDelta = 0;

    for (const u of units) {
        perUnitAvailable[u.unitId] = u.baseCount;
    }

    for (const ex of config.eccezioni || []) {
        if (!exceptionAppliesToSlot(ex, slot.date, slot.meal)) continue;
        if (ex.unitId && perUnitAvailable[ex.unitId] !== undefined) {
            perUnitAvailable[ex.unitId] = Math.max(0, perUnitAvailable[ex.unitId] - ex.count);
        } else {
            unassignedDelta += ex.count;
        }
    }

    if (unassignedDelta > 0 && totalBase > 0) {
        let remainingToSubtract = unassignedDelta;
        for (const u of units) {
            if (remainingToSubtract <= 0) break;
            const avail = perUnitAvailable[u.unitId];
            const take = Math.min(avail, remainingToSubtract);
            perUnitAvailable[u.unitId] = avail - take;
            remainingToSubtract -= take;
        }
    }

    const totalPresentForSlot = Object.values(perUnitAvailable).reduce((s, n) => s + n, 0);

    if (!isCookedByCambusa(slot.source)) {
        // Pasto esterno (es. portato da casa o struttura), MA può avere un contributo parziale in cambusa (es. 5 capi mangiano in cambusa)
        const partial = Math.max(0, Math.min(totalPresentForSlot, slot.partialCookedCount ?? 0));
        if (partial === 0) {
            return {
                slotId: slot.id,
                date: slot.date,
                meal: slot.meal,
                cookedPorzioni: 0,
                externalPorzioni: totalPresentForSlot,
                perUnitCooked: Object.fromEntries(units.map((u) => [u.unitId, 0])),
            };
        }
        const perUnitCooked: Record<string, number> = {};
        let assigned = 0;
        for (let i = 0; i < units.length; i++) {
            const u = units[i];
            if (i === units.length - 1) {
                perUnitCooked[u.unitId] = Math.max(0, partial - assigned);
            } else {
                const share = totalPresentForSlot > 0 ? Math.round((perUnitAvailable[u.unitId] / totalPresentForSlot) * partial) : 0;
                perUnitCooked[u.unitId] = share;
                assigned += share;
            }
        }
        return {
            slotId: slot.id,
            date: slot.date,
            meal: slot.meal,
            cookedPorzioni: partial,
            externalPorzioni: Math.max(0, totalPresentForSlot - partial),
            perUnitCooked,
        };
    }

    // Pasto gestito dalla cambusa, eventualmente con quota parziale esterna
    const partialExt = Math.max(0, Math.min(totalPresentForSlot, slot.partialExternalCount ?? 0));
    if (partialExt === 0) {
        return {
            slotId: slot.id,
            date: slot.date,
            meal: slot.meal,
            cookedPorzioni: totalPresentForSlot,
            externalPorzioni: 0,
            perUnitCooked: perUnitAvailable,
        };
    }

    const cookedTotal = Math.max(0, totalPresentForSlot - partialExt);
    const perUnitCooked: Record<string, number> = {};
    let remainingExt = partialExt;
    for (const u of units) {
        const avail = perUnitAvailable[u.unitId];
        const extForUnit = Math.min(avail, remainingExt);
        perUnitCooked[u.unitId] = avail - extForUnit;
        remainingExt -= extForUnit;
    }

    return {
        slotId: slot.id,
        date: slot.date,
        meal: slot.meal,
        cookedPorzioni: cookedTotal,
        externalPorzioni: partialExt,
        perUnitCooked,
    };
}

export interface AttendanceOverview {
    personeRiferimento: number;
    momentiGestiti: number;
    momentiEsterniVisibili: number;
    porzioniComplessive: number;
    dateUniche: string[];
}

export function computeAttendanceOverview(branca: BrancaType, config: CambusaPlanConfig): AttendanceOverview {
    const personeRiferimento = getBaseReferenceHeadcount(branca, config);
    const dateSet = new Set<string>();
    let momentiGestiti = 0;
    let momentiEsterniVisibili = 0;
    let porzioniComplessive = 0;

    for (const slot of config.pasti) {
        dateSet.add(slot.date);
        if (slot.source === 'nessun_pasto') continue;

        const res = resolveSlotAttendance(branca, config, slot);
        if (res.cookedPorzioni > 0) {
            momentiGestiti++;
            porzioniComplessive += res.cookedPorzioni;
        }
        if (res.externalPorzioni > 0 && !isCookedByCambusa(slot.source)) {
            momentiEsterniVisibili++;
        }
    }

    return {
        personeRiferimento,
        momentiGestiti,
        momentiEsterniVisibili,
        porzioniComplessive,
        dateUniche: Array.from(dateSet).sort(),
    };
}

export interface DietaryLotsComputation {
    lots: DietaryLot[];
    needsOverlapClarification: boolean;
    overlapWarning?: string;
}

/**
 * Calcola lotti anonimi disgiunti di porzioni applicando le sovrapposizioni confermate
 * senza mai sottrarre due volte la stessa persona (Prova F).
 */
export function computeDietaryLots(
    totalPortions: number,
    reserved: CambusaReservedConstraints,
    unitId?: string
): DietaryLotsComputation {
    if (totalPortions <= 0) {
        return { lots: [], needsOverlapClarification: false };
    }

    const relevantReqs = (reserved.vincoli || []).filter(
        (r) => r.count > 0 && (!r.unitId || !unitId || r.unitId === unitId) && r.severity !== 'preferenza'
    );

    if (relevantReqs.length === 0) {
        return {
            lots: [
                {
                    lotKey: 'base',
                    label: `Base ${totalPortions}`,
                    count: totalPortions,
                    activeRequirements: [],
                    allergenExclusions: [],
                    excludedIngredients: [],
                    dietFlags: [],
                    requiresSeparatePrep: false,
                    isBase: true,
                },
            ],
            needsOverlapClarification: false,
        };
    }

    const reqById = new Map<string, DietaryRequirement>(relevantReqs.map((r) => [r.id, r]));
    const consumedCountByReq = new Map<string, number>();
    const lots: DietaryLot[] = [];
    let specialTotal = 0;

    // 1. Crea prima i lotti con vincoli sovrapposti esplicitamente (es. 1 persona con esclusione latte + uovo)
    for (const ov of reserved.sovrapposizioni || []) {
        if (ov.count <= 0) continue;
        const activeReqs = ov.requirementIds.map((id) => reqById.get(id)).filter((r): r is DietaryRequirement => Boolean(r));
        if (activeReqs.length === 0) continue;

        const maxAssignable = Math.min(
            ov.count,
            ...activeReqs.map((r) => Math.max(0, r.count - (consumedCountByReq.get(r.id) || 0))),
            Math.max(0, totalPortions - specialTotal)
        );
        if (maxAssignable <= 0) continue;

        for (const r of activeReqs) {
            consumedCountByReq.set(r.id, (consumedCountByReq.get(r.id) || 0) + maxAssignable);
        }
        specialTotal += maxAssignable;

        const letter = String.fromCharCode(66 + lots.length); // B, C, D...
        lots.push(buildSpecialLot(`var_${letter.toLowerCase()}`, `Variante ${letter}`, maxAssignable, activeReqs));
    }

    // 2. Crea i lotti residui per ciascun requisito non ancora assorbito da sovrapposizioni
    let needsOverlapClarification = false;
    let overlapWarning: string | undefined;

    for (const r of relevantReqs) {
        const alreadyCovered = consumedCountByReq.get(r.id) || 0;
        const remainingForReq = Math.max(0, r.count - alreadyCovered);
        if (remainingForReq === 0) continue;

        const availablePool = Math.max(0, totalPortions - specialTotal);
        if (remainingForReq > availablePool) {
            needsOverlapClarification = true;
            overlapWarning = 'I conteggi dei vincoli superano i coperti: conferma come si sovrappongono le esigenze sullo stesso lotto.';
        }

        const take = Math.min(remainingForReq, availablePool);
        if (take <= 0) continue;
        specialTotal += take;
        const letter = String.fromCharCode(66 + lots.length);
        lots.push(buildSpecialLot(`var_${letter.toLowerCase()}`, `Variante ${letter}`, take, [r]));
    }

    // Avvisa se ci sono più requisiti attivi senza alcuna sovrapposizione dichiarata/confermata
    if (relevantReqs.length > 1 && (reserved.sovrapposizioni || []).length === 0) {
        const sumCounts = relevantReqs.reduce((s, r) => s + r.count, 0);
        if (sumCounts > totalPortions) {
            needsOverlapClarification = true;
            overlapWarning = 'Più esigenze alimentari attive: verifica se alcune ricadono sulla stessa persona.';
        }
    }

    const baseCount = Math.max(0, totalPortions - specialTotal);
    const orderedLots: DietaryLot[] = [];
    if (baseCount > 0) {
        orderedLots.push({
            lotKey: 'base',
            label: `Base ${baseCount}`,
            count: baseCount,
            activeRequirements: [],
            allergenExclusions: [],
            excludedIngredients: [],
            dietFlags: [],
            requiresSeparatePrep: false,
            isBase: true,
        });
    }
    orderedLots.push(...lots);

    return {
        lots: orderedLots,
        needsOverlapClarification,
        overlapWarning,
    };
}

function buildSpecialLot(
    lotKey: string,
    variantTitle: string,
    count: number,
    reqs: DietaryRequirement[]
): DietaryLot {
    const allergenSet = new Set<DietaryRequirement['allergenIds'][number]>();
    const ingredientSet = new Set<string>();
    const dietSet = new Set<'vegetariano' | 'vegano' | 'no_maiale'>();
    let requiresSeparatePrep = false;

    for (const r of reqs) {
        for (const a of r.allergenIds) allergenSet.add(a);
        for (const i of r.excludedIngredientIds) ingredientSet.add(i);
        if (r.dietFlag) dietSet.add(r.dietFlag);
        if (r.requiresSeparatePrep || r.severity === 'obbligatoria') requiresSeparatePrep = true;
    }

    return {
        lotKey,
        label: `${variantTitle} ${count} (${reqs.map((r) => r.label).join(' + ')})`,
        count,
        activeRequirements: reqs,
        allergenExclusions: Array.from(allergenSet),
        excludedIngredients: Array.from(ingredientSet),
        dietFlags: Array.from(dietSet),
        requiresSeparatePrep,
        isBase: false,
    };
}

export function extractPreferenceExclusions(reserved: CambusaReservedConstraints): string[] {
    const out = new Set<string>();
    for (const r of reserved.vincoli || []) {
        if (r.severity === 'preferenza') {
            for (const id of r.excludedIngredientIds) out.add(id);
        }
    }
    return Array.from(out);
}
