import {
    CambusaPlan,
    DietaryLot,
    IngredientCatalogItem,
    MealSlotConfig,
    PackFormat,
    PersistedShoppingRowState,
    PriceOrigin,
    RawState,
    RecipeDefinition,
    RouteStageLoadSummary,
    ShoppingItemCalculated,
    ShoppingItemDestination,
    ShoppingSummary,
    ShoppingWindow,
    SquadrigliaDistributionRow,
    UnitType,
} from './types';
import {
    compareMealPoints,
    computeDietaryLots,
    getBaseReferenceHeadcount,
    getCookingUnits,
    resolveSlotAttendance,
} from './attendance';
import { convertQuantityToBase, getIngredientById } from './ingredients';
import { getRecipeById } from './catalog';

export interface GroupPriceMemoryItem {
    ingredienteId: string;
    negozioLabel: string;
    formatoContenuto: number;
    formatoUnita: string;
    prezzoCentesimi: number;
}

interface RawDemandRecord {
    finestraId: string;
    finestraLabel: string;
    finestraDate: string;
    ingredienteId: string;
    nome: string;
    reparto: IngredientCatalogItem['reparto'];
    unita: UnitType;
    statoMateriaPrima: RawState;
    lotKey: string;
    lotLabel: string;
    requiresSeparatePrep: boolean;
    purchasingUnitId: string;
    purchasingUnitName: string;
    quantitaBase: number;
    destinazione: ShoppingItemDestination;
    warnings: string[];
    requisitiProdotto: string[];
    verificaEtichettaRichiesta: boolean;
}

export function resolveShoppingWindowsSorted(plan: CambusaPlan): ShoppingWindow[] {
    const windows = plan.configurazione.finestreSpesa || [];
    if (windows.length > 0) {
        return [...windows].sort((a, b) => {
            const cmp = compareMealPoints(
                a.beforeDate || a.date,
                a.beforeMeal || 'colazione',
                b.beforeDate || b.date,
                b.beforeMeal || 'colazione'
            );
            if (cmp !== 0) return cmp;
            if (a.isPartenza && !b.isPartenza) return -1;
            if (!a.isPartenza && b.isPartenza) return 1;
            return a.id.localeCompare(b.id);
        });
    }
    return [
        {
            id: 'win_iniziale',
            label: 'Spesa prima della partenza',
            date: plan.dataInizio,
            beforeDate: plan.dataInizio,
            beforeMeal: 'colazione',
            isPartenza: true,
            negozioIds: (plan.configurazione.negozi || []).slice(0, 1).map((n) => n.id),
        },
    ];
}

export function findWindowForMeal(
    slot: MealSlotConfig,
    sortedWindows: ShoppingWindow[]
): ShoppingWindow {
    let chosen = sortedWindows[0];
    for (const w of sortedWindows) {
        const wDate = w.beforeDate || w.date;
        const wMeal = w.beforeMeal || 'colazione';
        if (compareMealPoints(wDate, wMeal, slot.date, slot.meal) <= 0) {
            chosen = w;
        }
    }
    return chosen;
}

function getAllRecipesMap(customRecipes: RecipeDefinition[]): Map<string, RecipeDefinition> {
    const map = new Map<string, RecipeDefinition>();
    for (const r of customRecipes) map.set(r.id, r);
    return map;
}

function resolveRecipe(
    recipeId: string,
    snapshot: RecipeDefinition | undefined,
    customMap: Map<string, RecipeDefinition>
): RecipeDefinition | undefined {
    return snapshot || customMap.get(recipeId) || getRecipeById(recipeId);
}

function buildLotProductRequirements(
    lot: DietaryLot,
    ing: IngredientCatalogItem | undefined,
    customName?: string,
    hasPlanMandatoryAllergens?: boolean
): {
    tags: string[];
    needsLabelCheck: boolean;
} {
    if (!ing) {
        if (!lot.isBase || hasPlanMandatoryAllergens) {
            const lbl = customName || 'ingrediente personalizzato';
            const tags = [`Verifica etichetta allergeni su ${lbl}`];
            if (!lot.isBase && lot.requiresSeparatePrep) {
                tags.push(`Lotto separato: ${lot.label}`);
            }
            return { tags, needsLabelCheck: true };
        }
        return { tags: [], needsLabelCheck: false };
    }
    if (lot.isBase) return { tags: [], needsLabelCheck: false };
    const tags: string[] = [];
    let needsLabelCheck = false;

    for (const a of lot.allergenExclusions) {
        const status = ing.allergeni[a];
        if (status === 'possibili_tracce') {
            tags.push(`Verifica possibili tracce di ${a} su ${ing.nome}`);
            needsLabelCheck = true;
        } else if (status === 'dato_mancante' || !status) {
            tags.push(`Verifica etichetta ${ing.nome} (${a})`);
            needsLabelCheck = true;
        } else if (status === 'verificato_prodotto') {
            tags.push(`Idoneo (${a} assente dichiarato)`);
        }
    }
    if (lot.requiresSeparatePrep) {
        tags.push(`Lotto separato: ${lot.label}`);
    }
    return { tags, needsLabelCheck };
}

