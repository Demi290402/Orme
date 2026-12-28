import {
    AllergenId,
    CambusaPlanConfig,
    DietaryLot,
    KitchenConfig,
    KitchenEquipmentId,
    MealSource,
    RecipeDefinition,
    RouteStageConfig,
} from './types';
import { getIngredientById } from './ingredients';
import { getActivitiesForDate } from './activities';

export interface RecipeCompatibilityResult {
    compatible: boolean;
    hasVerificationWarnings: boolean;
    hasUncertainAllergenTraces: boolean;
    rejectionReasons: string[];
    verificationWarnings: string[];
    batchAlerts: string[];
    batchesRequired: number;
    preferencePenalty: number;
}

export function getEffectiveKitchenForSlot(
    config: CambusaPlanConfig,
    date: string,
    unitId: string
): { kitchen: KitchenConfig; stage?: RouteStageConfig } {
    let baseKitchen: KitchenConfig = config.cucina;
    if (unitId !== 'comune' && config.cucina.unitOverrides?.[unitId]) {
        baseKitchen = {
            ...config.cucina,
            ...config.cucina.unitOverrides[unitId],
        };
    }

    if (config.cookingMode === 'tappe_route' && config.tappe.length > 0) {
        const stage = config.tappe.find((t) => date >= t.dateStart && date <= t.dateEnd);
        if (stage) {
            return {
                stage,
                kitchen: {
                    ...baseKitchen,
                    profile: stage.cucina,
                    hasAcquaPotabile:
                        stage.acquaPotabile === 'confermata'
                            ? true
                            : stage.acquaPotabile === 'incerta'
                              ? 'da_confermare'
                              : false,
                    divietoFuochi: stage.divietoFuochi,
                    tempoMaxMin: stage.tempoMaxMin,
                    hasFrigo: stage.hasFrigo,
                },
            };
        }
    }

    const dayActivities = getActivitiesForDate(config.attivitaProgrammate, date);
    const hasHikeDay = dayActivities.some((a) => a.mealEffect === 'giornata_hike_zaino');
    if (hasHikeDay) {
        return {
            kitchen: {
                ...baseKitchen,
                profile: baseKitchen.profile === 'senza_cottura' ? 'senza_cottura' : 'fornellino',
                hasFrigo: false,
                fuochiCount: Math.min(baseKitchen.fuochiCount, 1),
                tempoMaxMin: baseKitchen.tempoMaxMin ? Math.min(baseKitchen.tempoMaxMin, 30) : 30,
                attrezziConfermati: baseKitchen.attrezziConfermati.filter(
                    (e) => e !== 'forno' && e !== 'microonde' && e !== 'friggitrice' && e !== 'congelatore' && e !== 'frigo'
                ),
            },
        };
    }

    return { kitchen: baseKitchen };
}

function getCookingMethodCapability(kitchen: KitchenConfig): number {
    // 0: nessuna cottura, 1: fornellino, 2: un_fuoco, 3: due_fuochi, 4: forno
    if (kitchen.profile === 'senza_cottura') return 0;
    if (kitchen.profile === 'fornellino') return 1;
    if (kitchen.attrezziConfermati.includes('forno')) return 4;
    if (kitchen.profile === 'angoli_squadriglia') {
        return kitchen.fuochiCount >= 2 ? 3 : 2;
    }
    if (kitchen.profile === 'cucina_campo') {
        return kitchen.fuochiCount >= 2 ? 3 : 2;
    }
    // casa_attrezzata senza forno confermato
    return 3;
}

function getRecipeRequiredLevel(cottura: RecipeDefinition['cottura']): number {
    switch (cottura) {
        case 'nessuna':
            return 0;
        case 'fornellino':
            return 1;
        case 'un_fuoco':
            return 2;
        case 'due_fuochi':
            return 3;
        case 'forno':
            return 4;
    }
}

