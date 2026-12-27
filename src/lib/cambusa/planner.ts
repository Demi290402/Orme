import {
    CambusaPlan,
    CambusaPlanConfig,
    DietaryLot,
    MealCourseAssignment,
    MealSlotAssignment,
    MealSlotConfig,
    RecipeDefinition,
} from './types';
import {
    computeDietaryLots,
    extractPreferenceExclusions,
    getCookingUnits,
    resolveSlotAttendance,
} from './attendance';
import { evaluateRecipeCompatibility, getEffectiveKitchenForSlot } from './compatibility';
import { getActivitiesForDate } from './activities';
import { getIngredientById } from './ingredients';
import { RECIPE_CATALOG, getRecipeById } from './catalog';
import { BrancaType } from '@/types';

export interface ScoredRecipeCandidate {
    recipe: RecipeDefinition;
    score: number;
    reasonText: string;
    hasUncertainTraces: boolean;
}

function getAllRecipesMap(customRecipes: RecipeDefinition[]): Map<string, RecipeDefinition> {
    const map = new Map<string, RecipeDefinition>();
    for (const r of RECIPE_CATALOG) map.set(r.id, r);
    for (const r of customRecipes) map.set(r.id, r);
    return map;
}

function hashSeed(str: string, seed: number): number {
    let h = seed * 2654435761;
    for (let i = 0; i < str.length; i++) {
        h = ((h << 5) - h + str.charCodeAt(i)) | 0;
    }
    return Math.abs(h) % 97;
}

function estimateRecipeCostPerPortionCents(recipe: RecipeDefinition): number {
    let total = 0;
    for (const ri of recipe.ingredienti) {
        if (!ri.quantitaPerResa || !ri.unita) continue;
        const ing = getIngredientById(ri.ingredientId);
        if (!ing || ing.formati.length === 0) continue;
        const fmt = ing.formati[0];
        if (!fmt.prezzoIndicativoCentesimi || fmt.contenutoUtile <= 0) continue;
        let qtyInFmtUnit = ri.quantitaPerResa;
        if (ri.unita === 'kg' && fmt.unitaContenuto === 'g') qtyInFmtUnit *= 1000;
        if (ri.unita === 'l' && fmt.unitaContenuto === 'ml') qtyInFmtUnit *= 1000;
        total += (qtyInFmtUnit / fmt.contenutoUtile) * fmt.prezzoIndicativoCentesimi;
    }
    return Math.round(total / Math.max(1, recipe.resaBasePorzioni));
}

function estimateRecipeWeightPerPortionGrams(recipe: RecipeDefinition): number {
    let total = 0;
    for (const ri of recipe.ingredienti) {
        if (!ri.quantitaPerResa || !ri.unita) continue;
        const ing = getIngredientById(ri.ingredientId);
        if (ri.unita === 'g') total += ri.quantitaPerResa;
        else if (ri.unita === 'kg') total += ri.quantitaPerResa * 1000;
        else if (ing?.pesoPerUnitaBaseGrams) total += ri.quantitaPerResa * ing.pesoPerUnitaBaseGrams;
    }
    return Math.round(total / Math.max(1, recipe.resaBasePorzioni));
}

export function explainRecipeChoice(
    recipe: RecipeDefinition,
    config: CambusaPlanConfig
): string {
    const reasons: string[] = [];
    if (recipe.cottura === 'nessuna') {
        reasons.push('Senza cottura');
    } else if (recipe.unaPentola) {
        reasons.push('Una sola pentola');
    }
    const totMin = recipe.tempoPrepMin + recipe.tempoCotturaMin;
    reasons.push(`${totMin} minuti`);

    const pantryIds = new Set((config.dispensa || []).filter((d) => d.quantita > 0).map((d) => d.ingredientId));
    const matchedPantry = recipe.ingredienti
        .map((ri) => getIngredientById(ri.ingredientId))
        .filter((ing): ing is NonNullable<typeof ing> => Boolean(ing && pantryIds.has(ing.id)));
    if (matchedPantry.length > 0) {
        reasons.push(`usa ${matchedPantry[0].nome.toLowerCase()} già disponibile`);
    } else if (recipe.trasportabile) {
        reasons.push('facile da trasportare');
    }

    return reasons.join(' · ');
}

