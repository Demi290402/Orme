import {
    AttivitaTipo,
    BrancaType,
    CambusaPlan,
    CambusaPlanConfig,
    CookingMode,
    MealSlotConfig,
    MealType,
    PlanIssue,
    PurchasingMode,
    RouteStageConfig,
    ShoppingWindow,
} from './types';
import { enumerateLocalDatesInclusive, todayLocalYmd } from './dates';
import type { EventoCalendario } from '@/lib/calendario';
import type { Location } from '@/types';
import { computeAttendanceOverview, computeDietaryLots, getCookingUnits, resolveSlotAttendance } from './attendance';
import { calculateShoppingSummary } from './shopping';

export function buildDefaultMealsForRange(
    startDate: string,
    endDate: string,
    attivitaTipo: AttivitaTipo,
    oraInizio?: string,
    oraFine?: string
): MealSlotConfig[] {
    const dates = enumerateLocalDatesInclusive(startDate, endDate);
    if (dates.length === 0) return [];

    const mealsToCheck: MealType[] = ['colazione', 'spuntino', 'pranzo', 'merenda', 'cena'];
    const slots: MealSlotConfig[] = [];

    const startHour = oraInizio ? Number(oraInizio.slice(0, 2)) : 9;
    const endHour = oraFine ? Number(oraFine.slice(0, 2)) : 16;

    dates.forEach((date, idx) => {
        const isFirst = idx === 0;
        const isLast = idx === dates.length - 1;
        const isSingleDay = dates.length === 1;

        for (const meal of mealsToCheck) {
            let source: MealSlotConfig['source'] = 'nessun_pasto';

            if (isSingleDay) {
                if (meal === 'pranzo' && startHour <= 13 && endHour >= 12) source = 'sacco_nostro';
                if (meal === 'merenda' && endHour >= 15) source = 'cucina_noi';
            } else if (isFirst) {
                if (meal === 'pranzo' && startHour <= 13) source = attivitaTipo === 'caccia' ? 'portato_casa' : 'sacco_nostro';
                if (meal === 'merenda' && startHour <= 17) source = 'cucina_noi';
                if (meal === 'cena') source = 'cucina_noi';
            } else if (isLast) {
                if (meal === 'colazione') source = 'cucina_noi';
                if (meal === 'spuntino' && endHour >= 11) source = 'cucina_noi';
                if (meal === 'pranzo' && endHour >= 13) source = 'cucina_noi';
            } else {
                // Giorni centrali
                source = meal === 'pranzo' && attivitaTipo === 'route' ? 'sacco_nostro' : 'cucina_noi';
            }

            if (source === 'nessun_pasto' && (meal === 'spuntino' || meal === 'merenda')) {
                // Mantieni tutti i 5 momenti principali attivabili nella griglia giorno
                source = 'nessun_pasto';
            }

            slots.push({
                id: `${date}_${meal}`,
                date,
                meal,
                source,
                unitSharing: attivitaTipo === 'campo_eg' ? 'stesso_menu' : 'comune',
            });
        }
    });

    return slots;
}

export function defaultCookingModeForBranca(branca: BrancaType, attivita: AttivitaTipo): CookingMode {
    if (branca === 'E/G' && attivita !== 'pasto_comune') return 'squadriglie';
    if (branca === 'R/S' && attivita === 'route') return 'tappe_route';
    return 'centralizzata';
}

export function defaultKitchenForMode(branca: BrancaType, mode: CookingMode): CambusaPlanConfig['cucina'] {
    if (mode === 'squadriglie') {
        return {
            profile: 'angoli_squadriglia',
            fuochiCount: 2,
            capienzaPentolaPorzioni: 10,
            hasFrigo: false,
            hasAcquaPotabile: true,
            divietoFuochi: false,
            tempoMaxMin: null,
            cuochiCount: 2,
            attrezziConfermati: ['fornello', 'pentola_grande', 'padella', 'acqua_potabile'],
            inventarioLinks: [],
        };
    }
    if (mode === 'tappe_route') {
        return {
            profile: 'fornellino',
            fuochiCount: 1,
            capienzaPentolaPorzioni: 18,
            hasFrigo: false,
            hasAcquaPotabile: true,
            divietoFuochi: false,
            tempoMaxMin: 35,
            cuochiCount: 2,
            attrezziConfermati: ['fornello', 'pentola_grande', 'borracce_taniche'],
            inventarioLinks: [],
        };
    }
    return {
        profile: branca === 'L/C' ? 'casa_attrezzata' : 'cucina_campo',
        fuochiCount: 3,
        capienzaPentolaPorzioni: 35,
        hasFrigo: branca === 'L/C',
        hasAcquaPotabile: true,
        divietoFuochi: false,
        tempoMaxMin: null,
        cuochiCount: 2,
        attrezziConfermati: branca === 'L/C'
            ? ['fornello', 'forno', 'pentola_grande', 'padella', 'frigo', 'acqua_potabile']
            : ['fornellone', 'pentola_grande', 'padella', 'acqua_potabile'],
        inventarioLinks: [],
    };
}

