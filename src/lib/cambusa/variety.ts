import {
    CambusaPlan,
    RecipeDefinition,
    VarietyObservation,
    VarietyReport,
} from './types';
import { getIngredientById } from './ingredients';
import { getRecipeById } from './catalog';
import { isCookedByCambusa, resolveSlotAttendance } from './attendance';
import { calculateShoppingDiff, calculateShoppingSummary } from './shopping';
import { formatCompactDateIt } from './dates';

/**
 * Analisi descrittiva della varietà del menu ("Come varia il menu?").
 * Zero voti su 100, zero calorie, zero giudizi clinici: solo osservazioni
 * su ciò che la cambusa gestisce effettivamente, con denominatore esplicito e azioni applicabili.
 */
export function analyzeMenuVariety(
    plan: CambusaPlan,
    customRecipes: RecipeDefinition[] = []
): VarietyReport {
    const customMap = new Map<string, RecipeDefinition>(customRecipes.map((r) => [r.id, r]));
    const config = plan.configurazione;

    const managedSlots = config.pasti.filter((s) => {
        if (s.source === 'nessun_pasto') return false;
        const att = resolveSlotAttendance(plan.branca, config, s);
        return att.cookedPorzioni > 0;
    });

    const slotsByDate = new Map<string, typeof managedSlots>();
    for (const s of config.pasti) {
        if (!slotsByDate.has(s.date)) slotsByDate.set(s.date, []);
        if (isCookedByCambusa(s.source) || (s.partialCookedCount || 0) > 0) {
            slotsByDate.get(s.date)!.push(s);
        }
    }

    const giorniParziali: string[] = [];
    for (const [date, daySlots] of slotsByDate.entries()) {
        const mainInDay = daySlots.filter((s) => s.meal === 'pranzo' || s.meal === 'cena');
        if (mainInDay.length === 1) {
            giorniParziali.push(`${formatCompactDateIt(date)} · solo ${mainInDay[0].meal}`);
        }
    }

    const mainManagedSlots = managedSlots.filter((s) => s.meal === 'pranzo' || s.meal === 'cena');
    let verdureInPastiPrincipali = 0;
    let fruttaInMomenti = 0;
    const proteinSourcesSet = new Set<string>();
    const missingVegSlots: Array<{ slotId: string; date: string; meal: string }> = [];

    const dinnerRecipesByDate: Array<{ date: string; recipeId: string; recipeName: string }> = [];
    const lunchRecipesByDate: Array<{ date: string; recipeId: string; recipeName: string }> = [];

    for (const slot of managedSlots) {
        const assignments = config.menuAssignments.filter((a) => a.slotId === slot.id);
        let hasVeg = false;
        let hasFruit = false;

        for (const assign of assignments) {
            for (const c of assign.courses) {
                const rec = c.recipeSnapshot || customMap.get(c.recipeId) || getRecipeById(c.recipeId);
                if (!rec) continue;

                if (assign.courses[0]?.courseId === c.courseId) {
                    if (slot.meal === 'cena') dinnerRecipesByDate.push({ date: slot.date, recipeId: rec.id, recipeName: rec.nome });
                    if (slot.meal === 'pranzo') lunchRecipesByDate.push({ date: slot.date, recipeId: rec.id, recipeName: rec.nome });
                }

                for (const ri of rec.ingredienti) {
                    const ing = getIngredientById(ri.ingredientId);
                    if (!ing || ing.isCondimento) continue; // Erbe/condimenti non equivalgono a un contorno!
                    if (ing.ruoliVarieta.includes('ortaggio')) hasVeg = true;
                    if (ing.ruoliVarieta.includes('frutta')) hasFruit = true;
                    if (ing.ruoliVarieta.includes('proteina')) {
                        if (ing.ruoliVarieta.includes('legume')) proteinSourcesSet.add('Legumi');
                        else if (ing.id.includes('tonno')) proteinSourcesSet.add('Pesce');
                        else if (ing.id.includes('uova')) proteinSourcesSet.add('Uova');
                        else if (ing.id.includes('pollo') || ing.id.includes('prosciutto')) proteinSourcesSet.add('Carne');
                        else if (ing.id.includes('latte') || ing.id.includes('yogurt') || ing.id.includes('formaggio') || ing.id.includes('parmigiano')) {
                            proteinSourcesSet.add('Latticini');
                        }
                    }
                }
            }
        }

        if (slot.meal === 'pranzo' || slot.meal === 'cena') {
            if (hasVeg) {
                verdureInPastiPrincipali++;
            } else {
                missingVegSlots.push({ slotId: slot.id, date: slot.date, meal: slot.meal });
            }
        }
        if (hasFruit) {
            fruttaInMomenti++;
        }
    }

    const osservazioni: VarietyObservation[] = [];

    if (giorniParziali.length > 0) {
        osservazioni.push({
            id: 'obs_parziali',
            tipo: 'info',
            testo: `Valutazione parziale su alcune giornate (${giorniParziali.join(', ')}): i pasti esterni o non gestiti non vengono contati come carenze.`,
        });
    }

    if (mainManagedSlots.length > 0) {
        osservazioni.push({
            id: 'obs_verdure',
            tipo: 'info',
            testo: `Verdure previste in ${verdureInPastiPrincipali} dei ${mainManagedSlots.length} pasti principali che gestiamo.`,
            denominatore: `${verdureInPastiPrincipali}/${mainManagedSlots.length}`,
        });
    }

    // Ripetizioni consecutive a cena o pranzo
    for (let i = 1; i < dinnerRecipesByDate.length; i++) {
        if (dinnerRecipesByDate[i].recipeId === dinnerRecipesByDate[i - 1].recipeId) {
            osservazioni.push({
                id: `obs_rep_cena_${i}`,
                tipo: 'suggerimento',
                testo: `La stessa preparazione (${dinnerRecipesByDate[i].recipeName}) compare in due cene consecutive.`,
            });
        }
    }

    // Suggerimenti applicabili concreti con delta reale (prezzo, confezioni, peso)
    const beforeSummary = calculateShoppingSummary(plan, customRecipes);
    const inListIngredientIds = new Set(beforeSummary.items.map((i) => i.ingredienteId).filter(Boolean));
    const preferredSideId =
        inListIngredientIds.has('carote') && plan.configurazione.cucina.hasAcquaPotabile !== false
            ? 'contorno_carote_crude_olio_limone'
            : 'contorno_finocchi_arance';
    const sideRecipe = getRecipeById(preferredSideId);

    for (const ms of missingVegSlots.slice(0, 2)) {
        if (!sideRecipe) continue;
        const targetAssignment = config.menuAssignments.find((a) => a.slotId === ms.slotId);
        if (!targetAssignment) continue;

        const simulatedPlan: CambusaPlan = {
            ...plan,
            configurazione: {
                ...config,
                menuAssignments: config.menuAssignments.map((a) =>
                    a.slotId === ms.slotId && a.unitId === targetAssignment.unitId
                        ? {
                              ...a,
                              courses: [
                                  ...a.courses,
                                  {
                                      courseId: `${a.slotId}_${a.unitId}_side_sug`,
                                      recipeId: sideRecipe.id,
                                      recipeVersion: sideRecipe.version,
                                      recipeSnapshot: sideRecipe,
                                  },
                              ],
                          }
                        : a
                ),
            },
        };
        const afterSummary = calculateShoppingSummary(simulatedPlan, customRecipes);
        const diff = calculateShoppingDiff(beforeSummary, afterSummary);
        const deltaWeight = afterSummary.items.reduce((s, i) => s + (i.pesoLordoGrams || 0), 0) -
            beforeSummary.items.reduce((s, i) => s + (i.pesoLordoGrams || 0), 0);

        osservazioni.push({
            id: `sug_veg_${ms.slotId}`,
            tipo: 'suggerimento',
            testo: `${formatCompactDateIt(ms.date)} a ${ms.meal} manca un contorno di verdure. Puoi aggiungere "${sideRecipe.nome}".`,
            azioneSuggerita: {
                label: inListIngredientIds.has('carote') && preferredSideId === 'contorno_carote_crude_olio_limone'
                    ? 'Aggiungi carote già in lista'
                    : `Aggiungi ${sideRecipe.nome}`,
                slotId: ms.slotId,
                unitId: targetAssignment.unitId,
                actionType: 'add_contorno',
                recipeId: sideRecipe.id,
                deltaPrezzoCentesimi: diff.hasMissingPrices ? null : diff.deltaTotaleCentesimi,
                deltaConfezioni: diff.deltaConfezioniTotali,
                deltaPesoGrams: deltaWeight,
            },
        });
    }

    return {
        pastiGestitiPrincipali: mainManagedSlots.length,
        giorniTotali: slotsByDate.size,
        giorniParziali,
        verdureInPastiPrincipali,
        fruttaInMomenti,
        fontiProteicheDistinte: Array.from(proteinSourcesSet),
        osservazioni,
        comeValutiamo: [
            'Valutiamo insieme tutte le portate previste nei soli pasti gestiti dalla cambusa.',
            'Erbe aromatiche, spezie e tracce di condimenti non vengono contati come porzione di verdura o proteina.',
            'I pasti portati da casa, forniti dalla struttura o le giornate parziali restano visibili ma non abbassano il risultato.',
            'Le osservazioni aiutano lo staff a variare le proposte; per esigenze individuali fanno fede le indicazioni concordate con le famiglie.',
        ],
    };
}