function findBestCandidatesForLot(params: {
    branca: BrancaType;
    config: CambusaPlanConfig;
    slot: MealSlotConfig;
    unitId: string;
    lot: DietaryLot;
    totalUnitPortions: number;
    allRecipes: RecipeDefinition[];
    recentRecipeIds: string[];
    prefExclusions: string[];
    preferLowerCost?: boolean;
}): ScoredRecipeCandidate[] {
    const {
        branca,
        config,
        slot,
        unitId,
        lot,
        totalUnitPortions,
        allRecipes,
        recentRecipeIds,
        prefExclusions,
        preferLowerCost,
    } = params;

        const { kitchen } = getEffectiveKitchenForSlot(config, slot.date, unitId);
    const dayActivities = getActivitiesForDate(config.attivitaProgrammate, slot.date);
    const hasLightTrailLunch = dayActivities.some((a) => a.mealEffect === 'pranzo_sacco_leggero');
    const hasHikeDay = dayActivities.some((a) => a.mealEffect === 'giornata_hike_zaino');
    const hasFiestaDinner = dayActivities.some((a) => a.mealEffect === 'cena_festa_veloce');
    const pantryIds = new Set((config.dispensa || []).filter((d) => d.quantita > 0).map((d) => d.ingredientId));
    const candidates: ScoredRecipeCandidate[] = [];

    for (const recipe of allRecipes) {
        if (!Array.isArray(recipe.momentiAdatti) || !recipe.momentiAdatti.includes(slot.meal)) continue;
        if (!Array.isArray(recipe.ingredienti)) continue;
        // Evita di proporre contorni o extra da soli come portata principale
        if (
            (slot.meal === 'pranzo' || slot.meal === 'cena') &&
            (recipe.categoria === 'contorno' || recipe.categoria === 'extra')
        ) {
            continue;
        }
        // Per pasti al sacco prediligi ricette di categoria pranzo_al_sacco o comunque trasportabili
        if (slot.source === 'sacco_nostro' && !recipe.trasportabile) continue;

        const compat = evaluateRecipeCompatibility({
            recipe,
            source: slot.source,
            kitchen,
            lot,
            totalSlotPortions: totalUnitPortions,
            preferenceExcludedIngredientIds: prefExclusions,
        });

        if (!compat.compatible) continue;

        let score = 100;
        // Penalizza fortemente se ha tracce incerte per allergeni del lotto
        if (compat.hasUncertainAllergenTraces) score -= 45;
        score -= compat.preferencePenalty;

        // Varietà: penalizza piatti già apparsi di recente (soprattutto pasto consecutivo)
        const lastIdx = recentRecipeIds.lastIndexOf(recipe.id);
        if (lastIdx !== -1) {
            const dist = recentRecipeIds.length - lastIdx;
            score -= dist <= 2 ? 70 : 35;
        }

        // Uso dispensa già disponibile
        const usesPantry = recipe.ingredienti.some((ri) => pantryIds.has(ri.ingredientId));
        if (usesPantry) score += 18;

        // Pesi specifici per modalità scout (trasparenti e regolabili)
        if (branca === 'L/C' || config.cookingMode === 'centralizzata') {
            if (recipe.unaPentola) score += 12;
            if (recipe.maxPorzioniPerLotto === null || recipe.maxPorzioniPerLotto >= totalUnitPortions) score += 10;
        }
        if (branca === 'E/G' || config.cookingMode === 'squadriglie') {
            if (recipe.tempoPrepMin + recipe.tempoCotturaMin <= 30) score += 10;
            if (recipe.unaPentola) score += 8;
        }
        if (branca === 'R/S' || config.cookingMode === 'tappe_route') {
            if (recipe.unaPentola) score += 18;
            if (recipe.trasportabile) score += 12;
            const grams = estimateRecipeWeightPerPortionGrams(recipe);
            score -= Math.min(25, Math.round(grams / 40));
            if (recipe.acquaPreparazioneMlPerPorzione > 400) score -= 12;
        }

        // Preferenza forte per ricette facili, veloci e gradite ai ragazzi
        if (recipe.isFacileVeloce) score += 18;
        if (recipe.tempoPrepMin + recipe.tempoCotturaMin <= 22) score += 8;

        // Adattamento automatico alle attività programmate (Uscita Natura, Hike, Serata Fiesta)
        if (hasLightTrailLunch && slot.meal === 'pranzo') {
            if (recipe.id === 'sacco_panino_cotto_mozzarella_mela') score += 32;
            else if (recipe.categoria === 'pranzo_al_sacco') score += 18;
        }
        if (hasHikeDay) {
            if (recipe.trasportabile) score += 24;
            if (recipe.unaPentola || recipe.cottura === 'nessuna') score += 14;
            const grams = estimateRecipeWeightPerPortionGrams(recipe);
            score -= Math.min(25, Math.round(grams / 40));
        }
        if (hasFiestaDinner && slot.meal === 'cena') {
            if (recipe.id === 'cena_fiesta_panino_wurstel' || recipe.id === 'cena_hamburger_patatine_forno') {
                score += 34;
            }
        }

        if (slot.source === 'sacco_nostro' && recipe.categoria === 'pranzo_al_sacco') {
            score += 20;
        }

        const costPerPortion = estimateRecipeCostPerPortionCents(recipe);
        if (preferLowerCost) {
            score -= Math.round(costPerPortion / 15);
        }

        // Tie-breaker deterministico basato sul seed per "Altra proposta"
        score += (hashSeed(`${slot.id}:${unitId}:${recipe.id}`, config.proposalSeed) % 9) - 4;

        candidates.push({
            recipe,
            score,
            reasonText: explainRecipeChoice(recipe, config),
            hasUncertainTraces: compat.hasUncertainAllergenTraces,
        });
    }

    return candidates.sort((a, b) => b.score - a.score || a.recipe.id.localeCompare(b.recipe.id));
}