export function buildDefaultStages(startDate: string, endDate: string): RouteStageConfig[] {
    const dates = enumerateLocalDatesInclusive(startDate, endDate);
    if (dates.length <= 2) {
        return [
            {
                id: 'tappa_1',
                ordine: 1,
                titolo: 'Tappa unica',
                dateStart: startDate,
                dateEnd: endDate,
                rifornimentoWindowId: 'win_iniziale',
                acquaPotabile: 'confermata',
                cucina: 'fornellino',
                divietoFuochi: false,
                tempoMaxMin: 35,
                hasFrigo: false,
            },
        ];
    }
    const midIdx = Math.floor(dates.length / 2);
    const midDate = dates[midIdx];
    const prevMidDate = dates[Math.max(0, midIdx - 1)];
    return [
        {
            id: 'tappa_1',
            ordine: 1,
            titolo: 'Tappa 1 · Partenza → Rifornimento',
            dateStart: startDate,
            dateEnd: prevMidDate,
            rifornimentoWindowId: 'win_iniziale',
            acquaPotabile: 'confermata',
            cucina: 'fornellino',
            divietoFuochi: false,
            tempoMaxMin: 35,
            hasFrigo: false,
        },
        {
            id: 'tappa_2',
            ordine: 2,
            titolo: 'Tappa 2 · Rifornimento → Arrivo',
            dateStart: midDate,
            dateEnd: endDate,
            rifornimentoWindowId: 'win_tappa_2',
            acquaPotabile: 'confermata',
            cucina: 'fornellino',
            divietoFuochi: false,
            tempoMaxMin: 35,
            hasFrigo: false,
        },
    ];
}

export function createDefaultCambusaPlan(params: {
    groupId: string;
    userId: string;
    branca?: BrancaType;
    attivitaTipo?: AttivitaTipo;
    titolo?: string;
    dataInizio?: string;
    dataFine?: string;
    oraInizio?: string;
    oraFine?: string;
    evento?: EventoCalendario;
}): CambusaPlan {
    const today = todayLocalYmd();
    const branca = (params.branca || (params.evento?.branca as BrancaType) || 'L/C');
    const attivitaTipo: AttivitaTipo =
        params.attivitaTipo ||
        (branca === 'L/C' ? 'caccia' : branca === 'E/G' ? 'campo_eg' : branca === 'R/S' ? 'route' : 'uscita');
    const dataInizio = params.dataInizio || params.evento?.dataInizio || today;
    const dataFine = params.dataFine || params.evento?.dataFine || dataInizio;
    const cookingMode = defaultCookingModeForBranca(branca, attivitaTipo);
    const purchasingMode: PurchasingMode = 'unica';
    const kitchen = defaultKitchenForMode(branca, cookingMode);

    const finestreSpesa: ShoppingWindow[] = [
        {
            id: 'win_iniziale',
            label: 'Spesa prima della partenza',
            date: dataInizio,
            beforeDate: dataInizio,
            beforeMeal: 'colazione',
            isPartenza: true,
            negozioIds: ['store_decido_dopo'],
        },
    ];

    const tappe = cookingMode === 'tappe_route' ? buildDefaultStages(dataInizio, dataFine) : [];
    if (cookingMode === 'tappe_route' && tappe.length > 1) {
        finestreSpesa.push({
            id: 'win_tappa_2',
            label: 'Rifornimento tappa 2',
            date: tappe[1].dateStart,
            beforeDate: tappe[1].dateStart,
            beforeMeal: 'pranzo',
            isPartenza: false,
            negozioIds: ['store_decido_dopo'],
        });
    }

    const nowIso = new Date().toISOString();
    return {
        id: crypto.randomUUID(),
        groupId: params.groupId,
        createdBy: params.userId,
        eventoId: params.evento?.id || null,
        locationId: null,
        titolo: params.titolo || params.evento?.titolo || 'Nuova cambusa',
        branca,
        attivitaTipo,
        dataInizio,
        dataFine,
        stato: 'bozza',
        revisione: 1,
        clientRequestId: crypto.randomUUID(),
        configurazione: {
            cookingMode,
            purchasingMode,
            eventoSnapshot: params.evento
                ? {
                      id: params.evento.id,
                      titolo: params.evento.titolo,
                      dataInizio: params.evento.dataInizio,
                      dataFine: params.evento.dataFine,
                      oraInizio: params.evento.oraInizio,
                      oraFine: params.evento.oraFine,
                      branca: params.evento.branca,
                      luogo: params.evento.luogo,
                  }
                : undefined,
            presenze: {
                lc: { lupetti: 20, vecchiLupi: 4, rsServizio: 0, cambusieri: 0, ospiti: 0 },
                eg: {
                    squadriglie: [
                        { id: 'sq_1', nome: 'Squadriglia 1', ragazzi: 7 },
                        { id: 'sq_2', nome: 'Squadriglia 2', ragazzi: 7 },
                    ],
                    altaSquadrigliaSubsetCount: 0,
                    staff: 4,
                    cambusieri: 0,
                    ospiti: 0,
                },
                rs: { rs: 12, capi: 2, ospiti: 0, portatoriSelezionati: 14 },
                generic: { partecipanti: 15, capi: 3, ospiti: 0 },
            },
            eccezioni: [],
            pasti: buildDefaultMealsForRange(
                dataInizio,
                dataFine,
                attivitaTipo,
                params.oraInizio || params.evento?.oraInizio,
                params.oraFine || params.evento?.oraFine
            ),
            attivitaProgrammate: [],
            cucina: kitchen,
            tappe,
            finestreSpesa,
            negozi: [
                { id: 'store_decido_dopo', nome: 'Decido dopo', tipologia: 'decido_dopo' },
            ],
            dispensa: [],
            extraManuali: [],
            marginPercent: 0,
            budgetCentesimi: null,
            budgetModalita: 'totale',
            budgetPersoneRiferimento: null,
            proposalSeed: 1,
            menuAssignments: [],
            customPriceOverrides: {},
            shoppingRowStates: {},
        },
        vincoliRiservati: {
            verificaStaffStato: 'da_verificare',
            vincoli: [],
            sovrapposizioni: [],
        },
        createdAt: nowIso,
        updatedAt: nowIso,
    };
}