function computeItemWeightGrams(
    qtyInBaseUnit: number,
    unit: UnitType,
    ing: IngredientCatalogItem | undefined,
    chosenFormat: PackFormat | null,
    packs: number
): { netGrams: number | null; grossGrams: number | null; missing: boolean } {
    if (qtyInBaseUnit <= 0 && packs <= 0) {
        return { netGrams: 0, grossGrams: 0, missing: false };
    }
    let netGrams: number | null = null;
    if (unit === 'g') netGrams = Math.round(qtyInBaseUnit);
    else if (unit === 'kg') netGrams = Math.round(qtyInBaseUnit * 1000);
    else if (ing?.pesoPerUnitaBaseGrams) {
        netGrams = Math.round(qtyInBaseUnit * ing.pesoPerUnitaBaseGrams);
    }

    let grossGrams: number | null = null;
    if (chosenFormat?.pesoLordoGrams && packs > 0) {
        grossGrams = Math.round(chosenFormat.pesoLordoGrams * packs);
    } else if (netGrams !== null) {
        grossGrams = netGrams;
    }

    return {
        netGrams,
        grossGrams,
        missing: netGrams === null,
    };
}

export function calculateShoppingSummary(
    plan: CambusaPlan,
    customRecipes: RecipeDefinition[] = [],
    groupPriceMemory: GroupPriceMemoryItem[] = []
): ShoppingSummary {
    const config = plan.configurazione;
    const customMap = getAllRecipesMap(customRecipes);
    const sortedWindows = resolveShoppingWindowsSorted(plan);
    const units = getCookingUnits(plan.branca, config);
    const unitNameById = new Map<string, string>(units.map((u) => [u.unitId, u.unitName]));
    unitNameById.set('comune', plan.branca === 'E/G' ? 'Spesa unica Reparto' : 'Gruppo');

    const slotById = new Map<string, MealSlotConfig>(config.pasti.map((s) => [s.id, s]));
    const marginMultiplier = 1 + Math.max(0, config.marginPercent || 0) / 100;
    const hasPlanMandatoryAllergens = (plan.vincoliRiservati?.vincoli || []).some(
        (v) => v.count > 0 && v.severity !== 'preferenza' && (v.allergenIds?.length || 0) > 0
    );

    // 1. Raccolta fabbisogni grezzi da tutte le assegnazioni menu
    const rawDemands: RawDemandRecord[] = [];
    const invalidConversionWarnings = new Map<string, string[]>();

    for (const assign of config.menuAssignments || []) {
        const slot = slotById.get(assign.slotId);
        if (!slot) continue;
        const att = resolveSlotAttendance(plan.branca, config, slot);
        const unitPortions =
            assign.unitId === 'comune' ? att.cookedPorzioni : att.perUnitCooked[assign.unitId] || 0;
        if (unitPortions <= 0) continue;

        const windowForMeal = findWindowForMeal(slot, sortedWindows);
        const lotsRes = computeDietaryLots(
            unitPortions,
            plan.vincoliRiservati,
            assign.unitId === 'comune' ? undefined : assign.unitId
        );

        const purchasingUnitId = config.purchasingMode === 'per_unita' ? assign.unitId : 'comune';
        const purchasingUnitName = unitNameById.get(purchasingUnitId) || purchasingUnitId;

        for (const course of assign.courses) {
            for (const lot of lotsRes.lots) {
                if (lot.count <= 0) continue;
                const override = course.lotOverrides?.[lot.lotKey];
                const recipe = resolveRecipe(
                    override?.recipeId || course.recipeId,
                    override?.recipeSnapshot || course.recipeSnapshot,
                    customMap
                );
                if (!recipe || recipe.resaBasePorzioni <= 0) continue;

                const effectivePortions =
                    course.yieldOverridePorzioni && course.yieldOverridePorzioni > 0 && lotsRes.lots.length === 1
                        ? course.yieldOverridePorzioni
                        : lot.count;

                const ratio = (effectivePortions / recipe.resaBasePorzioni) * marginMultiplier;

                for (const ri of recipe.ingredienti) {
                    const ing = getIngredientById(ri.ingredientId);
                    const ingName = ri.nomeLibero || ing?.nome || ri.ingredientId;
                    const resolvedDept = ri.repartoLibero || ing?.reparto || 'Dispensa';
                    const segregatedLotKey = !lot.isBase && lot.requiresSeparatePrep ? lot.lotKey : 'comune';
                    const segregatedLotLabel = !lot.isBase && lot.requiresSeparatePrep ? lot.label : 'Uso comune';
                    const reqMeta = buildLotProductRequirements(
                        lot,
                        ing,
                        ingName,
                        hasPlanMandatoryAllergens
                    );

                    // Caso speciale: ingrediente espresso come "q.b." (sale, spezie, aromi, odori)
                    if (ri.unita === 'qb') {
                        const qbTargetUnit: UnitType = ing ? ing.unitaBase : 'qb';
                        const qbAmount = ing ? 0.1 : 1;
                        rawDemands.push({
                            finestraId: windowForMeal.id,
                            finestraLabel: windowForMeal.label,
                            finestraDate: windowForMeal.date,
                            ingredienteId: ri.ingredientId,
                            nome: ingName,
                            reparto: resolvedDept,
                            unita: qbTargetUnit,
                            statoMateriaPrima: ri.statoMateriaPrima,
                            lotKey: segregatedLotKey,
                            lotLabel: segregatedLotLabel,
                            requiresSeparatePrep: segregatedLotKey !== 'comune',
                            purchasingUnitId,
                            purchasingUnitName,
                            quantitaBase: qbAmount,
                            destinazione: {
                                slotId: slot.id,
                                date: slot.date,
                                meal: slot.meal,
                                recipeName: recipe.nome,
                                unitId: assign.unitId,
                                unitName: unitNameById.get(assign.unitId) || assign.unitId,
                                lotKey: lot.lotKey,
                                lotLabel: lot.label,
                                quantitaDose: 1,
                                unita: 'qb',
                            },
                            warnings: [],
                            requisitiProdotto: reqMeta.tags,
                            verificaEtichettaRichiesta: reqMeta.needsLabelCheck,
                        });
                        continue;
                    }

                    if (ri.quantitaPerResa === null || !Number.isFinite(ri.quantitaPerResa) || !ri.unita) {
                        const warnKey = `${windowForMeal.id}::${ri.ingredientId}`;
                        const existingW = invalidConversionWarnings.get(warnKey) || [];
                        existingW.push(`Dato quantità mancante per ${ingName} in "${recipe.nome}"`);
                        invalidConversionWarnings.set(warnKey, existingW);
                        continue;
                    }

                    const rawAmount = ri.quantitaPerResa * ratio;
                    const targetBase: 'g' | 'ml' | 'pz' =
                        ing?.unitaBase ||
                        (ri.unita === 'kg' ? 'g' : ri.unita === 'l' ? 'ml' : (ri.unita as 'g' | 'ml' | 'pz'));
                    const conv = convertQuantityToBase(rawAmount, ri.unita, targetBase);
                    if (!conv.ok) {
                        const warnKey = `${windowForMeal.id}::${ri.ingredientId}`;
                        const existingW = invalidConversionWarnings.get(warnKey) || [];
                        existingW.push(`${ingName}: ${conv.reason}`);
                        invalidConversionWarnings.set(warnKey, existingW);
                        continue;
                    }

                    rawDemands.push({
                        finestraId: windowForMeal.id,
                        finestraLabel: windowForMeal.label,
                        finestraDate: windowForMeal.date,
                        ingredienteId: ri.ingredientId,
                        nome: ingName,
                        reparto: resolvedDept,
                        unita: targetBase,
                        statoMateriaPrima: ri.statoMateriaPrima,
                        lotKey: segregatedLotKey,
                        lotLabel: segregatedLotLabel,
                        requiresSeparatePrep: segregatedLotKey !== 'comune',
                        purchasingUnitId,
                        purchasingUnitName,
                        quantitaBase: conv.value,
                        destinazione: {
                            slotId: slot.id,
                            date: slot.date,
                            meal: slot.meal,
                            recipeName: recipe.nome,
                            unitId: assign.unitId,
                            unitName: unitNameById.get(assign.unitId) || assign.unitId,
                            lotKey: lot.lotKey,
                            lotLabel: lot.label,
                            quantitaDose: Math.round(conv.value * 100) / 100,
                            unita: targetBase,
                        },
                        warnings: [],
                        requisitiProdotto: reqMeta.tags,
                        verificaEtichettaRichiesta: reqMeta.needsLabelCheck,
                    });
                }
            }
        }
    }

    // 2. Aggregazione per chiave canonica: (finestra, ingrediente, statoMateriaPrima, lotto segregato, unità acquirente)
    const grouped = new Map<
        string,
        {
            chiaveRiga: string;
            finestraId: string;
            finestraLabel: string;
            finestraDate: string;
            ingredienteId: string;
            nome: string;
            reparto: IngredientCatalogItem['reparto'];
            unita: UnitType;
            statoMateriaPrima: RawState;
            lotKey: string;
            lotLabel: string;
            purchasingUnitId: string;
            purchasingUnitName: string;
            lordo: number;
            destinazioni: ShoppingItemDestination[];
            requisiti: Set<string>;
            verificaEtichettaRichiesta: boolean;
            warnings: Set<string>;
        }
    >();

    for (const d of rawDemands) {
        const chiaveRiga = `${d.finestraId}::${d.ingredienteId}::${d.statoMateriaPrima}::${d.lotKey}::${d.purchasingUnitId}`;
        let entry = grouped.get(chiaveRiga);
        if (!entry) {
            entry = {
                chiaveRiga,
                finestraId: d.finestraId,
                finestraLabel: d.finestraLabel,
                finestraDate: d.finestraDate,
                ingredienteId: d.ingredienteId,
                nome: d.nome,
                reparto: d.reparto,
                unita: d.unita,
                statoMateriaPrima: d.statoMateriaPrima,
                lotKey: d.lotKey,
                lotLabel: d.lotLabel,
                purchasingUnitId: d.purchasingUnitId,
                purchasingUnitName: d.purchasingUnitName,
                lordo: 0,
                destinazioni: [],
                requisiti: new Set<string>(),
                verificaEtichettaRichiesta: false,
                warnings: new Set<string>(),
            };
            grouped.set(chiaveRiga, entry);
        }
        entry.lordo += d.quantitaBase;
        entry.destinazioni.push(d.destinazione);
        for (const tag of d.requisitiProdotto) entry.requisiti.add(tag);
        if (d.verificaEtichettaRichiesta) entry.verificaEtichettaRichiesta = true;
        const convWarns = invalidConversionWarnings.get(`${d.finestraId}::${d.ingredienteId}`);
        if (convWarns) convWarns.forEach((w) => entry!.warnings.add(w));
    }

    // 3. Ordina gruppi cronologicamente per allocare dispensa e residui di confezioni una sola volta!
    const windowOrder = new Map<string, number>(sortedWindows.map((w, idx) => [w.id, idx]));
    const sortedEntries = Array.from(grouped.values()).sort((a, b) => {
        const wa = windowOrder.get(a.finestraId) ?? 999;
        const wb = windowOrder.get(b.finestraId) ?? 999;
        if (wa !== wb) return wa - wb;
        return a.nome.localeCompare(b.nome, 'it');
    });

    // Pool mutabili locali al singolo calcolo (mai modificano config.dispensa!)
    const pantryPool = (config.dispensa || []).map((p) => {
        const ing = getIngredientById(p.ingredientId);
        const baseU: 'g' | 'ml' | 'pz' =
            ing?.unitaBase ||
            (p.unita === 'kg' ? 'g' : p.unita === 'l' ? 'ml' : p.unita === 'qb' ? 'pz' : p.unita);
        const conv = convertQuantityToBase(p.quantita, p.unita, baseU);
        return {
            ...p,
            remainingBase: conv.ok ? conv.value : 0,
            baseUnit: baseU,
        };
    });

    // Avanzi da confezioni aperte nelle finestre precedenti: key = `${ingredienteId}::${stato}::${lotKey}::${purchasingUnitId}`
    const openLeftoverPool = new Map<string, number>();

    const items: ShoppingItemCalculated[] = [];

    for (const entry of sortedEntries) {
        const ing = getIngredientById(entry.ingredienteId);
        const lordoRounded = entry.unita === 'qb' ? 1 : Math.round(entry.lordo * 1000) / 1000;

        // A) Alloca dispensa disponibile compatibile (scadenza, stato, unità, lotto, finestra)
        let dispensaAllocata = 0;
        let remainingNeed = lordoRounded;

        for (const p of pantryPool) {
            if (remainingNeed <= 0) break;
            if (p.remainingBase <= 0) continue;
            if (p.ingredientId !== entry.ingredienteId) continue;
            if (p.statoMateriaPrima !== entry.statoMateriaPrima) continue;
            if (p.baseUnit !== entry.unita) continue;
            if (p.scadenzaDate && p.scadenzaDate < entry.finestraDate) continue;
            if (p.unitId && entry.purchasingUnitId !== 'comune' && p.unitId !== entry.purchasingUnitId) continue;
            if (!p.trasferibile && (windowOrder.get(entry.finestraId) ?? 0) > 0) continue;

            const take = Math.min(remainingNeed, p.remainingBase);
            p.remainingBase -= take;
            dispensaAllocata += take;
            remainingNeed -= take;
        }

        // B) Alloca eventuale residuo aperto da finestra precedente (solo se conservabile/trasferibile)
        let avanzoPreAllocato = 0;
        const leftoverKey = `${entry.ingredienteId}::${entry.statoMateriaPrima}::${entry.lotKey}::${entry.purchasingUnitId}`;
        const prevLeftover = openLeftoverPool.get(leftoverKey) || 0;
        const canCarryOver = ing ? ing.conservazione !== 'frigo' || config.cucina.hasFrigo === true : true;
        if (remainingNeed > 0 && prevLeftover > 0 && canCarryOver) {
            const takeL = Math.min(remainingNeed, prevLeftover);
            openLeftoverPool.set(leftoverKey, prevLeftover - takeL);
            avanzoPreAllocato += takeL;
            remainingNeed -= takeL;
        }

        const netto = Math.max(0, Math.round(remainingNeed * 1000) / 1000);
        const persisted: PersistedShoppingRowState | undefined = config.shoppingRowStates?.[entry.chiaveRiga];
        const customPrice = config.customPriceOverrides?.[entry.chiaveRiga];

        const formati = ing?.formati || [];
        const fmtIdx = persisted?.formatoIndex ?? customPrice?.formatoIndex ?? 0;
        const formatoScelto = formati[fmtIdx] || formati[0] || null;
        const formatoMissing = !formatoScelto;

        let confezioniRichieste = 0;
        let residuoConfezione = 0;

        if (netto > 0 && formatoScelto && formatoScelto.contenutoUtile > 0) {
            confezioniRichieste = Math.ceil(netto / formatoScelto.contenutoUtile);
            residuoConfezione = Math.round((confezioniRichieste * formatoScelto.contenutoUtile - netto) * 1000) / 1000;
            if (residuoConfezione > 0) {
                openLeftoverPool.set(leftoverKey, (openLeftoverPool.get(leftoverKey) || 0) + residuoConfezione);
            }
        } else if (netto > 0 && formatoMissing) {
            // Ingrediente libero senza confezione a catalogo: 1 lotto di acquisto spuntabile e prezzabile
            confezioniRichieste = 1;
        }

        // Prezzo & Origine
        let prezzoUnitarioCentesimi: number | null = null;
        let prezzoOrigine: PriceOrigin = 'mancante';

        if (persisted && persisted.prezzoUnitarioCentesimi !== null && persisted.prezzoOrigine !== 'mancante') {
            prezzoUnitarioCentesimi = persisted.prezzoUnitarioCentesimi;
            prezzoOrigine = persisted.prezzoOrigine;
        } else if (customPrice) {
            prezzoUnitarioCentesimi = customPrice.prezzoCentesimi;
            prezzoOrigine = customPrice.origine;
        } else if (formatoScelto) {
            const mem = groupPriceMemory.find(
                (m) =>
                    m.ingredienteId === entry.ingredienteId &&
                    m.formatoContenuto === formatoScelto.contenutoUtile &&
                    m.formatoUnita === formatoScelto.unitaContenuto
            );
            if (mem) {
                prezzoUnitarioCentesimi = mem.prezzoCentesimi;
                prezzoOrigine = 'storico_gruppo';
            } else if (formatoScelto.prezzoIndicativoCentesimi !== undefined) {
                prezzoUnitarioCentesimi = formatoScelto.prezzoIndicativoCentesimi;
                prezzoOrigine = 'stima_indicativa';
            }
        }

        // Riconciliazione quantità già prese (Prova E & Sezione 7 punto 7)
        const quantitaPresaConfezioni = persisted?.quantitaPresaConfezioni ?? (persisted?.preso ? confezioniRichieste : 0);
        const quantitaPresaUnita = persisted?.quantitaPresaUnita ?? 0;
        let preso = Boolean(persisted?.preso);
        let statoRiga: ShoppingItemCalculated['statoRiga'] = 'da_comprare';

        if (quantitaPresaConfezioni > 0 || preso) {
            if (confezioniRichieste === 0 && quantitaPresaConfezioni > 0) {
                statoRiga = 'gia_acquistato_avanza';
                preso = true;
            } else if (quantitaPresaConfezioni > confezioniRichieste) {
                statoRiga = 'gia_acquistato_avanza';
                preso = true;
            } else if (quantitaPresaConfezioni < confezioniRichieste) {
                // Aumentato il fabbisogno di una voce già spuntata: conserva le prese, riapri SOLO la differenza!
                statoRiga = 'serve_ancora';
                preso = false;
            } else if (preso) {
                statoRiga = 'preso';
            } else {
                statoRiga = 'parziale';
            }
        }

        const costoStimatoRigaCentesimi =
            prezzoUnitarioCentesimi !== null && confezioniRichieste > 0
                ? confezioniRichieste * prezzoUnitarioCentesimi
                : null;

        const costoGiaAcquistatoCentesimi =
            prezzoUnitarioCentesimi !== null ? quantitaPresaConfezioni * prezzoUnitarioCentesimi : 0;

        const remainingPacks = Math.max(0, confezioniRichieste - quantitaPresaConfezioni);
        const costoAncoraDaComprareCentesimi =
            remainingPacks === 0
                ? 0
                : prezzoUnitarioCentesimi !== null && confezioniRichieste > 0
                  ? remainingPacks * prezzoUnitarioCentesimi
                  : null;

        const windowObj = sortedWindows.find((w) => w.id === entry.finestraId);
        const defaultStoreId = persisted?.negozioId ?? windowObj?.negozioIds?.[0] ?? null;

        const weightInfo = computeItemWeightGrams(
            netto,
            entry.unita,
            ing,
            formatoScelto,
            confezioniRichieste
        );

        items.push({
            chiaveRiga: entry.chiaveRiga,
            persistedId: persisted?.id,
            finestraId: entry.finestraId,
            finestraLabel: entry.finestraLabel,
            negozioId: defaultStoreId,
            reparto: entry.reparto,
            ingredienteId: entry.ingredienteId,
            nome: entry.nome,
            isManuale: false,
            isNonFood: Boolean(ing?.isNonFood),
            lotKey: entry.lotKey,
            lotLabel: entry.lotLabel,
            purchasingUnitId: entry.purchasingUnitId,
            purchasingUnitName: entry.purchasingUnitName,
            unita: entry.unita,
            statoMateriaPrima: entry.statoMateriaPrima,
            fabbisognoLordo: Math.round(lordoRounded * 100) / 100,
            dispensaAllocata: Math.round(dispensaAllocata * 100) / 100,
            avanzoPreAllocato: Math.round(avanzoPreAllocato * 100) / 100,
            fabbisognoNetto: Math.round(netto * 100) / 100,
            formatoScelto,
            formatiDisponibili: formati,
            formatoMissing,
            confezioniRichieste,
            residuoConfezione: Math.round(residuoConfezione * 100) / 100,
            quantitaPresaConfezioni,
            quantitaPresaUnita,
            preso,
            statoRiga,
            prezzoUnitarioCentesimi,
            prezzoOrigine,
            costoStimatoRigaCentesimi,
            costoGiaAcquistatoCentesimi,
            costoAncoraDaComprareCentesimi,
            requisitiProdotto: Array.from(entry.requisiti),
            verificaEtichettaRichiesta: entry.verificaEtichettaRichiesta,
            verificaEtichettaFatta: Boolean(persisted?.verificaEtichettaFatta),
            destinazioni: entry.destinazioni,
            rigaRevisione: persisted?.rigaRevisione ?? 1,
            pesoNettoGrams: weightInfo.netGrams,
            pesoLordoGrams: weightInfo.grossGrams,
            pesoMancante: weightInfo.missing,
            warnings: Array.from(entry.warnings),
        });
    }

    // 4. Aggiunte manuali (es. sacchi rifiuti, detersivo, sapone, carta) — restano sempre presenti e separate dagli alimenti!
    for (const m of config.extraManuali || []) {
        const chiaveRiga = `manual::${m.id}`;
        const persisted = config.shoppingRowStates?.[chiaveRiga];
        const winObj = sortedWindows.find((w) => w.id === m.finestraId) || sortedWindows[0];
        const qtyConfezioni = Math.max(1, Math.ceil(m.quantita));
        const takenPacks = persisted?.quantitaPresaConfezioni ?? (persisted?.preso ? qtyConfezioni : 0);
        const preso = Boolean(persisted?.preso || takenPacks >= qtyConfezioni);
        const unitPrice = persisted?.prezzoUnitarioCentesimi ?? m.prezzoUnitarioCentesimi ?? null;
        const priceOrig: PriceOrigin =
            persisted && persisted.prezzoUnitarioCentesimi !== null
                ? persisted.prezzoOrigine
                : m.prezzoOrigine || (unitPrice !== null ? 'inserito' : 'mancante');

        const costPurchased = unitPrice !== null ? takenPacks * unitPrice : 0;
        const remPacks = Math.max(0, qtyConfezioni - takenPacks);
        const costRemaining = remPacks === 0 ? 0 : unitPrice !== null ? remPacks * unitPrice : null;

        items.push({
            chiaveRiga,
            persistedId: persisted?.id,
            finestraId: winObj.id,
            finestraLabel: winObj.label,
            negozioId: persisted?.negozioId ?? m.negozioId ?? winObj.negozioIds[0] ?? null,
            reparto: m.reparto,
            ingredienteId: null,
            nome: m.nome,
            isManuale: true,
            isNonFood: m.isNonFood,
            lotKey: 'comune',
            lotLabel: 'Uso comune',
            purchasingUnitId: 'comune',
            purchasingUnitName: 'Gruppo',
            unita: m.unita,
            statoMateriaPrima: 'netto',
            fabbisognoLordo: m.quantita,
            dispensaAllocata: 0,
            avanzoPreAllocato: 0,
            fabbisognoNetto: m.quantita,
            formatoScelto: {
                label: `${qtyConfezioni} ${m.unita}`,
                contenutoUtile: 1,
                unitaContenuto: m.unita === 'kg' ? 'g' : m.unita === 'l' ? 'ml' : m.unita === 'qb' ? 'pz' : m.unita,
            },
            formatiDisponibili: [],
            formatoMissing: false,
            confezioniRichieste: qtyConfezioni,
            residuoConfezione: 0,
            quantitaPresaConfezioni: takenPacks,
            quantitaPresaUnita: persisted?.quantitaPresaUnita ?? 0,
            preso,
            statoRiga: preso ? 'preso' : takenPacks > 0 ? 'parziale' : 'aggiunto',
            prezzoUnitarioCentesimi: unitPrice,
            prezzoOrigine: priceOrig,
            costoStimatoRigaCentesimi: unitPrice !== null ? qtyConfezioni * unitPrice : null,
            costoGiaAcquistatoCentesimi: costPurchased,
            costoAncoraDaComprareCentesimi: costRemaining,
            requisitiProdotto: [],
            verificaEtichettaRichiesta: false,
            verificaEtichettaFatta: false,
            destinazioni: [],
            rigaRevisione: persisted?.rigaRevisione ?? 1,
            pesoNettoGrams: m.unita === 'g' ? m.quantita : m.unita === 'kg' ? m.quantita * 1000 : null,
            pesoLordoGrams: m.unita === 'g' ? m.quantita : m.unita === 'kg' ? m.quantita * 1000 : null,
            pesoMancante: m.unita !== 'g' && m.unita !== 'kg',
            warnings: [],
        });
    }

    // 5. Calcolo totali finanziari in centesimi esatti (senza doppio conteggio!)
    let giaAcquistatoCentesimi = 0;
    let ancoraDaComprareCentesimi = 0;
    let prezziMancantiCount = 0;

    for (const item of items) {
        giaAcquistatoCentesimi += item.costoGiaAcquistatoCentesimi;
        if (item.costoAncoraDaComprareCentesimi === null) {
            if (item.confezioniRichieste > 0 || item.fabbisognoNetto > 0) {
                prezziMancantiCount++;
            }
        } else {
            ancoraDaComprareCentesimi += item.costoAncoraDaComprareCentesimi;
        }
    }

    const totalePrevistoCentesimi = giaAcquistatoCentesimi + ancoraDaComprareCentesimi;
    const personeRiferimentoBudget =
        config.budgetPersoneRiferimento ?? getBaseReferenceHeadcount(plan.branca, config);

    let budgetTotaleCentesimi: number | null = null;
    if (config.budgetCentesimi !== null && config.budgetCentesimi >= 0) {
        budgetTotaleCentesimi =
            config.budgetModalita === 'per_persona'
                ? config.budgetCentesimi * Math.max(0, personeRiferimentoBudget)
                : config.budgetCentesimi;
    }

    const budgetDisponibileCentesimi =
        budgetTotaleCentesimi !== null ? budgetTotaleCentesimi - totalePrevistoCentesimi : null;
    const budgetNonDichiarabile = prezziMancantiCount > 0;
    const budgetSforato =
        budgetTotaleCentesimi !== null && totalePrevistoCentesimi > budgetTotaleCentesimi;

    return {
        items,
        giaAcquistatoCentesimi,
        ancoraDaComprareCentesimi,
        totalePrevistoCentesimi,
        prezziMancantiCount,
        budgetTotaleCentesimi,
        budgetDisponibileCentesimi,
        budgetSforato,
        budgetNonDichiarabile,
        personeRiferimentoBudget,
    };
}