export function generateMenuAssignments(
    plan: CambusaPlan,
    customRecipes: RecipeDefinition[] = [],
    options: { respectLocks?: boolean; preferLowerCost?: boolean } = {}
): MealSlotAssignment[] {
    const respectLocks = options.respectLocks !== false;
    const allRecipesMap = getAllRecipesMap(customRecipes);
    const allRecipes = Array.from(allRecipesMap.values());
    const prefExclusions = extractPreferenceExclusions(plan.vincoliRiservati);
    const existingByKey = new Map<string, MealSlotAssignment>();

    for (const a of plan.configurazione.menuAssignments || []) {
        existingByKey.set(`${a.slotId}::${a.unitId}`, a);
    }

    const sortedSlots = [...plan.configurazione.pasti].sort((a, b) =>
        a.date !== b.date ? a.date.localeCompare(b.date) : a.meal.localeCompare(b.meal)
    );
    const units = getCookingUnits(plan.branca, plan.configurazione);
    const recentByUnit = new Map<string, string[]>();
    const result: MealSlotAssignment[] = [];

    for (const slot of sortedSlots) {
        const att = resolveSlotAttendance(plan.branca, plan.configurazione, slot);
        if (att.cookedPorzioni <= 0) continue;

        const targetUnits =
            slot.unitSharing === 'comune' || units.length === 1
                ? [{ unitId: 'comune', unitName: 'Cucina comune', portions: att.cookedPorzioni }]
                : units
                      .map((u) => ({
                          unitId: u.unitId,
                          unitName: u.unitName,
                          portions: att.perUnitCooked[u.unitId] || 0,
                      }))
                      .filter((u) => u.portions > 0);

        let sharedMenuRecipeForSlot: RecipeDefinition | null = null;

        for (const u of targetUnits) {
            const key = `${slot.id}::${u.unitId}`;
            const existing = existingByKey.get(key);
            const { kitchen } = getEffectiveKitchenForSlot(plan.configurazione, slot.date, u.unitId);

            // Se bloccato dall'utente, mantieni e verifica compatibilità
            if (respectLocks && existing && existing.locked && existing.courses.length > 0) {
                const lockedIssues: string[] = [];
                const lotsRes = computeDietaryLots(
                    u.portions,
                    plan.vincoliRiservati,
                    u.unitId === 'comune' ? undefined : u.unitId
                );
                for (const c of existing.courses) {
                    const rec = c.recipeSnapshot || allRecipesMap.get(c.recipeId) || getRecipeById(c.recipeId);
                    if (!rec) {
                        lockedIssues.push(`Ricetta ${c.recipeId} non trovata.`);
                        continue;
                    }
                    const baseLot = lotsRes.lots.find((l) => l.isBase) || lotsRes.lots[0];
                    if (baseLot) {
                        const compat = evaluateRecipeCompatibility({
                            recipe: rec,
                            source: slot.source,
                            kitchen,
                            lot: baseLot,
                            totalSlotPortions: u.portions,
                            preferenceExcludedIngredientIds: prefExclusions,
                        });
                        if (!compat.compatible) {
                            lockedIssues.push(...compat.rejectionReasons);
                        }
                    }
                }
                result.push({
                    ...existing,
                    blockingIssue: lockedIssues.length > 0 ? lockedIssues[0] : undefined,
                });
                const mainId = existing.courses[0]?.recipeId;
                if (mainId) {
                    const prev = recentByUnit.get(u.unitId) || [];
                    recentByUnit.set(u.unitId, [...prev, mainId]);
                }
                continue;
            }

            const lotsRes = computeDietaryLots(
                u.portions,
                plan.vincoliRiservati,
                u.unitId === 'comune' ? undefined : u.unitId
            );
            const recent = recentByUnit.get(u.unitId) || [];

            // Scegli un piatto base (se tutti i lotti possono condividerlo, ancora meglio!)
            const baseLot = lotsRes.lots.find((l) => l.isBase) || lotsRes.lots[0];
            if (!baseLot) continue;

            let chosenMain: ScoredRecipeCandidate | undefined;
            if (slot.unitSharing === 'stesso_menu' && sharedMenuRecipeForSlot) {
                const compat = evaluateRecipeCompatibility({
                    recipe: sharedMenuRecipeForSlot,
                    source: slot.source,
                    kitchen,
                    lot: baseLot,
                    totalSlotPortions: u.portions,
                    preferenceExcludedIngredientIds: prefExclusions,
                });
                if (compat.compatible) {
                    chosenMain = {
                        recipe: sharedMenuRecipeForSlot,
                        score: 100,
                        reasonText: explainRecipeChoice(sharedMenuRecipeForSlot, plan.configurazione),
                        hasUncertainTraces: compat.hasUncertainAllergenTraces,
                    };
                }
            }

            if (!chosenMain) {
                const candidates = findBestCandidatesForLot({
                    branca: plan.branca,
                    config: plan.configurazione,
                    slot,
                    unitId: u.unitId,
                    lot: baseLot,
                    totalUnitPortions: u.portions,
                    allRecipes,
                    recentRecipeIds: recent,
                    prefExclusions,
                    preferLowerCost: options.preferLowerCost,
                });
                chosenMain = candidates[0];
            }

            if (!chosenMain) {
                const fallbackMsg = buildNoSolutionMessage(slot, kitchen.profile, kitchen.hasFrigo);
                result.push({
                    slotId: slot.id,
                    date: slot.date,
                    meal: slot.meal,
                    unitId: u.unitId,
                    courses: [],
                    blockingIssue: fallbackMsg,
                });
                continue;
            }

            if (slot.unitSharing === 'stesso_menu' && !sharedMenuRecipeForSlot) {
                sharedMenuRecipeForSlot = chosenMain.recipe;
            }

            // Controlla se i lotti speciali hanno bisogno di una variante dedicata
            const lotOverrides: MealCourseAssignment['lotOverrides'] = {};
            for (const lot of lotsRes.lots) {
                if (lot.isBase) continue;
                const compatForLot = evaluateRecipeCompatibility({
                    recipe: chosenMain.recipe,
                    source: slot.source,
                    kitchen,
                    lot,
                    totalSlotPortions: lot.count,
                    preferenceExcludedIngredientIds: prefExclusions,
                });
                if (!compatForLot.compatible || compatForLot.hasUncertainAllergenTraces) {
                    const altCandidates = findBestCandidatesForLot({
                        branca: plan.branca,
                        config: plan.configurazione,
                        slot,
                        unitId: u.unitId,
                        lot,
                        totalUnitPortions: lot.count,
                        allRecipes,
                        recentRecipeIds: [],
                        prefExclusions,
                    });
                    const cleanAlt = altCandidates.find((c) => !c.hasUncertainTraces) || altCandidates[0];
                    if (cleanAlt && cleanAlt.recipe.id !== chosenMain.recipe.id) {
                        lotOverrides[lot.lotKey] = {
                            recipeId: cleanAlt.recipe.id,
                            recipeVersion: cleanAlt.recipe.version,
                            recipeSnapshot: cleanAlt.recipe,
                        };
                    }
                }
            }

            const courses: MealCourseAssignment[] = [
                {
                    courseId: `${slot.id}_${u.unitId}_c1`,
                    recipeId: chosenMain.recipe.id,
                    recipeVersion: chosenMain.recipe.version,
                    recipeSnapshot: chosenMain.recipe,
                    lotOverrides: Object.keys(lotOverrides).length > 0 ? lotOverrides : undefined,
                    reasonText: chosenMain.reasonText,
                },
            ];

            // Aggiungi un contorno leggero per pranzo/cena se non è già un piatto al sacco completo e c'è compatibilità
            if (
                (slot.meal === 'pranzo' || slot.meal === 'cena') &&
                slot.source === 'cucina_noi' &&
                chosenMain.recipe.categoria === 'primo'
            ) {
                const sideCandidates = allRecipes.filter(
                    (r) =>
                        r.categoria === 'contorno' &&
                        r.momentiAdatti.includes(slot.meal) &&
                        evaluateRecipeCompatibility({
                            recipe: r,
                            source: slot.source,
                            kitchen,
                            lot: baseLot,
                            totalSlotPortions: u.portions,
                            preferenceExcludedIngredientIds: prefExclusions,
                        }).compatible
                );
                if (sideCandidates.length > 0) {
                    const side = sideCandidates[hashSeed(`${slot.id}:side`, plan.configurazione.proposalSeed) % sideCandidates.length];
                    courses.push({
                        courseId: `${slot.id}_${u.unitId}_c2`,
                        recipeId: side.id,
                        recipeVersion: side.version,
                        recipeSnapshot: side,
                        reasonText: explainRecipeChoice(side, plan.configurazione),
                    });
                }
            }

            recentByUnit.set(u.unitId, [...recent, chosenMain.recipe.id]);
            result.push({
                slotId: slot.id,
                date: slot.date,
                meal: slot.meal,
                unitId: u.unitId,
                courses,
            });
        }
    }

    return result;
}