export function applyExplicitLocationToPlan(plan: CambusaPlan, loc: Location): CambusaPlan {
    const hasNonPotable = (loc.restrictions || []).some((r) => r.toLowerCase().includes('acqua non potabile'));
    const hasFireBan = (loc.restrictions || []).some((r) => r.toLowerCase().includes('no fuochi'));
    return {
        ...plan,
        locationId: loc.id,
        configurazione: {
            ...plan.configurazione,
            locationSnapshot: {
                id: loc.id,
                name: loc.name,
                hasEquippedKitchen: loc.hasEquippedKitchen,
                hasRefectory: loc.hasRefectory,
                hasWaterPoints: loc.hasWaterPoints,
                restrictions: loc.restrictions,
            },
            cucina: {
                ...plan.configurazione.cucina,
                profile: loc.hasEquippedKitchen ? 'casa_attrezzata' : plan.configurazione.cucina.profile,
                // Un punto acqua non attesta automaticamente la potabilità!
                hasAcquaPotabile: hasNonPotable ? false : loc.hasWaterPoints ? 'da_confermare' : plan.configurazione.cucina.hasAcquaPotabile,
                divietoFuochi: hasFireBan ? true : plan.configurazione.cucina.divietoFuochi,
            },
        },
    };
}

/**
 * Duplica un piano come modello riutilizzabile:
 * NON eredita spunte, prodotti acquistati, date trascorse, vincoli riservati o verifiche staff precedenti.
 */
export function duplicateCambusaPlan(source: CambusaPlan, userId: string): CambusaPlan {
    const today = todayLocalYmd();
    const isPast = source.dataFine < today;
    const base = createDefaultCambusaPlan({
        groupId: source.groupId,
        userId,
        branca: source.branca,
        attivitaTipo: source.attivitaTipo,
        titolo: `${source.titolo} (Copia)`,
        dataInizio: isPast ? today : source.dataInizio,
        dataFine: isPast ? today : source.dataFine,
    });

    const cleanedSlots = isPast
        ? base.configurazione.pasti
        : source.configurazione.pasti.map((p) => ({ ...p }));

    const cleanedAssignments = isPast
        ? []
        : source.configurazione.menuAssignments.map((a) => ({
              ...a,
              courses: a.courses.map((c) => ({ ...c })),
          }));

    return {
        ...base,
        eventoId: null,
        locationId: source.locationId || null,
        configurazione: {
            ...source.configurazione,
            eventoSnapshot: undefined,
            pasti: cleanedSlots,
            menuAssignments: cleanedAssignments,
            shoppingRowStates: {},
            dispensa: [],
        },
        vincoliRiservati: {
            verificaStaffStato: 'da_verificare',
            verificaStaffAt: null,
            verificaStaffBy: null,
            vincoli: [],
            sovrapposizioni: [],
        },
    };
}