/**
 * Ripartizione E/G per squadriglia e staff a partire dalle destinazioni reali (Prova C).
 */
export function calculateSquadrigliaDistribution(
    plan: CambusaPlan,
    summary: ShoppingSummary
): SquadrigliaDistributionRow[] {
    const units = getCookingUnits(plan.branca, plan.configurazione);
    const byIngredient = new Map<string, SquadrigliaDistributionRow>();

    for (const item of summary.items) {
        if (item.isNonFood || item.isManuale) continue;
        const mapKey = `${item.ingredienteId || item.nome}::${item.unita}::${item.lotKey}`;
        let row = byIngredient.get(mapKey);
        if (!row) {
            row = {
                ingredienteId: item.ingredienteId,
                nome: item.nome,
                unita: item.unita,
                totaleNecessario: 0,
                confezioniTotali: 0,
                residuoTotale: 0,
                perUnita: units.map((u) => ({
                    unitId: u.unitId,
                    unitName: u.unitName,
                    quantita: 0,
                    confezioni: 0,
                    lotSegregato: item.lotKey !== 'comune',
                    requisiti: [...item.requisitiProdotto],
                })),
            };
            byIngredient.set(mapKey, row);
        }

        row.totaleNecessario = Math.round((row.totaleNecessario + item.fabbisognoLordo) * 100) / 100;
        row.confezioniTotali += item.confezioniRichieste;
        row.residuoTotale = Math.round((row.residuoTotale + item.residuoConfezione) * 100) / 100;

        for (const dest of item.destinazioni) {
            const target = row.perUnita.find((u) => u.unitId === dest.unitId);
            if (target) {
                target.quantita = Math.round((target.quantita + dest.quantitaDose) * 100) / 100;
            }
        }

        if (plan.configurazione.purchasingMode === 'per_unita') {
            const target = row.perUnita.find((u) => u.unitId === item.purchasingUnitId);
            if (target) {
                target.confezioni += item.confezioniRichieste;
            }
        }
    }

    for (const row of byIngredient.values()) {
        const sumUnits = Math.round(row.perUnita.reduce((s, u) => s + u.quantita, 0) * 100) / 100;
        if (Math.abs(sumUnits - row.totaleNecessario) > 0.5) {
            row.indivisibileAvviso = `Verifica riparto: somma unità (${sumUnits} ${row.unita}) diversa dal totale (${row.totaleNecessario} ${row.unita}).`;
        }
        if (row.unita === 'pz' && row.perUnita.some((u) => u.quantita % 1 !== 0)) {
            row.indivisibileAvviso = 'Articolo in pezzi non frazionabili: conferma a quale squadriglia consegnare il pezzo intero.';
        }
    }

    return Array.from(byIngredient.values()).sort((a, b) => a.nome.localeCompare(b.nome, 'it'));
}