function buildNoSolutionMessage(
    slot: MealSlotConfig,
    profile: CambusaPlanConfig['cucina']['profile'],
    hasFrigo: boolean | 'da_confermare'
): string {
    if (profile === 'senza_cottura' && slot.source === 'cucina_noi') {
        return `Per ${slot.meal} del ${slot.date} nessun piatto compatibile con tutti i vincoli: puoi usare un piatto freddo o abilitare un fornello.`;
    }
    if (hasFrigo !== true) {
        return `Nessuna ricetta compatibile senza frigorifero e con i vincoli attivi per ${slot.meal} del ${slot.date}.`;
    }
    return `Nessuna ricetta compatibile con i vincoli attivi per ${slot.meal} del ${slot.date}. Usa una ricetta del gruppo o rivedi i vincoli.`;
}

export function getCompatibleAlternatives(
    plan: CambusaPlan,
    slotId: string,
    unitId: string,
    customRecipes: RecipeDefinition[] = [],
    excludeRecipeId?: string
): ScoredRecipeCandidate[] {
    const slot = plan.configurazione.pasti.find((s) => s.id === slotId);
    if (!slot) return [];
    const att = resolveSlotAttendance(plan.branca, plan.configurazione, slot);
    const portions = unitId === 'comune' ? att.cookedPorzioni : att.perUnitCooked[unitId] || 0;
    if (portions <= 0) return [];

    const lotsRes = computeDietaryLots(
        portions,
        plan.vincoliRiservati,
        unitId === 'comune' ? undefined : unitId
    );
    const baseLot = lotsRes.lots.find((l) => l.isBase) || lotsRes.lots[0];
    if (!baseLot) return [];

    const allRecipes = Array.from(getAllRecipesMap(customRecipes).values());
    const prefExclusions = extractPreferenceExclusions(plan.vincoliRiservati);

    return findBestCandidatesForLot({
        branca: plan.branca,
        config: plan.configurazione,
        slot,
        unitId,
        lot: baseLot,
        totalUnitPortions: portions,
        allRecipes,
        recentRecipeIds: [],
        prefExclusions,
    }).filter((c) => c.recipe.id !== excludeRecipeId);
}