export function evaluateRecipeCompatibility(params: {
    recipe: RecipeDefinition;
    source: MealSource;
    kitchen: KitchenConfig;
    lot: DietaryLot;
    totalSlotPortions: number;
    preferenceExcludedIngredientIds: string[];
    dietFlagsFromPreferences?: Array<'vegetariano' | 'vegano' | 'no_maiale'>;
}): RecipeCompatibilityResult {
    const { recipe, source, kitchen, lot, totalSlotPortions, preferenceExcludedIngredientIds } = params;

    const rejectionReasons: string[] = [];
    const verificationWarnings: string[] = [];
    const batchAlerts: string[] = [];
    let hasUncertainAllergenTraces = false;
    let preferencePenalty = 0;

    // 1. Ricetta incompleta in bozza
    if (recipe.isDraftIncomplete) {
        verificationWarnings.push(
            recipe.missingDataReasons && recipe.missingDataReasons.length > 0
                ? `Ricetta incompleta: ${recipe.missingDataReasons.join(', ')}`
                : 'Ricetta del gruppo incompleta: verifica ingredienti e allergeni.'
        );
    }

    // 2. Trasportabilità per pasti al sacco
    if (source === 'sacco_nostro' && !recipe.trasportabile) {
        rejectionReasons.push('Non adatto al pasto al sacco (difficile da trasportare).');
    }

    // 3. Cottura e attrezzature
    const capLevel = getCookingMethodCapability(kitchen);
    const reqLevel = getRecipeRequiredLevel(recipe.cottura);
    if (reqLevel > capLevel) {
        if (kitchen.profile === 'senza_cottura') {
            rejectionReasons.push('Richiede cottura, ma la cucina selezionata è senza cottura.');
        } else if (kitchen.profile === 'fornellino') {
            rejectionReasons.push('Richiede più fuochi o forno non disponibili su fornellino.');
        } else {
            rejectionReasons.push('Attrezzatura o numero di fuochi insufficienti per questa ricetta.');
        }
    }

    if (kitchen.divietoFuochi && recipe.attrezziRichiesti.includes('fuoco_legna')) {
        rejectionReasons.push('Richiede fuoco a legna ma è attivo il divieto fuochi.');
    }

    // 3b. Elettrodomestici espliciti (forno, microonde, friggitrice, congelatore, piastra/griglia, frullatore)
    const explicitApplianceLabels: Partial<Record<KitchenEquipmentId, string>> = {
        forno: 'il forno',
        microonde: 'il microonde',
        friggitrice: 'la friggitrice',
        congelatore: 'il congelatore / freezer',
        frullatore: 'il frullatore / mixer',
    };
    for (const eq of recipe.attrezziRichiesti) {
        const label = explicitApplianceLabels[eq];
        if (label && !kitchen.attrezziConfermati.includes(eq)) {
            rejectionReasons.push(`Richiede ${label}, non confermato tra gli elettrodomestici.`);
        }
        if (
            eq === 'piastra_griglia' &&
            !kitchen.attrezziConfermati.includes('piastra_griglia') &&
            !kitchen.attrezziConfermati.includes('padella')
        ) {
            rejectionReasons.push('Richiede una piastra/griglia o padella non confermata in cucina.');
        }
    }

    // 4. Refrigerazione (Prova G: nessuna proposta che dipenda da frigo non disponibile/non confermato)
    if (recipe.conservazione === 'frigo' && kitchen.hasFrigo !== true) {
        rejectionReasons.push('Richiede conservazione in frigorifero non disponibile o non confermata.');
    }

    // 5. Acqua potabile
    if (recipe.richiedeAcquaPotabile) {
        if (kitchen.hasAcquaPotabile === false) {
            rejectionReasons.push('Richiede acqua potabile per la preparazione, ma non è disponibile.');
        } else if (kitchen.hasAcquaPotabile === 'da_confermare') {
            verificationWarnings.push('Verifica disponibilità e potabilità dell’acqua prima della preparazione.');
        }
    }

    // 6. Tempo massimo di preparazione + cottura
    const totalTime = recipe.tempoPrepMin + recipe.tempoCotturaMin;
    if (kitchen.tempoMaxMin !== null && totalTime > kitchen.tempoMaxMin) {
        rejectionReasons.push(`Tempo richiesto (${totalTime} min) superiore al limite di ${kitchen.tempoMaxMin} min.`);
    }

    // 7. Controllo lotti alimentari, allergeni (14 categorie UE + lattosio distinto da latte) e scelte alimentari
    const requiredAllergens = new Set<AllergenId>(lot.allergenExclusions);
    const excludedIngIds = new Set<string>(lot.excludedIngredients);

    for (const ri of recipe.ingredienti) {
        const ing = getIngredientById(ri.ingredientId);
        const ingName = ri.nomeLibero || ing?.nome || ri.ingredientId;

        if (excludedIngIds.has(ri.ingredientId)) {
            rejectionReasons.push(`Contiene ingrediente escluso (${ingName}).`);
            continue;
        }
        if (preferenceExcludedIngredientIds.includes(ri.ingredientId)) {
            preferencePenalty += 25;
        }

        if (!ing) {
            for (const reqAllergen of requiredAllergens) {
                const ovStatus = ri.allergenOverride?.[reqAllergen];
                if (ovStatus === 'presente') {
                    rejectionReasons.push(`Contiene ${formatAllergenLabel(reqAllergen)} (${ingName}).`);
                }
            }
            if (requiredAllergens.size > 0) {
                hasUncertainAllergenTraces = true;
                verificationWarnings.push(`Dato allergeni mancante per ingrediente personalizzato "${ingName}".`);
            }
            continue;
        }

        // Controllo scelte dietetiche obbligatorie/scelte (vegetariano, vegano, no_maiale)
        if (lot.dietFlags.includes('vegano') && !ing.dietaCompatibilita?.vegano) {
            rejectionReasons.push(`Non compatibile con scelta vegana (${ingName}).`);
        } else if (lot.dietFlags.includes('vegetariano') && !ing.dietaCompatibilita?.vegetariano) {
            rejectionReasons.push(`Non compatibile con scelta vegetariana (${ingName}).`);
        }
        if (lot.dietFlags.includes('no_maiale') && ing.dietaCompatibilita?.noMaiale === false) {
            rejectionReasons.push(`Contiene derivati suini (${ingName}).`);
        }

        // Controllo allergeni per ciascun componente (inclusi condimenti!)
        const mergedAllergens = { ...(ing.allergeni || {}), ...(ri.allergenOverride || {}) };
        for (const reqAllergen of requiredAllergens) {
            const status = mergedAllergens[reqAllergen];
            // Distingui latte vs lattosio: se l'utente esclude 'latte', qualunque prodotto con latte:'presente' (anche delattosato!) è INCOMPATIBILE
            if (status === 'presente') {
                rejectionReasons.push(`Contiene ${formatAllergenLabel(reqAllergen)} (${ingName}).`);
            } else if (status === 'possibili_tracce') {
                hasUncertainAllergenTraces = true;
                verificationWarnings.push(
                    `Verifica l'etichetta di "${ingName}" per possibili tracce di ${formatAllergenLabel(reqAllergen)}.`
                );
            } else if (status === 'dato_mancante') {
                hasUncertainAllergenTraces = true;
                verificationWarnings.push(
                    `Dato mancante per ${formatAllergenLabel(reqAllergen)} su "${ingName}": verifica in etichetta prima dell'acquisto.`
                );
            }
        }
    }

    if (lot.requiresSeparatePrep && !lot.isBase) {
        verificationWarnings.push('Conferma con lo staff come separare acquisto, attrezzature e preparazione per questo lotto.');
    }

    // 8. Capienza pentola e numero di cotture
    const potCap = kitchen.capienzaPentolaPorzioni ?? recipe.maxPorzioniPerLotto;
    let batchesRequired = 1;
    if (recipe.cottura !== 'nessuna' && potCap && potCap > 0 && totalSlotPortions > potCap) {
        batchesRequired = Math.ceil(totalSlotPortions / potCap);
        batchAlerts.push(
            `La pentola basta per ${potCap} porzioni. Per ${totalSlotPortions} servono ${batchesRequired} cotture.`
        );
    }

    return {
        compatible: rejectionReasons.length === 0,
        hasVerificationWarnings: verificationWarnings.length > 0,
        hasUncertainAllergenTraces,
        rejectionReasons,
        verificationWarnings,
        batchAlerts,
        batchesRequired,
        preferencePenalty,
    };
}

export function formatAllergenLabel(id: AllergenId): string {
    const labels: Record<AllergenId, string> = {
        glutine: 'glutine',
        crostacei: 'crostacei',
        uova: 'uova',
        pesce: 'pesce',
        arachidi: 'arachidi',
        soia: 'soia',
        latte: 'latte e derivati',
        lattosio: 'lattosio',
        frutta_a_guscio: 'frutta a guscio',
        sedano: 'sedano',
        senape: 'senape',
        sesamo: 'sesamo',
        solfiti: 'solfiti',
        lupini: 'lupini',
        molluschi: 'molluschi',
    };
    return labels[id] || id;
}