/**
 * Calcolo carico alimentare per tratta R/S tra rifornimenti (Prova D).
 */
export function calculateRouteStageLoads(
    plan: CambusaPlan,
    summary: ShoppingSummary
): RouteStageLoadSummary[] {
    const stages = plan.configurazione.tappe || [];
    const portatori = Math.max(
        1,
        plan.configurazione.presenze.rs.portatoriSelezionati || getBaseReferenceHeadcount(plan.branca, plan.configurazione)
    );
    const windows = resolveShoppingWindowsSorted(plan);

    const computeItemUnitWeightGrams = (it: ShoppingItemCalculated): number | null => {
        if (it.pesoMancante) return null;
        if (it.unita === 'g') return 1;
        if (it.unita === 'kg') return 1000;
        const ing = it.ingredienteId ? getIngredientById(it.ingredienteId) : undefined;
        return ing?.pesoPerUnitaBaseGrams ?? null;
    };

    if (stages.length === 0) {
        let totalGross = 0;
        let totalNet = 0;
        let missing = 0;
        for (const it of summary.items) {
            if (it.isNonFood) continue;
            if (it.pesoMancante || it.pesoLordoGrams === null) {
                missing++;
            } else {
                totalGross += it.pesoLordoGrams;
                totalNet += it.pesoNettoGrams || 0;
            }
        }
        return [
            {
                stageId: 'tappa_unica',
                titolo: 'Intero percorso',
                dateStart: plan.dataInizio,
                dateEnd: plan.dataFine,
                finestraId: windows[0]?.id || null,
                pesoAlimentiPartenzaGrams: totalGross,
                pesoResiduoPrimaRifornimentoGrams: 0,
                pesoNuovoCaricoGrams: 0,
                pesoTotaleTrasportatoGrams: totalGross,
                portatoriCount: portatori,
                pesoMedioPerPortatoreGrams: Math.round(totalGross / portatori),
                pesoImballoStimatoGrams: Math.max(0, totalGross - totalNet),
                pesoParziale: missing > 0,
                datiPesoMancantiCount: missing,
                notaEsclusioni: 'Acqua da bere e attrezzatura tecnica escluse dal carico alimentare.',
            },
        ];
    }

    const sortedStages = [...stages].sort((a, b) => a.ordine - b.ordine);
    const results: RouteStageLoadSummary[] = [];

    // Mappa finestra -> prima tappa che quella finestra rifornisce
    // (se la tappa 2 sposta il proprio acquisto a win_1 di partenza, i nuovi acquisti appartengono alla tappa 1!)
    const stageForWindow = new Map<string, string>();
    for (const st of sortedStages) {
        if (st.rifornimentoWindowId && !stageForWindow.has(st.rifornimentoWindowId)) {
            stageForWindow.set(st.rifornimentoWindowId, st.id);
        }
    }
    for (const w of windows) {
        if (!stageForWindow.has(w.id)) {
            const wDate = w.beforeDate || w.date;
            const matchStage =
                sortedStages.find((st) => wDate >= st.dateStart && wDate <= st.dateEnd) || sortedStages[0];
            if (matchStage) stageForWindow.set(w.id, matchStage.id);
        }
    }

    // Calcola il consumo lordo/netto dei pasti che ricadono in ciascuna tappa
    const consumedInStageById = new Map<string, number>();
    const missingConsumedByStage = new Map<string, number>();

    for (const it of summary.items) {
        if (it.isNonFood) continue;
        const unitGrams = computeItemUnitWeightGrams(it);
        const totalFoodInPacks = it.fabbisognoNetto + it.residuoConfezione;
        const packOverheadRatio =
            it.pesoLordoGrams !== null && totalFoodInPacks > 0
                ? it.pesoLordoGrams / totalFoodInPacks
                : 1;
        for (const dest of it.destinazioni) {
            const destStage =
                sortedStages.find((st) => dest.date >= st.dateStart && dest.date <= st.dateEnd) || sortedStages[0];
            if (!destStage) continue;
            if (unitGrams === null) {
                missingConsumedByStage.set(destStage.id, (missingConsumedByStage.get(destStage.id) || 0) + 1);
            } else {
                const grams = Math.round(dest.quantitaDose * unitGrams * packOverheadRatio);
                consumedInStageById.set(destStage.id, (consumedInStageById.get(destStage.id) || 0) + grams);
            }
        }
    }

    let prevCarriedGrams = 0;
    let prevConsumedGrams = 0;

    for (let i = 0; i < sortedStages.length; i++) {
        const st = sortedStages[i];
        const winIdsForStage = new Set<string>();
        for (const [wid, sid] of stageForWindow.entries()) {
            if (sid === st.id) winIdsForStage.add(wid);
        }

        const boughtInStageItems = summary.items.filter(
            (it) => !it.isNonFood && winIdsForStage.has(it.finestraId)
        );

        let boughtGross = 0;
        let boughtNet = 0;
        let missingBought = 0;

        for (const it of boughtInStageItems) {
            if (it.pesoMancante || it.pesoLordoGrams === null) {
                missingBought++;
            } else {
                boughtGross += it.pesoLordoGrams;
                boughtNet += it.pesoNettoGrams || 0;
            }
        }

        const isFirst = i === 0;
        const remainingBeforeResupply = isFirst ? 0 : Math.max(0, prevCarriedGrams - prevConsumedGrams);
        const totalCarried = isFirst ? boughtGross : remainingBeforeResupply + boughtGross;
        const missingTotal = missingBought + (missingConsumedByStage.get(st.id) || 0);

        results.push({
            stageId: st.id,
            titolo: st.titolo,
            dateStart: st.dateStart,
            dateEnd: st.dateEnd,
            finestraId: st.rifornimentoWindowId || Array.from(winIdsForStage)[0] || null,
            pesoAlimentiPartenzaGrams: isFirst ? boughtGross : 0,
            pesoResiduoPrimaRifornimentoGrams: remainingBeforeResupply,
            pesoNuovoCaricoGrams: isFirst ? 0 : boughtGross,
            pesoTotaleTrasportatoGrams: totalCarried,
            portatoriCount: portatori,
            pesoMedioPerPortatoreGrams: Math.round(totalCarried / portatori),
            pesoImballoStimatoGrams: Math.max(0, boughtGross - boughtNet),
            pesoParziale: missingTotal > 0,
            datiPesoMancantiCount: missingTotal,
            notaEsclusioni: 'Acqua da bere, borracce e attrezzatura tecnica esclusi e conteggiati separatamente.',
        });

        prevCarriedGrams = totalCarried;
        prevConsumedGrams = consumedInStageById.get(st.id) || 0;
    }

    return results;
}