export function validatePlanIssues(
    plan: CambusaPlan,
    summary = calculateShoppingSummary(plan)
): PlanIssue[] {
    const issues: PlanIssue[] = [];
    const overview = computeAttendanceOverview(plan.branca, plan.configurazione);

    if (overview.personeRiferimento <= 0) {
        issues.push({
            id: 'issue_zero_people',
            severity: 'bloccante',
            titolo: 'Nessuna persona inserita',
            descrizione: 'Aggiungi almeno una persona per poter calcolare porzioni e lista spesa.',
            targetStep: 2,
            targetView: 'modifica',
        });
    }

    if (overview.momentiGestiti === 0) {
        issues.push({
            id: 'issue_zero_meals',
            severity: 'bloccante',
            titolo: 'Nessun pasto gestito dalla cambusa',
            descrizione: 'Seleziona almeno un momento con "Cuciniamo noi" o "Al sacco preparato da noi".',
            targetStep: 3,
            targetView: 'modifica',
        });
    }

    if (plan.vincoliRiservati.verificaStaffStato === 'da_verificare') {
        issues.push({
            id: 'issue_staff_check',
            severity: 'attenzione',
            titolo: 'Esigenze da verificare con lo staff',
            descrizione: 'Il piano resta in bozza finché lo staff non conferma allergie, intolleranze e separazioni necessarie.',
            targetStep: 5,
            targetView: 'modifica',
        });
    }

    // Controlla sovrapposizioni non risolte sui lotti
    for (const slot of plan.configurazione.pasti) {
        const att = resolveSlotAttendance(plan.branca, plan.configurazione, slot);
        if (att.cookedPorzioni <= 0) continue;
        const lots = computeDietaryLots(att.cookedPorzioni, plan.vincoliRiservati);
        if (lots.needsOverlapClarification && lots.overlapWarning) {
            issues.push({
                id: 'issue_overlap',
                severity: 'bloccante',
                titolo: 'Conferma sovrapposizione vincoli',
                descrizione: lots.overlapWarning,
                targetStep: 5,
                targetView: 'modifica',
            });
            break;
        }
    }

    // Controlla pasti bloccanti o senza soluzione
    for (const assign of plan.configurazione.menuAssignments) {
        if (assign.blockingIssue) {
            issues.push({
                id: `issue_slot_${assign.slotId}_${assign.unitId}`,
                severity: 'bloccante',
                titolo: `Problema su ${assign.meal} (${assign.date})`,
                descrizione: assign.blockingIssue,
                targetView: 'menu',
                slotId: assign.slotId,
            });
        }
    }

    // Controlla inventario da confermare
    const unconfirmedGear = plan.configurazione.cucina.inventarioLinks.filter((l) => l.requiresConfirmation);
    if (unconfirmedGear.length > 0) {
        issues.push({
            id: 'issue_gear_confirm',
            severity: 'attenzione',
            titolo: `${unconfirmedGear.length} attrezzature da confermare`,
            descrizione: 'Alcuni materiali collegati risultano danneggiati, in manutenzione o in quantità insufficiente.',
            targetStep: 4,
            targetView: 'modifica',
        });
    }

    // Controlla prezzi mancanti e sforamento budget
    if (summary.budgetSforato) {
        issues.push({
            id: 'issue_budget_over',
            severity: 'attenzione',
            titolo: 'Budget superato',
            descrizione: 'Il totale previsto supera il tetto impostato. Sostituisci una ricetta compatibile senza ridurre le dosi.',
            targetView: 'menu',
        });
    }

    const unverifiedLabels = summary.items.filter((i) => i.verificaEtichettaRichiesta && !i.verificaEtichettaFatta);
    if (unverifiedLabels.length > 0) {
        issues.push({
            id: 'issue_labels',
            severity: 'attenzione',
            titolo: `${unverifiedLabels.length} etichette da verificare in negozio`,
            descrizione: 'Controlla tracce e ingredienti composti in negozio prima dell’acquisto.',
            targetView: 'spesa',
        });
    }

    // Controlla E/G unit coverage
    if (plan.branca === 'E/G' && plan.configurazione.cookingMode === 'squadriglie') {
        const units = getCookingUnits(plan.branca, plan.configurazione);
        if (units.length === 0) {
            issues.push({
                id: 'issue_eg_units',
                severity: 'bloccante',
                titolo: 'Nessuna squadriglia inserita',
                descrizione: 'Inserisci almeno una squadriglia per calcolare menu e riparto.',
                targetStep: 2,
                targetView: 'modifica',
            });
        }
    }

    return issues;
}