export interface ShoppingDiffItem {
    chiaveRiga: string;
    nome: string;
    deltaConfezioni: number;
    deltaPrezzoCentesimi: number | null;
    deltaPesoGrams: number | null;
    tipo: 'aggiunto' | 'rimosso' | 'variato';
}

export interface ShoppingDiffSummary {
    changedLines: ShoppingDiffItem[];
    deltaTotaleCentesimi: number;
    deltaConfezioniTotali: number;
    hasMissingPrices: boolean;
}

export function calculateShoppingDiff(before: ShoppingSummary, after: ShoppingSummary): ShoppingDiffSummary {
    const beforeMap = new Map<string, ShoppingItemCalculated>(before.items.map((i) => [i.chiaveRiga, i]));
    const afterMap = new Map<string, ShoppingItemCalculated>(after.items.map((i) => [i.chiaveRiga, i]));
    const allKeys = new Set<string>([...beforeMap.keys(), ...afterMap.keys()]);
    const changedLines: ShoppingDiffItem[] = [];
    let deltaConfezioniTotali = 0;

    for (const k of allKeys) {
        const b = beforeMap.get(k);
        const a = afterMap.get(k);
        const bPacks = b?.confezioniRichieste || 0;
        const aPacks = a?.confezioniRichieste || 0;
        const bQty = b?.fabbisognoNetto || 0;
        const aQty = a?.fabbisognoNetto || 0;

        if (bPacks === aPacks && Math.abs(bQty - aQty) < 0.01) continue;

        const dPacks = aPacks - bPacks;
        deltaConfezioniTotali += dPacks;

        const dPrice =
            a?.costoStimatoRigaCentesimi !== null &&
            a?.costoStimatoRigaCentesimi !== undefined &&
            b?.costoStimatoRigaCentesimi !== null &&
            b?.costoStimatoRigaCentesimi !== undefined
                ? a.costoStimatoRigaCentesimi - b.costoStimatoRigaCentesimi
                : a && !b
                  ? a.costoStimatoRigaCentesimi
                  : b && !a && b.costoStimatoRigaCentesimi !== null
                    ? -b.costoStimatoRigaCentesimi
                    : null;

        const dWeight =
            a?.pesoLordoGrams !== null &&
            a?.pesoLordoGrams !== undefined &&
            b?.pesoLordoGrams !== null &&
            b?.pesoLordoGrams !== undefined
                ? a.pesoLordoGrams - b.pesoLordoGrams
                : null;

        changedLines.push({
            chiaveRiga: k,
            nome: a?.nome || b?.nome || k,
            deltaConfezioni: dPacks,
            deltaPrezzoCentesimi: dPrice,
            deltaPesoGrams: dWeight,
            tipo: !b ? 'aggiunto' : !a ? 'rimosso' : 'variato',
        });
    }

    return {
        changedLines,
        deltaTotaleCentesimi: after.totalePrevistoCentesimi - before.totalePrevistoCentesimi,
        deltaConfezioniTotali,
        hasMissingPrices: after.prezziMancantiCount > 0 || before.prezziMancantiCount > 0,
    };
}
