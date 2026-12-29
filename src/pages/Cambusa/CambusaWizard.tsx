import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
    ArrowLeft,
    ArrowRight,
    Check,
    ChevronDown,
    ChevronUp,
    CalendarDays,
    MapPin,
    Plus,
    Trash2,
    AlertTriangle,
    ShieldCheck,
    PackageCheck,
    Users,
    Utensils,
    Sparkles,
} from 'lucide-react';
import { BrancaType, Location } from '@/types';
import { getEventi, EventoCalendario } from '@/lib/calendario';
import { getAttrezziForEvento } from '@/lib/inventario';
import { getLocations, getUser } from '@/lib/data';
import { isOnline } from '@/lib/offline';
import { applyFieldActivityToSlots } from '@/lib/cambusa/activities';
import { enumerateLocalDatesInclusive, formatCompactDateIt, formatDateRangeIt, getWeekdayLabelIt } from '@/lib/cambusa/dates';
import { INGREDIENT_CATALOG, formatEuroCents } from '@/lib/cambusa/ingredients';
import {
    computeAttendanceOverview,
    computeDietaryLots,
} from '@/lib/cambusa/attendance';
import { formatAllergenLabel } from '@/lib/cambusa/compatibility';
import { mapEventoAttrezziToKitchenSuggestions } from '@/lib/cambusa/inventoryBridge';
import {
    applyExplicitLocationToPlan,
    buildDefaultMealsForRange,
    buildDefaultStages,
    createDefaultCambusaPlan,
    defaultCookingModeForBranca,
    defaultKitchenForMode,
} from '@/lib/cambusa/planDefaults';
import {
    COURSE_ROLE_META,
    COURSE_ROLE_ORDER,
    generateMenuAssignments,
} from '@/lib/cambusa/planner';
import { calculateShoppingSummary } from '@/lib/cambusa/shopping';
import {
    listGroupCustomRecipes,
    listGroupPriceMemory,
    loadCambusaPlanById,
    saveCambusaPlan,
    saveGroupCustomRecipe,
} from '@/lib/cambusa/service';
import {
    AllergenId,
    AttivitaTipo,
    CambusaPlan,
    ConstraintSeverity,
    DietaryRequirement,
    KitchenEquipmentId,
    KitchenProfile,
    MealSlotConfig,
    MealCourseRole,
    MealSource,
    MealType,
    PantryEntry,
    PlannedFieldActivity,
    RecipeDefinition,
    StoreDef,
    UnitType,
} from '@/lib/cambusa/types';
import { GavettaScene } from './components/GavettaScene';
import { KitchenScene } from './components/KitchenScene';
import { AttendanceCircleStage } from './components/AttendanceCircleStage';
import { MealPlatesSelector } from './components/MealPlatesSelector';
import { BudgetBagSlider } from './components/BudgetBagSlider';
import { GroupRecipeModal } from './components/GroupRecipeModal';
import {
    CookingStyleFocus,
    CookingStylePicker,
    ShoppingSackCalendar,
    StoreTilePicker,
} from './components/StoreAndSackPickers';
import { MenuPreparingOverlay } from './components/MenuPreparingOverlay';
import { cn } from '@/lib/utils';

const ATTIVITA_OPTIONS: Array<{ id: AttivitaTipo; label: string; branche: BrancaType[] }> = [
    { id: 'caccia', label: 'Caccia / Uscita di Branco', branche: ['L/C'] },
    { id: 'vdb', label: 'Vacanze di Branco (VdB)', branche: ['L/C'] },
    { id: 'uscita', label: 'Uscita / Pernotto', branche: ['L/C', 'E/G', 'R/S', 'Gruppo', 'CoCa'] },
    { id: 'campo_eg', label: 'Campo Reparto (S. Giorgio / Estivo)', branche: ['E/G'] },
    { id: 'route', label: 'Route / Campo Mobile', branche: ['R/S'] },
    { id: 'pasto_comune', label: 'Pasto comune / Feste di Gruppo', branche: ['Gruppo', 'CoCa'] },
];

const ALLERGEN_LIST: AllergenId[] = [
    'glutine',
    'latte',
    'lattosio',
    'uova',
    'arachidi',
    'frutta_a_guscio',
    'soia',
    'pesce',
    'crostacei',
    'molluschi',
    'sedano',
    'senape',
    'sesamo',
    'solfiti',
    'lupini',
];

const MEAL_LABELS: Record<MealType, string> = {
    colazione: 'Colazione',
    spuntino: 'Spuntino',
    pranzo: 'Pranzo',
    merenda: 'Merenda',
    cena: 'Cena',
    extra: 'Extra',
};

const STEP_TITLES = [
    'Dove andiamo?',
    'Quanti siamo a tavola?',
    'A quali pasti pensiamo noi?',
    'Con cosa cuciniamo?',
    'Cosa dobbiamo tenere fuori dal menu?',
    'Quando e dove facciamo la spesa?',
];

function NumericStepper({
    label,
    value,
    onChange,
    hint,
    max = 999,
}: {
    label: string;
    value: number;
    onChange: (n: number) => void;
    hint?: string;
    max?: number;
}) {
    return (
        <div className="rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900/50 p-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
                <p className="text-sm font-bold text-gray-900 dark:text-white">{label}</p>
                {hint && <p className="text-[11px] text-gray-500 dark:text-gray-400">{hint}</p>}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
                <button
                    type="button"
                    onClick={() => onChange(Math.max(0, value - 1))}
                    aria-label={`Riduci ${label}`}
                    className="min-w-[44px] min-h-[44px] rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 font-black text-base cursor-pointer"
                >
                    −
                </button>
                <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={max}
                    aria-label={`Numero per ${label}`}
                    value={value}
                    onChange={(e) => onChange(Math.max(0, Math.min(max, Number(e.target.value) || 0)))}
                    className="w-16 min-h-[44px] text-center rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 font-extrabold text-sm text-gray-900 dark:text-white"
                />
                <button
                    type="button"
                    onClick={() => onChange(Math.min(max, value + 1))}
                    aria-label={`Aumenta ${label}`}
                    className="min-w-[44px] min-h-[44px] rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 font-black text-base cursor-pointer"
                >
                    +
                </button>
            </div>
        </div>
    );
}

export function CambusaWizard() {
    const navigate = useNavigate();
    const { id: editingId } = useParams<{ id?: string }>();
    const [searchParams] = useSearchParams();
    const eventoIdParam = searchParams.get('eventoId');
    const brancaParam = searchParams.get('branca') as BrancaType | null;
    const attivitaParam = searchParams.get('attivita') as AttivitaTipo | null;

    const [plan, setPlan] = useState<CambusaPlan | null>(null);
    const [step, setStep] = useState(1);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [preparingMenu, setPreparingMenu] = useState(false);
    const [cookingFocus, setCookingFocus] = useState<CookingStyleFocus>('pratico');
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    const [locations, setLocations] = useState<Location[]>([]);
    const [locQuery, setLocQuery] = useState('');
    const [showLocPicker, setShowLocPicker] = useState(false);
    const [showCustomStep2, setShowCustomStep2] = useState(false);
    const [showCustomStep4, setShowCustomStep4] = useState(false);
    const [activeDayIdx, setActiveDayIdx] = useState(0);
    const [reviewedDayIndices, setReviewedDayIndices] = useState<number[]>([0]);
    const [specialitaTargetSlot, setSpecialitaTargetSlot] = useState<MealSlotConfig | null>(null);
    const step3TopRef = useRef<HTMLDivElement | null>(null);

    const [currentUserId, setCurrentUserId] = useState<string>('');
    const [budgetInput, setBudgetInput] = useState('');

    useEffect(() => {
        let cancelled = false;

        async function init() {
            setLoading(true);
            setErrorMsg(null);
            try {
                const user = await getUser();
                if (!user?.id || !user.groupId) {
                    if (!cancelled) setErrorMsg('Devi appartenere a un gruppo attivo per preparare una cambusa.');
                    return;
                }
                if (!cancelled) setCurrentUserId(user.id);

                const locs = await getLocations().catch(() => []);
                if (!cancelled) {
                    setLocations(locs);
                }

                if (editingId) {
                    const loaded = await loadCambusaPlanById(editingId);
                    if (cancelled) return;
                    if (loaded.status === 'offline_not_available') {
                        setErrorMsg('Apri questa cambusa con la rete per renderla disponibile qui');
                        return;
                    }
                    if (loaded.callerPermesso === 'solo_spesa') {
                        navigate(`/cambusa/${editingId}/spesa`, { replace: true });
                        return;
                    }
                    if (!loaded.plan) {
                        setErrorMsg('Cambusa non trovata o non autorizzata.');
                        return;
                    }
                    let nextPlan = loaded.plan;
                    if (nextPlan.eventoId && isOnline()) {
                        const rels = await getAttrezziForEvento(nextPlan.eventoId).catch(() => []);
                        const suggestions = mapEventoAttrezziToKitchenSuggestions(rels);
                        if (suggestions.length > 0 && nextPlan.configurazione.cucina.inventarioLinks.length === 0) {
                            nextPlan = {
                                ...nextPlan,
                                configurazione: {
                                    ...nextPlan.configurazione,
                                    cucina: {
                                        ...nextPlan.configurazione.cucina,
                                        inventarioLinks: suggestions,
                                    },
                                },
                            };
                        }
                    }
                    setPlan(nextPlan);
                    if (nextPlan.configurazione.budgetCentesimi !== null) {
                        setBudgetInput((nextPlan.configurazione.budgetCentesimi / 100).toFixed(2).replace('.', ','));
                    }
                    return;
                }

                // Nuova cambusa (opzionalmente da eventoId)
                let linkedEvent: EventoCalendario | undefined;
                if (eventoIdParam) {
                    const allEv = await getEventi().catch(() => []);
                    linkedEvent = allEv.find((e) => e.id === eventoIdParam);
                }

                let initial = createDefaultCambusaPlan({
                    groupId: String(user.groupId),
                    userId: user.id,
                    branca: brancaParam || undefined,
                    attivitaTipo: attivitaParam || undefined,
                    evento: linkedEvent,
                });

                if (linkedEvent && isOnline()) {
                    const rels = await getAttrezziForEvento(linkedEvent.id).catch(() => []);
                    const suggestions = mapEventoAttrezziToKitchenSuggestions(rels);
                    if (suggestions.length > 0) {
                        initial = {
                            ...initial,
                            configurazione: {
                                ...initial.configurazione,
                                cucina: {
                                    ...initial.configurazione.cucina,
                                    inventarioLinks: suggestions,
                                },
                            },
                        };
                    }
                }

                if (!cancelled) setPlan(initial);
            } finally {
                if (!cancelled) setLoading(false);
            }
        }

        void init();
        return () => {
            cancelled = true;
        };
    }, [editingId, eventoIdParam, brancaParam, attivitaParam, navigate]);

    const dates = useMemo(
        () => (plan ? enumerateLocalDatesInclusive(plan.dataInizio, plan.dataFine) : []),
        [plan]
    );

    const overview = useMemo(
        () => (plan ? computeAttendanceOverview(plan.branca, plan.configurazione) : null),
        [plan]
    );

    const previewLots = useMemo(
        () =>
            plan && overview
                ? computeDietaryLots(Math.max(1, overview.personeRiferimento), plan.vincoliRiservati)
                : null,
        [plan, overview]
    );

    const updateConfig = (updater: (cfg: CambusaPlan['configurazione']) => CambusaPlan['configurazione']) => {
        setPlan((prev) => (prev ? { ...prev, configurazione: updater(prev.configurazione) } : prev));
    };

    const handleDateRangeChange = (nextStart: string, nextEndRaw: string) => {
        setPlan((prev) => {
            if (!prev || !nextStart) return prev;
            const nextEnd = nextEndRaw && nextEndRaw >= nextStart ? nextEndRaw : nextStart;
            const freshSlots = buildDefaultMealsForRange(nextStart, nextEnd, prev.attivitaTipo);
            const oldById = new Map(prev.configurazione.pasti.map((s) => [s.id, s]));
            const mergedSlots = freshSlots.map((s) => oldById.get(s.id) || s);
            const nextTappe =
                prev.configurazione.cookingMode === 'tappe_route'
                    ? buildDefaultStages(nextStart, nextEnd)
                    : prev.configurazione.tappe;

            return {
                ...prev,
                dataInizio: nextStart,
                dataFine: nextEnd,
                configurazione: {
                    ...prev.configurazione,
                    pasti: mergedSlots,
                    tappe: nextTappe,
                },
            };
        });
        setActiveDayIdx(0);
        setReviewedDayIndices([0]);
    };

    const handleBranchOrActivityChange = (nextBranca: BrancaType, nextAttivita: AttivitaTipo) => {
        setPlan((prev) => {
            if (!prev) return prev;
            const nextMode = defaultCookingModeForBranca(nextBranca, nextAttivita);
            const nextKitchen =
                nextMode !== prev.configurazione.cookingMode
                    ? {
                          ...defaultKitchenForMode(nextBranca, nextMode),
                          inventarioLinks: prev.configurazione.cucina.inventarioLinks,
                      }
                    : prev.configurazione.cucina;
            const nextTappe =
                nextMode === 'tappe_route'
                    ? prev.configurazione.tappe.length > 0
                        ? prev.configurazione.tappe
                        : buildDefaultStages(prev.dataInizio, prev.dataFine)
                    : [];

            return {
                ...prev,
                branca: nextBranca,
                attivitaTipo: nextAttivita,
                configurazione: {
                    ...prev.configurazione,
                    cookingMode: nextMode,
                    cucina: nextKitchen,
                    tappe: nextTappe,
                },
            };
        });
    };

    const persistPlanAndFinish = async (mode: 'generate_menu' | 'manual_menu' | 'draft_exit') => {
        if (!plan) return;
        if (!isOnline()) {
            setErrorMsg('Serve la connessione per salvare questa cambusa sul gruppo.');
            return;
        }
        setSaving(true);
        if (mode === 'generate_menu') setPreparingMenu(true);
        setErrorMsg(null);
        try {
            const minOverlayPromise =
                mode === 'generate_menu' &&
                !(typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
                    ? new Promise<void>((resolve) => window.setTimeout(resolve, 1100))
                    : Promise.resolve();

            const [customRecipes, priceMemory] = await Promise.all([
                listGroupCustomRecipes(),
                listGroupPriceMemory(),
            ]);

            let nextPlan: CambusaPlan = {
                ...plan,
                stato:
                    mode === 'draft_exit'
                        ? plan.stato
                        : plan.vincoliRiservati.verificaStaffStato === 'confermata'
                        ? 'confermato'
                        : 'bozza',
            };

            if (mode === 'generate_menu') {
                const assignments = generateMenuAssignments(nextPlan, customRecipes, {
                    respectLocks: true,
                    preferLowerCost: Boolean(nextPlan.configurazione.budgetCentesimi) || cookingFocus === 'risparmio',
                });
                nextPlan = {
                    ...nextPlan,
                    configurazione: {
                        ...nextPlan.configurazione,
                        menuAssignments: assignments,
                    },
                };
            }

            const summary = calculateShoppingSummary(nextPlan, customRecipes, priceMemory);
            const [saved] = await Promise.all([
                saveCambusaPlan(nextPlan, summary),
                minOverlayPromise,
            ]);
            if (!saved.ok) {
                setErrorMsg(saved.error || 'Errore durante il salvataggio.');
                return;
            }

            if (mode === 'draft_exit') {
                navigate('/cambusa');
            } else {
                navigate(`/cambusa/${saved.plan.id}/menu`);
            }
        } finally {
            setSaving(false);
            setPreparingMenu(false);
        }
    };

    if (loading) {
        return (
            <div className="max-w-4xl mx-auto p-6 text-center text-sm text-gray-500 dark:text-gray-400">
                Preparazione guidata della cambusa...
            </div>
        );
    }

    if (errorMsg && !plan) {
        return (
            <div className="max-w-xl mx-auto bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-3xl p-6 text-center space-y-4">
                <p className="text-sm font-bold text-gray-800 dark:text-gray-200">{errorMsg}</p>
                <button
                    type="button"
                    onClick={() => navigate('/cambusa')}
                    className="min-h-[44px] px-5 rounded-xl bg-scout-green text-white text-sm font-bold cursor-pointer"
                >
                    Torna a Cambusa
                </button>
            </div>
        );
    }

    if (!plan || !overview) return null;

    const safeDayIdx = Math.min(activeDayIdx, Math.max(0, dates.length - 1));
    const hasNextDayInStep3 = step === 3 && dates.length > 1 && safeDayIdx < dates.length - 1;
    const hasPrevDayInStep3 = step === 3 && dates.length > 1 && safeDayIdx > 0;
    const nextDayDate = hasNextDayInStep3 ? dates[safeDayIdx + 1] : '';

    const selectStep3Day = (idx: number, smoothScroll = true) => {
        const clamped = Math.max(0, Math.min(Math.max(0, dates.length - 1), idx));
        setActiveDayIdx(clamped);
        setReviewedDayIndices((prev) => (prev.includes(clamped) ? prev : [...prev, clamped]));
        if (smoothScroll && typeof window !== 'undefined') {
            window.requestAnimationFrame(() => {
                step3TopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
        }
    };

    const handleWizardBack = () => {
        if (hasPrevDayInStep3) {
            selectStep3Day(safeDayIdx - 1);
            return;
        }
        const prevStep = Math.max(1, step - 1);
        setStep(prevStep);
        if (prevStep === 3 && dates.length > 0) {
            selectStep3Day(dates.length - 1, false);
        }
    };

    const handleWizardNext = () => {
        if (hasNextDayInStep3) {
            selectStep3Day(safeDayIdx + 1);
            return;
        }
        const nextStep = Math.min(6, step + 1);
        setStep(nextStep);
        if (nextStep === 3) {
            selectStep3Day(0, false);
        }
    };

    const addConstraint = (patch: Omit<DietaryRequirement, 'id'>) => {
        setPlan((prev) => {
            if (!prev) return prev;
            const req: DietaryRequirement = { id: crypto.randomUUID(), ...patch };
            return {
                ...prev,
                vincoliRiservati: {
                    ...prev.vincoliRiservati,
                    vincoli: [...prev.vincoliRiservati.vincoli, req],
                },
            };
        });
    };

    const removeConstraint = (id: string) => {
        setPlan((prev) => {
            if (!prev) return prev;
            return {
                ...prev,
                vincoliRiservati: {
                    ...prev.vincoliRiservati,
                    vincoli: prev.vincoliRiservati.vincoli.filter((v) => v.id !== id),
                    sovrapposizioni: prev.vincoliRiservati.sovrapposizioni.filter(
                        (s) => !s.requirementIds.includes(id)
                    ),
                },
            };
        });
    };

    const filteredLocations = locations
        .filter((l) => !locQuery.trim() || `${l.name} ${l.commune} ${l.province}`.toLowerCase().includes(locQuery.trim().toLowerCase()))
        .slice(0, 8);

    const attendanceGroups =
        plan.branca === 'L/C'
            ? [
                  { key: 'lc_l', label: 'Lupetti', short: 'L/C', count: plan.configurazione.presenze.lc.lupetti, bg: '#FDD835', fg: '#1F2937' },
                  { key: 'lc_vl', label: 'Vecchi Lupi', short: 'VL', count: plan.configurazione.presenze.lc.vecchiLupi, bg: '#2E7D32', fg: '#FFFFFF' },
                  { key: 'lc_rs', label: 'R/S servizio', short: 'RS', count: plan.configurazione.presenze.lc.rsServizio, bg: '#C62828', fg: '#FFFFFF' },
                  { key: 'lc_c', label: 'Cambusieri', short: 'CB', count: plan.configurazione.presenze.lc.cambusieri, bg: '#0369A1', fg: '#FFFFFF' },
                  { key: 'lc_o', label: 'Ospiti', short: 'OS', count: plan.configurazione.presenze.lc.ospiti, bg: '#7B1FA2', fg: '#FFFFFF' },
              ]
            : plan.branca === 'E/G'
            ? [
                  ...plan.configurazione.presenze.eg.squadriglie.map((sq, idx) => ({
                      key: sq.id,
                      label: sq.nome,
                      short: `SQ${idx + 1}`,
                      count: sq.ragazzi,
                      bg: '#2E7D32',
                      fg: '#FFFFFF',
                  })),
                  { key: 'eg_st', label: 'Staff', short: 'ST', count: plan.configurazione.presenze.eg.staff, bg: '#0369A1', fg: '#FFFFFF' },
                  { key: 'eg_c', label: 'Cambusieri', short: 'CB', count: plan.configurazione.presenze.eg.cambusieri, bg: '#F59E0B', fg: '#1F2937' },
                  { key: 'eg_o', label: 'Ospiti', short: 'OS', count: plan.configurazione.presenze.eg.ospiti, bg: '#7B1FA2', fg: '#FFFFFF' },
              ]
            : plan.branca === 'R/S'
            ? [
                  { key: 'rs_r', label: 'Rover e Scolte', short: 'R/S', count: plan.configurazione.presenze.rs.rs, bg: '#C62828', fg: '#FFFFFF' },
                  { key: 'rs_c', label: 'Capi', short: 'CA', count: plan.configurazione.presenze.rs.capi, bg: '#0369A1', fg: '#FFFFFF' },
                  { key: 'rs_o', label: 'Ospiti', short: 'OS', count: plan.configurazione.presenze.rs.ospiti, bg: '#7B1FA2', fg: '#FFFFFF' },
              ]
            : [
                  { key: 'gr_p', label: 'Partecipanti', short: 'PT', count: plan.configurazione.presenze.generic.partecipanti, bg: '#0369A1', fg: '#FFFFFF' },
                  { key: 'gr_c', label: 'Capi / Staff', short: 'CA', count: plan.configurazione.presenze.generic.capi, bg: '#2E7D32', fg: '#FFFFFF' },
                  { key: 'gr_o', label: 'Ospiti', short: 'OS', count: plan.configurazione.presenze.generic.ospiti, bg: '#7B1FA2', fg: '#FFFFFF' },
              ];

    const togglePresetStore = (preset: { id: string; nome: string; tipologia: StoreDef['tipologia'] }) => {
        updateConfig((c) => {
            const exists = c.negozi.some((n) => n.id === preset.id);
            let nextNegozi: StoreDef[];
            if (exists) {
                if (c.negozi.length <= 1) return c;
                nextNegozi = c.negozi.filter((n) => n.id !== preset.id);
            } else {
                const withoutPlaceholder =
                    preset.id !== 'store_decido_dopo'
                        ? c.negozi.filter((n) => n.id !== 'store_decido_dopo')
                        : [];
                nextNegozi = [
                    ...withoutPlaceholder,
                    { id: preset.id, nome: preset.nome, tipologia: preset.tipologia },
                ];
            }
            const primaryStoreId = nextNegozi[0]?.id || 'store_decido_dopo';
            return {
                ...c,
                negozi: nextNegozi,
                finestreSpesa: c.finestreSpesa.map((w) => ({
                    ...w,
                    negozioIds: [primaryStoreId],
                })),
            };
        });
    };

    const lockedSpecialitaBySlotId: Record<string, { recipeName: string; propostoDa?: string }> = {};
    for (const assign of plan.configurazione.menuAssignments || []) {
        const firstSpec = assign.courses.find((c) => c.recipeSnapshot?.isSpecialitaCuoco);
        if (firstSpec?.recipeSnapshot) {
            lockedSpecialitaBySlotId[assign.slotId] = {
                recipeName: firstSpec.recipeSnapshot.nome,
                propostoDa: firstSpec.recipeSnapshot.propostoDa,
            };
        }
    }

    const handleAddFieldActivity = (activity: PlannedFieldActivity) => {
        updateConfig((c) => ({
            ...c,
            attivitaProgrammate: [...(c.attivitaProgrammate || []), activity],
            pasti: applyFieldActivityToSlots(c.pasti, activity),
        }));
    };

    const handleRemoveFieldActivity = (activityId: string) => {
        updateConfig((c) => ({
            ...c,
            attivitaProgrammate: (c.attivitaProgrammate || []).filter((a) => a.id !== activityId),
        }));
    };

    const handleAssignSpecialitaRecipe = async (recipe: RecipeDefinition, assignedSlotId?: string) => {
        if (isOnline()) {
            await saveGroupCustomRecipe(recipe).catch(() => null);
        }
        const targetId = assignedSlotId || specialitaTargetSlot?.id;
        if (!targetId) return;
        updateConfig((c) => {
            const slotObj = c.pasti.find((s) => s.id === targetId);
            if (!slotObj) return c;
            const nextPasti = c.pasti.map((s) =>
                s.id === targetId && s.source !== 'cucina_noi' && s.source !== 'sacco_nostro'
                    ? { ...s, source: 'cucina_noi' as const }
                    : s
            );
            const filteredAssigns = (c.menuAssignments || []).filter(
                (a) => !(a.slotId === targetId && a.unitId === 'comune')
            );
            return {
                ...c,
                pasti: nextPasti,
                menuAssignments: [
                    ...filteredAssigns,
                    {
                        slotId: targetId,
                        date: slotObj.date,
                        meal: slotObj.meal,
                        unitId: 'comune',
                        locked: true,
                        courses: [
                            {
                                courseId: `${targetId}_spec_${Date.now()}`,
                                recipeId: recipe.id,
                                recipeVersion: recipe.version,
                                recipeSnapshot: recipe,
                                locked: true,
                                reasonText: recipe.propostoDa
                                    ? `Specialità Cuoco · ${recipe.propostoDa}`
                                    : 'Specialità Cuoco',
                            },
                        ],
                    },
                ],
            };
        });
        setSpecialitaTargetSlot(null);
    };

    const handleClearSpecialita = (slotId: string) => {
        updateConfig((c) => ({
            ...c,
            menuAssignments: (c.menuAssignments || []).filter((a) => a.slotId !== slotId),
        }));
    };

    const handleToggleKitchenEquipment = (eq: KitchenEquipmentId) => {
        updateConfig((c) => {
            const hasIt = c.cucina.attrezziConfermati.includes(eq);
            const nextAttrezzi = hasIt
                ? c.cucina.attrezziConfermati.filter((x) => x !== eq)
                : [...c.cucina.attrezziConfermati, eq];
            return {
                ...c,
                cucina: {
                    ...c.cucina,
                    attrezziConfermati: nextAttrezzi,
                },
            };
        });
    };

    return (
        <div className="max-w-6xl mx-auto pb-24 md:pb-8 space-y-5">
            {/* Barra superiore guidata */}
            <header className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xs">
                <div className="flex items-center gap-3 min-w-0">
                    <button
                        type="button"
                        onClick={() => navigate('/cambusa')}
                        className="min-w-[44px] min-h-[44px] rounded-xl border border-gray-200 dark:border-gray-700 flex items-center justify-center hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer shrink-0"
                        aria-label="Torna a elenco Cambusa"
                    >
                        <ArrowLeft size={18} />
                    </button>
                    <div className="min-w-0">
                        <p className="text-[11px] font-extrabold uppercase tracking-wide text-scout-green-dark dark:text-emerald-300">
                            Passo {step} di 6 · {STEP_TITLES[step - 1]}
                        </p>
                        <h1 className="text-base sm:text-lg font-black text-gray-900 dark:text-white truncate">
                            {plan.titolo || 'Nuova cambusa'}
                        </h1>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        disabled={saving}
                        onClick={() => void persistPlanAndFinish('draft_exit')}
                        className="min-h-[44px] px-3.5 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 cursor-pointer"
                    >
                        Salva ed esci
                    </button>
                    <button
                        type="button"
                        disabled={saving}
                        onClick={() => void persistPlanAndFinish('manual_menu')}
                        className="hidden sm:inline-flex min-h-[44px] px-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-scout-green-dark dark:text-emerald-300 items-center gap-1.5 cursor-pointer"
                    >
                        <Utensils size={14} aria-hidden="true" />
                        <span>Ho già il menu</span>
                    </button>
                </div>
            </header>

            {/* Stepper pill navigabile */}
            <nav aria-label="Passaggi guidati" className="grid grid-cols-6 gap-1.5">
                {STEP_TITLES.map((title, idx) => {
                    const num = idx + 1;
                    const active = step === num;
                    const done = step > num;
                    return (
                        <button
                            key={num}
                            type="button"
                            onClick={() => {
                                setStep(num);
                                if (num === 3) selectStep3Day(0, false);
                            }}
                            aria-current={active ? 'step' : undefined}
                            title={`${num}. ${title}`}
                            className={cn(
                                'min-h-[44px] rounded-xl px-2 text-xs font-bold transition-colors flex items-center justify-center gap-1 cursor-pointer border',
                                active
                                    ? 'bg-scout-green text-white border-scout-green shadow-xs'
                                    : done
                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-scout-green-dark dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                    : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700'
                            )}
                        >
                            <span>{num}</span>
                            <span className="hidden lg:inline truncate">{title.split(' ')[0]}</span>
                        </button>
                    );
                })}
            </nav>

            {errorMsg && (
                <div
                    role="alert"
                    className="rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 px-4 py-3 text-xs sm:text-sm font-bold text-red-800 dark:text-red-200"
                >
                    {errorMsg}
                </div>
            )}

            <div className="lg:grid lg:grid-cols-12 lg:gap-6 items-start">
                {/* Colonna operativa principale */}
                <main key={step} className="lg:col-span-8 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-3xl p-5 sm:p-6 space-y-5 shadow-xs cambusa-step-enter">
                    {/* PASSO 1: DOVE ANDIAMO */}
                    {step === 1 && (
                        <div className="space-y-5">
                            <div>
                                <h2 className="text-xl font-black text-gray-900 dark:text-white">Dove andiamo?</h2>
                                <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-300 mt-1">
                                    Imposta attività, branca e giorni. Le strutture del catalogo si collegano solo su tua scelta esplicita.
                                </p>
                            </div>

                            {plan.configurazione.eventoSnapshot && (
                                <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800 p-3.5 flex items-center justify-between gap-3">
                                    <div className="min-w-0">
                                        <p className="text-[11px] font-extrabold text-scout-green-dark dark:text-emerald-300 flex items-center gap-1.5">
                                            <CalendarDays size={14} aria-hidden="true" />
                                            <span>Collegata a evento calendario</span>
                                        </p>
                                        <p className="text-sm font-bold text-gray-900 dark:text-white truncate">
                                            {plan.configurazione.eventoSnapshot.titolo}
                                        </p>
                                        {plan.configurazione.eventoSnapshot.luogo && (
                                            <p className="text-[11px] text-gray-600 dark:text-gray-300">
                                                Nota luogo evento: «{plan.configurazione.eventoSnapshot.luogo}» (nessuna dotazione presunta in automatico)
                                            </p>
                                        )}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setPlan((prev) =>
                                                prev
                                                    ? {
                                                          ...prev,
                                                          eventoId: null,
                                                          configurazione: { ...prev.configurazione, eventoSnapshot: undefined },
                                                      }
                                                    : prev
                                            )
                                        }
                                        className="min-h-[44px] px-3 rounded-xl border border-emerald-300 dark:border-emerald-700 text-xs font-bold text-emerald-900 dark:text-emerald-200 cursor-pointer shrink-0"
                                    >
                                        Scollega
                                    </button>
                                </div>
                            )}

                            <div className="space-y-2">
                                <span className="text-xs font-bold text-gray-700 dark:text-gray-200">Branca</span>
                                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                                    {(['L/C', 'E/G', 'R/S', 'Gruppo', 'CoCa'] as BrancaType[]).map((b) => (
                                        <button
                                            key={b}
                                            type="button"
                                            onClick={() => handleBranchOrActivityChange(b, plan.attivitaTipo)}
                                            aria-pressed={plan.branca === b}
                                            className={cn(
                                                'min-h-[44px] rounded-xl font-extrabold text-xs border transition-colors cursor-pointer',
                                                plan.branca === b
                                                    ? 'bg-scout-green text-white border-scout-green'
                                                    : 'bg-gray-50 dark:bg-gray-900 text-gray-800 dark:text-gray-200 border-gray-200 dark:border-gray-700'
                                            )}
                                        >
                                            {b}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <CookingStylePicker
                                selectedFocus={cookingFocus}
                                onSelectFocus={(focus) => {
                                    setCookingFocus(focus);
                                    if (focus === 'una_pentola') {
                                        updateConfig((c) => ({
                                            ...c,
                                            cucina: { ...c.cucina, tempoMaxMin: c.cucina.tempoMaxMin ?? 35 },
                                        }));
                                    }
                                }}
                            />

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <label className="block space-y-1 sm:col-span-2">
                                    <span className="text-xs font-bold text-gray-700 dark:text-gray-200">Titolo della cambusa</span>
                                    <input
                                        type="text"
                                        value={plan.titolo}
                                        onChange={(e) => setPlan({ ...plan, titolo: e.target.value })}
                                        placeholder="Es. Caccia invernale Santa Giusta"
                                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm font-semibold text-gray-900 dark:text-white"
                                    />
                                </label>

                                <label className="block space-y-1">
                                    <span className="text-xs font-bold text-gray-700 dark:text-gray-200">Tipo attività</span>
                                    <select
                                        value={plan.attivitaTipo}
                                        onChange={(e) => handleBranchOrActivityChange(plan.branca, e.target.value as AttivitaTipo)}
                                        className="w-full min-h-[44px] px-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white"
                                    >
                                        {ATTIVITA_OPTIONS.map((a) => (
                                            <option key={a.id} value={a.id}>
                                                {a.label}
                                            </option>
                                        ))}
                                    </select>
                                </label>

                                {plan.branca === 'E/G' && (
                                    <label className="block space-y-1">
                                        <span className="text-xs font-bold text-gray-700 dark:text-gray-200">Organizzazione cucina E/G</span>
                                        <select
                                            value={plan.configurazione.cookingMode}
                                            onChange={(e) =>
                                                updateConfig((c) => ({
                                                    ...c,
                                                    cookingMode: e.target.value as CambusaPlan['configurazione']['cookingMode'],
                                                }))
                                            }
                                            className="w-full min-h-[44px] px-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white"
                                        >
                                            <option value="squadriglie">Cucina per squadriglie autonome</option>
                                            <option value="centralizzata">Cucina unica centrale (es. San Giorgio)</option>
                                        </select>
                                    </label>
                                )}

                                <label className="block space-y-1">
                                    <span className="text-xs font-bold text-gray-700 dark:text-gray-200">Data inizio</span>
                                    <input
                                        type="date"
                                        value={plan.dataInizio}
                                        onChange={(e) => handleDateRangeChange(e.target.value, plan.dataFine)}
                                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white"
                                    />
                                </label>

                                <label className="block space-y-1">
                                    <span className="text-xs font-bold text-gray-700 dark:text-gray-200">Data fine</span>
                                    <input
                                        type="date"
                                        min={plan.dataInizio}
                                        value={plan.dataFine}
                                        onChange={(e) => handleDateRangeChange(plan.dataInizio, e.target.value)}
                                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white"
                                    />
                                </label>
                            </div>

                            {/* Collegamento esplicito al catalogo Trova un luogo */}
                            <div className="rounded-2xl border border-gray-200 dark:border-gray-700 p-4 space-y-3 bg-gray-50/70 dark:bg-gray-900/40">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                        <p className="text-xs font-extrabold text-gray-800 dark:text-gray-200 flex items-center gap-1.5">
                                            <MapPin size={15} className="text-scout-green" aria-hidden="true" />
                                            <span>Collega una base dal catalogo «Trova un luogo» (opzionale)</span>
                                        </p>
                                        {plan.configurazione.locationSnapshot ? (
                                            <p className="text-xs font-semibold text-scout-green-dark dark:text-emerald-300 mt-0.5">
                                                Collegata: {plan.configurazione.locationSnapshot.name} · verifica comunque la cucina al Passo 4.
                                            </p>
                                        ) : (
                                            <p className="text-[11px] text-gray-500 dark:text-gray-400">
                                                Nessun luogo del catalogo selezionato.
                                            </p>
                                        )}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setShowLocPicker((v) => !v)}
                                        className="min-h-[44px] px-3.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs font-bold text-gray-800 dark:text-gray-200 cursor-pointer"
                                    >
                                        {showLocPicker ? 'Chiudi elenco' : 'Scegli luogo'}
                                    </button>
                                </div>

                                {showLocPicker && (
                                    <div className="space-y-2 pt-1">
                                        <input
                                            type="search"
                                            value={locQuery}
                                            onChange={(e) => setLocQuery(e.target.value)}
                                            placeholder="Cerca base o comune nel catalogo Orme..."
                                            className="w-full min-h-[44px] px-3.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white"
                                        />
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto">
                                            {filteredLocations.map((loc) => (
                                                <button
                                                    key={loc.id}
                                                    type="button"
                                                    onClick={() => {
                                                        setPlan((prev) => (prev ? applyExplicitLocationToPlan(prev, loc) : prev));
                                                        setShowLocPicker(false);
                                                    }}
                                                    className="text-left p-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 hover:border-scout-green min-h-[44px] cursor-pointer"
                                                >
                                                    <p className="text-xs font-bold text-gray-900 dark:text-white truncate">{loc.name}</p>
                                                    <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                                                        {loc.commune} ({loc.province})
                                                    </p>
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* PASSO 2: QUANTI SIAMO A TAVOLA */}
                    {step === 2 && (
                        <div className="space-y-5">
                            <div>
                                <h2 className="text-xl font-black text-gray-900 dark:text-white">Quanti siamo a tavola?</h2>
                                <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-300 mt-1">
                                    Tocca i pulsanti + / − per vedere riempirsi il gruppo. Totale attuale:{' '}
                                    <strong>{overview.personeRiferimento} persone</strong>.
                                </p>
                            </div>

                            <AttendanceCircleStage
                                branca={plan.branca}
                                totalPeople={overview.personeRiferimento}
                                portionsEstimate={overview.porzioniComplessive}
                                groups={attendanceGroups}
                            />

                            {plan.branca === 'L/C' && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <NumericStepper
                                        label="Lupetti / Coccinelle"
                                        value={plan.configurazione.presenze.lc.lupetti}
                                        onChange={(n) =>
                                            updateConfig((c) => ({ ...c, presenze: { ...c.presenze, lc: { ...c.presenze.lc, lupetti: n } } }))
                                        }
                                    />
                                    <NumericStepper
                                        label="Vecchi Lupi / Staff"
                                        value={plan.configurazione.presenze.lc.vecchiLupi}
                                        onChange={(n) =>
                                            updateConfig((c) => ({ ...c, presenze: { ...c.presenze, lc: { ...c.presenze.lc, vecchiLupi: n } } }))
                                        }
                                    />
                                    <NumericStepper
                                        label="R/S in servizio"
                                        value={plan.configurazione.presenze.lc.rsServizio}
                                        onChange={(n) =>
                                            updateConfig((c) => ({ ...c, presenze: { ...c.presenze, lc: { ...c.presenze.lc, rsServizio: n } } }))
                                        }
                                    />
                                    <NumericStepper
                                        label="Cambusieri"
                                        hint="Usa le eccezioni sotto se saltano alcuni pasti"
                                        value={plan.configurazione.presenze.lc.cambusieri}
                                        onChange={(n) =>
                                            updateConfig((c) => ({ ...c, presenze: { ...c.presenze, lc: { ...c.presenze.lc, cambusieri: n } } }))
                                        }
                                    />
                                    <NumericStepper
                                        label="Ospiti / Assistenti"
                                        value={plan.configurazione.presenze.lc.ospiti}
                                        onChange={(n) =>
                                            updateConfig((c) => ({ ...c, presenze: { ...c.presenze, lc: { ...c.presenze.lc, ospiti: n } } }))
                                        }
                                    />
                                </div>
                            )}

                            {plan.branca === 'E/G' && (
                                <div className="space-y-4">
                                    <div className="flex items-center justify-between">
                                        <h3 className="text-sm font-extrabold text-gray-900 dark:text-white">Squadriglie</h3>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                updateConfig((c) => ({
                                                    ...c,
                                                    presenze: {
                                                        ...c.presenze,
                                                        eg: {
                                                            ...c.presenze.eg,
                                                            squadriglie: [
                                                                ...c.presenze.eg.squadriglie,
                                                                {
                                                                    id: `sq_${Date.now()}`,
                                                                    nome: `Squadriglia ${c.presenze.eg.squadriglie.length + 1}`,
                                                                    ragazzi: 7,
                                                                },
                                                            ],
                                                        },
                                                    },
                                                }))
                                            }
                                            className="min-h-[44px] px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-scout-green-dark dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                                        >
                                            <Plus size={15} aria-hidden="true" />
                                            <span>Aggiungi squadriglia</span>
                                        </button>
                                    </div>

                                    <div className="space-y-2.5">
                                        {plan.configurazione.presenze.eg.squadriglie.map((sq, idx) => (
                                            <div
                                                key={sq.id}
                                                className="rounded-2xl border border-gray-200 dark:border-gray-700 p-3 flex flex-wrap items-center justify-between gap-2 bg-gray-50/70 dark:bg-gray-900/40"
                                            >
                                                <input
                                                    type="text"
                                                    value={sq.nome}
                                                    onChange={(e) =>
                                                        updateConfig((c) => ({
                                                            ...c,
                                                            presenze: {
                                                                ...c.presenze,
                                                                eg: {
                                                                    ...c.presenze.eg,
                                                                    squadriglie: c.presenze.eg.squadriglie.map((item, i) =>
                                                                        i === idx ? { ...item, nome: e.target.value } : item
                                                                    ),
                                                                },
                                                            },
                                                        }))
                                                    }
                                                    aria-label={`Nome squadriglia ${idx + 1}`}
                                                    className="flex-1 min-w-[140px] min-h-[44px] px-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm font-bold text-gray-900 dark:text-white"
                                                />
                                                <div className="flex items-center gap-1.5">
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            updateConfig((c) => ({
                                                                ...c,
                                                                presenze: {
                                                                    ...c.presenze,
                                                                    eg: {
                                                                        ...c.presenze.eg,
                                                                        squadriglie: c.presenze.eg.squadriglie.map((item, i) =>
                                                                            i === idx ? { ...item, ragazzi: Math.max(0, item.ragazzi - 1) } : item
                                                                        ),
                                                                    },
                                                                },
                                                            }))
                                                        }
                                                        aria-label={`Riduci ragazzi ${sq.nome}`}
                                                        className="min-w-[44px] min-h-[44px] rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 font-black cursor-pointer"
                                                    >
                                                        −
                                                    </button>
                                                    <input
                                                        type="number"
                                                        min={0}
                                                        max={40}
                                                        value={sq.ragazzi}
                                                        onChange={(e) =>
                                                            updateConfig((c) => ({
                                                                ...c,
                                                                presenze: {
                                                                    ...c.presenze,
                                                                    eg: {
                                                                        ...c.presenze.eg,
                                                                        squadriglie: c.presenze.eg.squadriglie.map((item, i) =>
                                                                            i === idx ? { ...item, ragazzi: Math.max(0, Number(e.target.value) || 0) } : item
                                                                        ),
                                                                    },
                                                                },
                                                            }))
                                                        }
                                                        aria-label={`Posti ${sq.nome}`}
                                                        className="w-16 min-h-[44px] text-center rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 font-bold text-sm text-gray-900 dark:text-white"
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            updateConfig((c) => ({
                                                                ...c,
                                                                presenze: {
                                                                    ...c.presenze,
                                                                    eg: {
                                                                        ...c.presenze.eg,
                                                                        squadriglie: c.presenze.eg.squadriglie.map((item, i) =>
                                                                            i === idx ? { ...item, ragazzi: item.ragazzi + 1 } : item
                                                                        ),
                                                                    },
                                                                },
                                                            }))
                                                        }
                                                        aria-label={`Aumenta ragazzi ${sq.nome}`}
                                                        className="min-w-[44px] min-h-[44px] rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 font-black cursor-pointer"
                                                    >
                                                        +
                                                    </button>
                                                    {plan.configurazione.presenze.eg.squadriglie.length > 1 && (
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                updateConfig((c) => ({
                                                                    ...c,
                                                                    presenze: {
                                                                        ...c.presenze,
                                                                        eg: {
                                                                            ...c.presenze.eg,
                                                                            squadriglie: c.presenze.eg.squadriglie.filter((_, i) => i !== idx),
                                                                        },
                                                                    },
                                                                }))
                                                            }
                                                            aria-label={`Elimina ${sq.nome}`}
                                                            className="min-w-[44px] min-h-[44px] rounded-xl text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center justify-center cursor-pointer"
                                                        >
                                                            <Trash2 size={15} />
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        ))}
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <NumericStepper
                                            label="Di cui Alta Squadriglia"
                                            hint="Sottoinsieme già contato sopra: non raddoppiato nei totali"
                                            value={plan.configurazione.presenze.eg.altaSquadrigliaSubsetCount}
                                            onChange={(n) =>
                                                updateConfig((c) => ({
                                                    ...c,
                                                    presenze: { ...c.presenze, eg: { ...c.presenze.eg, altaSquadrigliaSubsetCount: n } },
                                                }))
                                            }
                                        />
                                        <NumericStepper
                                            label="Staff Reparto"
                                            value={plan.configurazione.presenze.eg.staff}
                                            onChange={(n) =>
                                                updateConfig((c) => ({
                                                    ...c,
                                                    presenze: { ...c.presenze, eg: { ...c.presenze.eg, staff: n } },
                                                }))
                                            }
                                        />
                                        <NumericStepper
                                            label="Cambusieri"
                                            value={plan.configurazione.presenze.eg.cambusieri}
                                            onChange={(n) =>
                                                updateConfig((c) => ({
                                                    ...c,
                                                    presenze: { ...c.presenze, eg: { ...c.presenze.eg, cambusieri: n } },
                                                }))
                                            }
                                        />
                                        <NumericStepper
                                            label="Ospiti"
                                            value={plan.configurazione.presenze.eg.ospiti}
                                            onChange={(n) =>
                                                updateConfig((c) => ({
                                                    ...c,
                                                    presenze: { ...c.presenze, eg: { ...c.presenze.eg, ospiti: n } },
                                                }))
                                            }
                                        />
                                    </div>
                                </div>
                            )}

                            {plan.branca === 'R/S' && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <NumericStepper
                                        label="Rover e Scolte"
                                        value={plan.configurazione.presenze.rs.rs}
                                        onChange={(n) =>
                                            updateConfig((c) => ({
                                                ...c,
                                                presenze: {
                                                    ...c.presenze,
                                                    rs: {
                                                        ...c.presenze.rs,
                                                        rs: n,
                                                        portatoriSelezionati: n + c.presenze.rs.capi + c.presenze.rs.ospiti,
                                                    },
                                                },
                                            }))
                                        }
                                    />
                                    <NumericStepper
                                        label="Capi Clan / Staff"
                                        value={plan.configurazione.presenze.rs.capi}
                                        onChange={(n) =>
                                            updateConfig((c) => ({
                                                ...c,
                                                presenze: {
                                                    ...c.presenze,
                                                    rs: {
                                                        ...c.presenze.rs,
                                                        capi: n,
                                                        portatoriSelezionati: c.presenze.rs.rs + n + c.presenze.rs.ospiti,
                                                    },
                                                },
                                            }))
                                        }
                                    />
                                    <NumericStepper
                                        label="Ospiti"
                                        value={plan.configurazione.presenze.rs.ospiti}
                                        onChange={(n) =>
                                            updateConfig((c) => ({
                                                ...c,
                                                presenze: {
                                                    ...c.presenze,
                                                    rs: {
                                                        ...c.presenze.rs,
                                                        ospiti: n,
                                                        portatoriSelezionati: c.presenze.rs.rs + c.presenze.rs.capi + n,
                                                    },
                                                },
                                            }))
                                        }
                                    />
                                    <NumericStepper
                                        label="Portatori nello zaino"
                                        hint="Usato per dividere il peso medio nello zaino di route"
                                        value={plan.configurazione.presenze.rs.portatoriSelezionati}
                                        onChange={(n) =>
                                            updateConfig((c) => ({
                                                ...c,
                                                presenze: { ...c.presenze, rs: { ...c.presenze.rs, portatoriSelezionati: n } },
                                            }))
                                        }
                                    />
                                </div>
                            )}

                            {(plan.branca === 'Gruppo' || plan.branca === 'CoCa') && (
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    <NumericStepper
                                        label="Partecipanti"
                                        value={plan.configurazione.presenze.generic.partecipanti}
                                        onChange={(n) =>
                                            updateConfig((c) => ({
                                                ...c,
                                                presenze: { ...c.presenze, generic: { ...c.presenze.generic, partecipanti: n } },
                                            }))
                                        }
                                    />
                                    <NumericStepper
                                        label="Capi / Staff"
                                        value={plan.configurazione.presenze.generic.capi}
                                        onChange={(n) =>
                                            updateConfig((c) => ({
                                                ...c,
                                                presenze: { ...c.presenze, generic: { ...c.presenze.generic, capi: n } },
                                            }))
                                        }
                                    />
                                    <NumericStepper
                                        label="Ospiti"
                                        value={plan.configurazione.presenze.generic.ospiti}
                                        onChange={(n) =>
                                            updateConfig((c) => ({
                                                ...c,
                                                presenze: { ...c.presenze, generic: { ...c.presenze.generic, ospiti: n } },
                                            }))
                                        }
                                    />
                                </div>
                            )}

                            {/* Personalizza: Eccezioni per singolo pasto */}
                            <div className="border-t border-gray-100 dark:border-gray-700 pt-3">
                                <button
                                    type="button"
                                    onClick={() => setShowCustomStep2((v) => !v)}
                                    className="min-h-[44px] text-xs font-extrabold text-scout-green-dark dark:text-emerald-300 inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                    {showCustomStep2 ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                                    <span>Personalizza · Chi salta un pasto, arriva dopo o parte prima ({plan.configurazione.eccezioni.length})</span>
                                </button>

                                {showCustomStep2 && (
                                    <div className="mt-3 space-y-3">
                                        {plan.configurazione.eccezioni.map((ex, idx) => (
                                            <div key={ex.id} className="rounded-2xl border border-gray-200 dark:border-gray-700 p-3 flex flex-wrap items-center gap-2 bg-gray-50 dark:bg-gray-900/50">
                                                <select
                                                    value={ex.tipo}
                                                    onChange={(e) =>
                                                        updateConfig((c) => ({
                                                            ...c,
                                                            eccezioni: c.eccezioni.map((it, i) =>
                                                                i === idx ? { ...it, tipo: e.target.value as 'salta_pasto' | 'arriva_dopo' | 'parte_prima' } : it
                                                            ),
                                                        }))
                                                    }
                                                    className="min-h-[44px] px-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs font-bold"
                                                >
                                                    <option value="salta_pasto">Salta singolo pasto</option>
                                                    <option value="arriva_dopo">Arriva dopo</option>
                                                    <option value="parte_prima">Parte prima</option>
                                                </select>
                                                <input
                                                    type="number"
                                                    min={1}
                                                    max={99}
                                                    value={ex.count}
                                                    onChange={(e) =>
                                                        updateConfig((c) => ({
                                                            ...c,
                                                            eccezioni: c.eccezioni.map((it, i) =>
                                                                i === idx ? { ...it, count: Math.max(1, Number(e.target.value) || 1) } : it
                                                            ),
                                                        }))
                                                    }
                                                    aria-label="Numero persone eccezione"
                                                    className="w-16 min-h-[44px] px-2 text-center rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs font-bold"
                                                />
                                                <select
                                                    value={ex.singleDate || ex.fromDate || plan.dataInizio}
                                                    onChange={(e) =>
                                                        updateConfig((c) => ({
                                                            ...c,
                                                            eccezioni: c.eccezioni.map((it, i) =>
                                                                i === idx ? { ...it, singleDate: e.target.value, fromDate: e.target.value, toDate: e.target.value } : it
                                                            ),
                                                        }))
                                                    }
                                                    className="min-h-[44px] px-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs"
                                                >
                                                    {dates.map((d) => (
                                                        <option key={d} value={d}>
                                                            {formatCompactDateIt(d)}
                                                        </option>
                                                    ))}
                                                </select>
                                                <select
                                                    value={ex.singleMeal || ex.fromMeal || 'cena'}
                                                    onChange={(e) =>
                                                        updateConfig((c) => ({
                                                            ...c,
                                                            eccezioni: c.eccezioni.map((it, i) =>
                                                                i === idx ? { ...it, singleMeal: e.target.value as MealType, fromMeal: e.target.value as MealType, toMeal: e.target.value as MealType } : it
                                                            ),
                                                        }))
                                                    }
                                                    className="min-h-[44px] px-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs"
                                                >
                                                    {(['colazione', 'spuntino', 'pranzo', 'merenda', 'cena'] as MealType[]).map((m) => (
                                                        <option key={m} value={m}>
                                                            {MEAL_LABELS[m]}
                                                        </option>
                                                    ))}
                                                </select>
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        updateConfig((c) => ({
                                                            ...c,
                                                            eccezioni: c.eccezioni.filter((it) => it.id !== ex.id),
                                                        }))
                                                    }
                                                    aria-label="Rimuovi eccezione"
                                                    className="min-w-[44px] min-h-[44px] rounded-xl text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center justify-center cursor-pointer ml-auto"
                                                >
                                                    <Trash2 size={15} />
                                                </button>
                                            </div>
                                        ))}

                                        <button
                                            type="button"
                                            onClick={() =>
                                                updateConfig((c) => ({
                                                    ...c,
                                                    eccezioni: [
                                                        ...c.eccezioni,
                                                        {
                                                            id: crypto.randomUUID(),
                                                            count: 1,
                                                            tipo: 'salta_pasto',
                                                            singleDate: plan.dataInizio,
                                                            singleMeal: 'cena',
                                                        },
                                                    ],
                                                }))
                                            }
                                            className="min-h-[44px] px-3.5 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                                        >
                                            <Plus size={14} aria-hidden="true" />
                                            <span>Aggiungi eccezione presenza</span>
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* PASSO 3: A QUALI PASTI PENSIAMO NOI */}
                    {step === 3 && (
                        <div ref={step3TopRef} className="space-y-5 scroll-mt-24">
                            <div>
                                <h2 className="text-xl font-black text-gray-900 dark:text-white">A quali pasti pensiamo noi?</h2>
                                <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-300 mt-1">
                                    Scorri un giorno alla volta fino all’ultimo: scegli direttamente su ogni pasto se cucinate voi, fate pranzo al sacco o lo portano da casa.
                                </p>
                            </div>

                            <MealPlatesSelector
                                branca={plan.branca}
                                dates={dates}
                                activeDayIdx={safeDayIdx}
                                reviewedDayIndices={reviewedDayIndices}
                                onSelectDay={(idx) => selectStep3Day(idx)}
                                allSlots={plan.configurazione.pasti}
                                personeRiferimento={overview.personeRiferimento}
                                mealLabels={MEAL_LABELS}
                                activities={plan.configurazione.attivitaProgrammate || []}
                                onAddActivity={handleAddFieldActivity}
                                onRemoveActivity={handleRemoveFieldActivity}
                                lockedSpecialitaBySlotId={lockedSpecialitaBySlotId}
                                onOpenSpecialitaForSlot={(slot) => setSpecialitaTargetSlot(slot)}
                                onClearSpecialitaForSlot={handleClearSpecialita}
                                onChangeSource={(slotId: string, source: MealSource) =>
                                    updateConfig((c) => ({
                                        ...c,
                                        pasti: c.pasti.map((s) => (s.id === slotId ? { ...s, source } : s)),
                                    }))
                                }
                                onChangePartialExternal={(slotId, externalCount) =>
                                    updateConfig((c) => ({
                                        ...c,
                                        pasti: c.pasti.map((s) =>
                                            s.id === slotId ? { ...s, partialExternalCount: externalCount } : s
                                        ),
                                    }))
                                }
                                onApplyDayPreset={(targetDate, preset) =>
                                    updateConfig((c) => ({
                                        ...c,
                                        pasti: c.pasti.map((s) => {
                                            if (s.date !== targetDate) return s;
                                            if (preset === 'tutti_5') {
                                                return { ...s, source: 'cucina_noi' };
                                            }
                                            return {
                                                ...s,
                                                source:
                                                    s.meal === 'colazione' || s.meal === 'pranzo' || s.meal === 'cena'
                                                        ? 'cucina_noi'
                                                        : 'nessun_pasto',
                                            };
                                        }),
                                    }))
                                }
                                onCopyToCentralDays={(sourceDate, jumpToLastDay) => {
                                    if (dates.length < 3) return;
                                    const centralDates = new Set(dates.slice(1, dates.length - 1));
                                    updateConfig((c) => {
                                        const templateByMeal = new Map(
                                            c.pasti.filter((s) => s.date === sourceDate).map((s) => [s.meal, s.source])
                                        );
                                        return {
                                            ...c,
                                            pasti: c.pasti.map((s) =>
                                                centralDates.has(s.date) && templateByMeal.has(s.meal)
                                                    ? { ...s, source: templateByMeal.get(s.meal)! }
                                                    : s
                                            ),
                                        };
                                    });
                                    const allCentralIdx = dates
                                        .map((_, idx) => idx)
                                        .filter((idx) => idx > 0 && idx < dates.length - 1);
                                    setReviewedDayIndices((prev) => Array.from(new Set([...prev, ...allCentralIdx])));
                                    if (jumpToLastDay) {
                                        selectStep3Day(dates.length - 1);
                                    }
                                }}
                            />

                            {/* Portate preimpostate per Pranzi e Cene cucinati */}
                            <div className="rounded-2xl border border-amber-200/80 dark:border-amber-900/50 bg-[#FAF8F4] dark:bg-gray-900/50 p-3.5 space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-xs font-black text-gray-900 dark:text-white">
                                        Portate automatiche per Pranzi e Cene cucinati
                                    </span>
                                    <span className="text-[11px] font-semibold text-gray-500 dark:text-gray-400">
                                        Sempre modificabili una per una nel menu
                                    </span>
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                    {COURSE_ROLE_ORDER.map((role) => {
                                        const activeRoles: MealCourseRole[] =
                                            plan.configurazione.defaultMainCourses &&
                                            plan.configurazione.defaultMainCourses.length > 0
                                                ? plan.configurazione.defaultMainCourses
                                                : ['primo', 'contorno'];
                                        const isOn = activeRoles.includes(role);
                                        return (
                                            <button
                                                key={role}
                                                type="button"
                                                onClick={() => {
                                                    const next = isOn
                                                        ? activeRoles.length > 1
                                                            ? activeRoles.filter((r) => r !== role)
                                                            : activeRoles
                                                        : [...activeRoles, role];
                                                    updateConfig((c) => ({ ...c, defaultMainCourses: next }));
                                                }}
                                                aria-pressed={isOn}
                                                className={cn(
                                                    'min-h-[38px] px-3 rounded-xl text-xs font-extrabold border transition-colors inline-flex items-center gap-1.5 cursor-pointer',
                                                    isOn
                                                        ? 'bg-scout-green text-white border-scout-green'
                                                        : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border-gray-200 dark:border-gray-700'
                                                )}
                                            >
                                                {isOn && <Check size={13} strokeWidth={3} aria-hidden="true" />}
                                                <span>{COURSE_ROLE_META[role].shortLabel}</span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>
                    )}

                    {/* PASSO 4: CON COSA CUCINIAMO */}
                    {step === 4 && (
                        <div className="space-y-5">
                            <div>
                                <h2 className="text-xl font-black text-gray-900 dark:text-white">Con cosa cuciniamo?</h2>
                                <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-300 mt-1">
                                    Escludiamo in automatico i piatti incompatibili con fuochi, acqua, divieti o frigo assente.
                                </p>
                            </div>

                            {plan.configurazione.cucina.inventarioLinks.length > 0 && (
                                <div className="rounded-2xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 p-4 space-y-2.5">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <p className="text-xs font-extrabold text-sky-900 dark:text-sky-200 flex items-center gap-1.5">
                                            <PackageCheck size={16} aria-hidden="true" />
                                            <span>Suggerimenti dall’Inventario evento</span>
                                        </p>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                updateConfig((c) => {
                                                    const confirmed = new Set(c.cucina.attrezziConfermati);
                                                    for (const l of c.cucina.inventarioLinks) {
                                                        if (l.mappedEquipment) confirmed.add(l.mappedEquipment);
                                                    }
                                                    return {
                                                        ...c,
                                                        cucina: {
                                                            ...c.cucina,
                                                            attrezziConfermati: Array.from(confirmed),
                                                            hasFrigo: c.cucina.inventarioLinks.some((l) => l.mappedEquipment === 'frigo_portatile')
                                                                ? true
                                                                : c.cucina.hasFrigo,
                                                        },
                                                    };
                                                });
                                            }}
                                            className="min-h-[44px] px-3.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-bold cursor-pointer"
                                        >
                                            Conferma attrezzature compatibili
                                        </button>
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                        {plan.configurazione.cucina.inventarioLinks.map((link) => (
                                            <span
                                                key={link.attrezzoId}
                                                className={cn(
                                                    'px-2.5 py-1 rounded-lg text-xs font-bold border',
                                                    link.requiresConfirmation
                                                        ? 'bg-amber-100 text-amber-900 border-amber-300'
                                                        : 'bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-200 border-gray-200 dark:border-gray-700'
                                                )}
                                            >
                                                {link.nome} ×{link.quantita}
                                                {link.requiresConfirmation ? ' · Da verificare' : ''}
                                            </span>
                                        ))}
                                    </div>
                                </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                {(
                                    [
                                        { id: 'casa_attrezzata', label: 'Casa attrezzata' },
                                        { id: 'cucina_campo', label: 'Cucina da campo' },
                                        { id: 'angoli_squadriglia', label: 'Angoli squadriglia' },
                                        { id: 'fornellino', label: 'Fornellino da route' },
                                        { id: 'senza_cottura', label: 'Senza cottura / pronti' },
                                    ] as Array<{ id: KitchenProfile; label: string }>
                                ).map((kp) => (
                                    <button
                                        key={kp.id}
                                        type="button"
                                        onClick={() =>
                                            updateConfig((c) => ({
                                                ...c,
                                                cucina: { ...c.cucina, profile: kp.id },
                                            }))
                                        }
                                        aria-pressed={plan.configurazione.cucina.profile === kp.id}
                                        className={cn(
                                            'min-h-[44px] px-3 rounded-xl text-xs font-bold border cursor-pointer',
                                            plan.configurazione.cucina.profile === kp.id
                                                ? 'bg-scout-green text-white border-scout-green'
                                                : 'bg-gray-50 dark:bg-gray-900 text-gray-800 dark:text-gray-200 border-gray-200 dark:border-gray-700'
                                        )}
                                    >
                                        {kp.label}
                                    </button>
                                ))}
                            </div>

                            <KitchenScene
                                profile={plan.configurazione.cucina.profile}
                                fuochiCount={plan.configurazione.cucina.fuochiCount}
                                hasFrigo={plan.configurazione.cucina.hasFrigo === true}
                                hasAcquaPotabile={plan.configurazione.cucina.hasAcquaPotabile === true}
                                divietoFuochi={plan.configurazione.cucina.divietoFuochi}
                                attrezziConfermati={plan.configurazione.cucina.attrezziConfermati}
                                onToggleEquipment={handleToggleKitchenEquipment}
                                onToggleFrigo={() =>
                                    updateConfig((c) => ({
                                        ...c,
                                        cucina: { ...c.cucina, hasFrigo: !(c.cucina.hasFrigo === true) },
                                    }))
                                }
                                onToggleAcqua={() =>
                                    updateConfig((c) => ({
                                        ...c,
                                        cucina: { ...c.cucina, hasAcquaPotabile: !(c.cucina.hasAcquaPotabile === true) },
                                    }))
                                }
                                onToggleDivietoFuochi={() =>
                                    updateConfig((c) => ({
                                        ...c,
                                        cucina: { ...c.cucina, divietoFuochi: !c.cucina.divietoFuochi },
                                    }))
                                }
                                onAdjustFuochi={(next) =>
                                    updateConfig((c) => ({
                                        ...c,
                                        cucina: { ...c.cucina, fuochiCount: next },
                                    }))
                                }
                            />

                            {plan.configurazione.cucina.hasFrigo !== true && (
                                <p className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3.5 py-2.5 text-xs font-bold text-amber-900 dark:text-amber-200">
                                    Frigo assente o non confermato: il planner esclude ingredienti che richiedono catena del freddo.
                                </p>
                            )}

                            {/* Tappe R/S se Route */}
                            {plan.configurazione.cookingMode === 'tappe_route' && (
                                <div className="space-y-3 border-t border-gray-100 dark:border-gray-700 pt-4">
                                    <h3 className="text-sm font-extrabold text-gray-900 dark:text-white">Tappe e rifornimenti della route</h3>
                                    {plan.configurazione.tappe.map((tp, idx) => (
                                        <div key={tp.id} className="rounded-2xl border border-gray-200 dark:border-gray-700 p-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-gray-50 dark:bg-gray-900/40">
                                            <input
                                                type="text"
                                                value={tp.titolo}
                                                onChange={(e) =>
                                                    updateConfig((c) => ({
                                                        ...c,
                                                        tappe: c.tappe.map((item, i) =>
                                                            i === idx ? { ...item, titolo: e.target.value } : item
                                                        ),
                                                    }))
                                                }
                                                aria-label={`Nome tappa ${idx + 1}`}
                                                className="min-h-[44px] px-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs font-bold"
                                            />
                                            <select
                                                value={tp.acquaPotabile}
                                                onChange={(e) =>
                                                    updateConfig((c) => ({
                                                        ...c,
                                                        tappe: c.tappe.map((item, i) =>
                                                            i === idx ? { ...item, acquaPotabile: e.target.value as 'confermata' | 'incerta' | 'assente' } : item
                                                        ),
                                                    }))
                                                }
                                                className="min-h-[44px] px-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs"
                                            >
                                                <option value="confermata">Acqua potabile certa</option>
                                                <option value="incerta">Acqua incerta in tappa</option>
                                                <option value="assente">Senza fontana (solo pronto/secco)</option>
                                            </select>
                                            <label className="inline-flex items-center gap-2 min-h-[44px] px-3 rounded-xl bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-600 text-xs font-bold">
                                                <input
                                                    type="checkbox"
                                                    checked={tp.divietoFuochi}
                                                    onChange={(e) =>
                                                        updateConfig((c) => ({
                                                            ...c,
                                                            tappe: c.tappe.map((item, i) =>
                                                                i === idx ? { ...item, divietoFuochi: e.target.checked } : item
                                                            ),
                                                        }))
                                                    }
                                                    className="w-4 h-4 accent-scout-green"
                                                />
                                                Divieto fuochi in tappa
                                            </label>
                                        </div>
                                    ))}
                                </div>
                            )}

                            <div className="border-t border-gray-100 dark:border-gray-700 pt-3">
                                <button
                                    type="button"
                                    onClick={() => setShowCustomStep4((v) => !v)}
                                    className="min-h-[44px] text-xs font-extrabold text-scout-green-dark dark:text-emerald-300 inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                    {showCustomStep4 ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                                    <span>Personalizza · Capienza pentola e tempo massimo</span>
                                </button>
                                {showCustomStep4 && (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                                        <label className="block space-y-1">
                                            <span className="text-xs font-bold text-gray-700 dark:text-gray-200">
                                                Capienza pentola grande (porzioni per cotta)
                                            </span>
                                            <input
                                                type="number"
                                                min={5}
                                                max={150}
                                                value={plan.configurazione.cucina.capienzaPentolaPorzioni ?? ''}
                                                onChange={(e) =>
                                                    updateConfig((c) => ({
                                                        ...c,
                                                        cucina: {
                                                            ...c.cucina,
                                                            capienzaPentolaPorzioni: e.target.value ? Number(e.target.value) : null,
                                                        },
                                                    }))
                                                }
                                                placeholder="Es. 30"
                                                className="w-full min-h-[44px] px-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm"
                                            />
                                        </label>
                                        <label className="block space-y-1">
                                            <span className="text-xs font-bold text-gray-700 dark:text-gray-200">
                                                Tempo massimo ai fornelli (minuti)
                                            </span>
                                            <input
                                                type="number"
                                                min={10}
                                                max={180}
                                                value={plan.configurazione.cucina.tempoMaxMin ?? ''}
                                                onChange={(e) =>
                                                    updateConfig((c) => ({
                                                        ...c,
                                                        cucina: {
                                                            ...c.cucina,
                                                            tempoMaxMin: e.target.value ? Number(e.target.value) : null,
                                                        },
                                                    }))
                                                }
                                                placeholder="Es. 45"
                                                className="w-full min-h-[44px] px-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm"
                                            />
                                        </label>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* PASSO 5: ESIGENZE ALIMENTARI RISERVATE */}
                    {step === 5 && (
                        <div className="space-y-5">
                            <div>
                                <h2 className="text-xl font-black text-gray-900 dark:text-white">
                                    Cosa dobbiamo tenere fuori dal menu?
                                </h2>
                                <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-300 mt-1">
                                    Inserisci solo numeri anonimi (mai nomi di ragazzi o diagnosi). Condivise con la Comunità Capi attiva del gruppo.
                                </p>
                            </div>

                            <div className="rounded-3xl overflow-hidden border border-emerald-200/80 dark:border-emerald-900/50 bg-[#FAF8F4] shadow-2xs">
                                <img
                                    src="/images/cambusa/table-esigenze.jpg"
                                    alt="Tavolata scout con piatti separati e ingredienti genuini"
                                    className="w-full h-36 sm:h-44 object-cover"
                                />
                            </div>

                            {/* Conferma staff */}
                            <div className="rounded-2xl border border-gray-200 dark:border-gray-700 p-4 flex flex-wrap items-center justify-between gap-3 bg-gray-50 dark:bg-gray-900/40">
                                <div className="space-y-0.5">
                                    <p className="text-xs font-extrabold text-gray-900 dark:text-white flex items-center gap-1.5">
                                        <ShieldCheck size={16} className="text-scout-green" aria-hidden="true" />
                                        <span>Verifica allergie ed esigenze con lo staff</span>
                                    </p>
                                    <p className="text-[11px] text-gray-600 dark:text-gray-300">
                                        Finché non confermi, il piano rimane contrassegnato «Da verificare con lo staff».
                                    </p>
                                </div>
                                <div className="flex gap-2">
                                    {(['da_verificare', 'confermata'] as const).map((st) => (
                                        <button
                                            key={st}
                                            type="button"
                                            onClick={() =>
                                                setPlan((prev) =>
                                                    prev
                                                        ? {
                                                              ...prev,
                                                              vincoliRiservati: {
                                                                  ...prev.vincoliRiservati,
                                                                  verificaStaffStato: st,
                                                                  verificaStaffAt: st === 'confermata' ? new Date().toISOString() : null,
                                                                  verificaStaffBy: st === 'confermata' ? currentUserId : null,
                                                              },
                                                          }
                                                        : prev
                                                )
                                            }
                                            className={cn(
                                                'min-h-[44px] px-3.5 rounded-xl text-xs font-bold border cursor-pointer',
                                                plan.vincoliRiservati.verificaStaffStato === st
                                                    ? st === 'confermata'
                                                        ? 'bg-scout-green text-white border-scout-green'
                                                        : 'bg-amber-600 text-white border-amber-600'
                                                    : 'bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-200 border-gray-200 dark:border-gray-700'
                                            )}
                                        >
                                            {st === 'confermata' ? 'Verificato con lo staff' : 'Da verificare'}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Pulsanti rapidi aggiunta allergeni / scelte */}
                            <div className="space-y-3">
                                <p className="text-xs font-bold text-gray-700 dark:text-gray-200">
                                    Allergeni obbligatori (escludono anche tracce / avvertono per verifica etichetta):
                                </p>
                                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                                    {ALLERGEN_LIST.map((alg) => (
                                        <button
                                            key={alg}
                                            type="button"
                                            onClick={() =>
                                                addConstraint({
                                                    severity: 'obbligatoria',
                                                    label: `Senza ${formatAllergenLabel(alg).toLowerCase()}`,
                                                    allergenIds: [alg],
                                                    excludedIngredientIds: [],
                                                    count: 1,
                                                    requiresSeparatePrep: alg !== 'lattosio',
                                                })
                                            }
                                            className="min-h-[44px] px-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 hover:border-red-400 text-xs font-bold text-gray-800 dark:text-gray-200 cursor-pointer text-left"
                                        >
                                            + {formatAllergenLabel(alg)}
                                        </button>
                                    ))}
                                </div>

                                <p className="text-xs font-bold text-gray-700 dark:text-gray-200 pt-1">
                                    Scelte alimentari / etiche / religiose o preferenze:
                                </p>
                                <div className="flex flex-wrap gap-2">
                                    <button
                                        type="button"
                                        onClick={() =>
                                            addConstraint({
                                                severity: 'scelta',
                                                label: 'Vegetariano',
                                                allergenIds: [],
                                                excludedIngredientIds: [],
                                                dietFlag: 'vegetariano',
                                                count: 1,
                                                requiresSeparatePrep: false,
                                            })
                                        }
                                        className="min-h-[44px] px-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-emerald-50/70 dark:bg-emerald-950/30 text-xs font-bold cursor-pointer"
                                    >
                                        + Vegetariano
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            addConstraint({
                                                severity: 'scelta',
                                                label: 'Senza maiale',
                                                allergenIds: [],
                                                excludedIngredientIds: [],
                                                dietFlag: 'no_maiale',
                                                count: 1,
                                                requiresSeparatePrep: false,
                                            })
                                        }
                                        className="min-h-[44px] px-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-sky-50/70 dark:bg-sky-950/30 text-xs font-bold cursor-pointer"
                                    >
                                        + Senza maiale
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            addConstraint({
                                                severity: 'preferenza',
                                                label: 'Preferenza senza uovo',
                                                allergenIds: ['uova'],
                                                excludedIngredientIds: [],
                                                count: 1,
                                                requiresSeparatePrep: false,
                                            })
                                        }
                                        className="min-h-[44px] px-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 text-xs font-bold cursor-pointer"
                                    >
                                        + Preferenza semplice
                                    </button>
                                </div>
                            </div>

                            {/* Elenco vincoli attivi */}
                            {plan.vincoliRiservati.vincoli.length > 0 && (
                                <div className="space-y-2.5">
                                    {plan.vincoliRiservati.vincoli.map((v) => (
                                        <div
                                            key={v.id}
                                            className="rounded-2xl border border-gray-200 dark:border-gray-700 p-3 flex flex-wrap items-center gap-2.5 bg-white dark:bg-gray-900/50"
                                        >
                                            <select
                                                value={v.severity}
                                                onChange={(e) =>
                                                    setPlan((prev) =>
                                                        prev
                                                            ? {
                                                                  ...prev,
                                                                  vincoliRiservati: {
                                                                      ...prev.vincoliRiservati,
                                                                      vincoli: prev.vincoliRiservati.vincoli.map((x) =>
                                                                          x.id === v.id ? { ...x, severity: e.target.value as ConstraintSeverity } : x
                                                                      ),
                                                                  },
                                                              }
                                                            : prev
                                                    )
                                                }
                                                className="min-h-[44px] px-2.5 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-extrabold"
                                            >
                                                <option value="obbligatoria">Obbligatorio</option>
                                                <option value="scelta">Scelta</option>
                                                <option value="preferenza">Preferenza</option>
                                            </select>

                                            <span className="text-sm font-bold text-gray-900 dark:text-white flex-1 min-w-[120px]">
                                                {v.label}
                                            </span>

                                            <label className="inline-flex items-center gap-1.5 text-xs font-bold">
                                                <span>Persone:</span>
                                                <input
                                                    type="number"
                                                    min={1}
                                                    max={overview.personeRiferimento}
                                                    value={v.count}
                                                    onChange={(e) =>
                                                        setPlan((prev) =>
                                                            prev
                                                                ? {
                                                                      ...prev,
                                                                      vincoliRiservati: {
                                                                          ...prev.vincoliRiservati,
                                                                          vincoli: prev.vincoliRiservati.vincoli.map((x) =>
                                                                              x.id === v.id ? { ...x, count: Math.max(1, Number(e.target.value) || 1) } : x
                                                                          ),
                                                                      },
                                                                  }
                                                                : prev
                                                        )
                                                    }
                                                    className="w-16 min-h-[40px] text-center rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900"
                                                />
                                            </label>

                                            <label className="inline-flex items-center gap-1.5 text-xs font-semibold">
                                                <input
                                                    type="checkbox"
                                                    checked={v.requiresSeparatePrep}
                                                    onChange={(e) =>
                                                        setPlan((prev) =>
                                                            prev
                                                                ? {
                                                                      ...prev,
                                                                      vincoliRiservati: {
                                                                          ...prev.vincoliRiservati,
                                                                          vincoli: prev.vincoliRiservati.vincoli.map((x) =>
                                                                              x.id === v.id ? { ...x, requiresSeparatePrep: e.target.checked } : x
                                                                          ),
                                                                      },
                                                                  }
                                                                : prev
                                                        )
                                                    }
                                                    className="w-4 h-4 accent-scout-green"
                                                />
                                                Preparazione separata
                                            </label>

                                            <button
                                                type="button"
                                                onClick={() => removeConstraint(v.id)}
                                                aria-label={`Rimuovi ${v.label}`}
                                                className="min-w-[44px] min-h-[44px] rounded-xl text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center justify-center cursor-pointer"
                                            >
                                                <Trash2 size={15} />
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {/* Avviso sovrapposizioni per evitare doppia sottrazione */}
                            {previewLots && previewLots.needsOverlapClarification && (
                                <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-4 space-y-2.5">
                                    <p className="text-xs font-extrabold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                                        <AlertTriangle size={16} aria-hidden="true" />
                                        <span>Chiarisci se questi vincoli riguardano persone diverse o la stessa persona</span>
                                    </p>
                                    <p className="text-xs text-amber-800 dark:text-amber-300">{previewLots.overlapWarning}</p>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setPlan((prev) => {
                                                if (!prev || prev.vincoliRiservati.vincoli.length < 2) return prev;
                                                const [first, second] = prev.vincoliRiservati.vincoli;
                                                return {
                                                    ...prev,
                                                    vincoliRiservati: {
                                                        ...prev.vincoliRiservati,
                                                        sovrapposizioni: [
                                                            ...prev.vincoliRiservati.sovrapposizioni,
                                                            {
                                                                id: crypto.randomUUID(),
                                                                count: 1,
                                                                requirementIds: [first.id, second.id],
                                                                confirmed: true,
                                                            },
                                                        ],
                                                    },
                                                };
                                            })
                                        }
                                        className="min-h-[44px] px-3.5 rounded-xl bg-amber-600 text-white text-xs font-bold cursor-pointer"
                                    >
                                        Segna 1 persona con entrambi i vincoli
                                    </button>
                                </div>
                            )}
                        </div>
                    )}

                    {/* PASSO 6: QUANDO E DOVE FACCIAMO LA SPESA */}
                    {step === 6 && (
                        <div className="space-y-5">
                            <div>
                                <h2 className="text-xl font-black text-gray-900 dark:text-white">
                                    Quando e dove facciamo la spesa?
                                </h2>
                                <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-300 mt-1">
                                    Organizza finestre di acquisto, eventuali avanzi in dispensa, budget indicativo e chi va a comprare.
                                </p>
                            </div>

                            {plan.branca === 'E/G' && plan.configurazione.cookingMode === 'squadriglie' && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        onClick={() => updateConfig((c) => ({ ...c, purchasingMode: 'unica' }))}
                                        className={cn(
                                            'min-h-[44px] px-3.5 rounded-xl text-xs font-bold border cursor-pointer text-left',
                                            plan.configurazione.purchasingMode === 'unica'
                                                ? 'bg-scout-green text-white border-scout-green'
                                                : 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700'
                                        )}
                                    >
                                        Spesa unica di reparto (con distinta consegna per squadriglia)
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => updateConfig((c) => ({ ...c, purchasingMode: 'per_unita' }))}
                                        className={cn(
                                            'min-h-[44px] px-3.5 rounded-xl text-xs font-bold border cursor-pointer text-left',
                                            plan.configurazione.purchasingMode === 'per_unita'
                                                ? 'bg-scout-green text-white border-scout-green'
                                                : 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700'
                                        )}
                                    >
                                        Spese separate per singola squadriglia
                                    </button>
                                </div>
                            )}

                            {/* Negozi e Finestre spesa */}
                            <StoreTilePicker
                                selectedStores={plan.configurazione.negozi}
                                onToggleStore={togglePresetStore}
                            />

                            <ShoppingSackCalendar
                                finestre={plan.configurazione.finestreSpesa}
                                onAddWindow={() =>
                                    updateConfig((c) => ({
                                        ...c,
                                        finestreSpesa: [
                                            ...c.finestreSpesa,
                                            {
                                                id: `win_${Date.now()}`,
                                                label: `Rifornimento ${c.finestreSpesa.length + 1}`,
                                                date: plan.dataFine,
                                                beforeDate: plan.dataFine,
                                                beforeMeal: 'pranzo',
                                                isPartenza: false,
                                                negozioIds: [c.negozi[0]?.id || 'store_decido_dopo'],
                                            },
                                        ],
                                    }))
                                }
                                onUpdateWindow={(idx, patch) =>
                                    updateConfig((c) => ({
                                        ...c,
                                        finestreSpesa: c.finestreSpesa.map((x, i) =>
                                            i === idx ? { ...x, ...patch } : x
                                        ),
                                    }))
                                }
                                onRemoveWindow={(id) =>
                                    updateConfig((c) => ({
                                        ...c,
                                        finestreSpesa: c.finestreSpesa.filter((x) => x.id !== id),
                                    }))
                                }
                            />

                            {/* Dispensa / Avanzi già in sede */}
                            <div className="space-y-2.5 border-t border-gray-100 dark:border-gray-700 pt-4">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                        <h3 className="text-sm font-extrabold text-gray-900 dark:text-white">
                                            Lo abbiamo già (dispensa in sede o offerte sponsor)
                                        </h3>
                                        <p className="text-[11px] text-gray-500 dark:text-gray-400">
                                            Avanzi o prodotti donati (es. pasta, taralli, biscotti offerti al gruppo): vengono scalati in automatico dalla spesa.
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const ing = INGREDIENT_CATALOG.find((i) => i.id === 'penne_rigate') || INGREDIENT_CATALOG[0];
                                            if (!ing) return;
                                            const item: PantryEntry = {
                                                id: crypto.randomUUID(),
                                                ingredientId: ing.id,
                                                quantita: 500,
                                                unita: ing.unitaBase,
                                                statoMateriaPrima: ing.statoDefault,
                                                trasferibile: true,
                                            };
                                            updateConfig((c) => ({ ...c, dispensa: [...c.dispensa, item] }));
                                        }}
                                        className="min-h-[44px] px-3 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                                    >
                                        <Plus size={14} /> Aggiungi scorta
                                    </button>
                                </div>

                                {plan.configurazione.dispensa.map((pItem, idx) => (
                                    <div key={pItem.id} className="flex flex-wrap items-center gap-2">
                                        <select
                                            value={pItem.ingredientId}
                                            onChange={(e) => {
                                                const cat = INGREDIENT_CATALOG.find((i) => i.id === e.target.value);
                                                updateConfig((c) => ({
                                                    ...c,
                                                    dispensa: c.dispensa.map((d, i) =>
                                                        i === idx
                                                            ? {
                                                                  ...d,
                                                                  ingredientId: e.target.value,
                                                                  unita: (cat?.unitaBase || d.unita) as UnitType,
                                                              }
                                                            : d
                                                    ),
                                                }));
                                            }}
                                            className="flex-1 min-w-[160px] min-h-[44px] px-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs font-bold"
                                        >
                                            {INGREDIENT_CATALOG.map((ing) => (
                                                <option key={ing.id} value={ing.id}>
                                                    {ing.nome} ({ing.unitaBase})
                                                </option>
                                            ))}
                                        </select>
                                        <input
                                            type="number"
                                            min={1}
                                            value={pItem.quantita}
                                            onChange={(e) =>
                                                updateConfig((c) => ({
                                                    ...c,
                                                    dispensa: c.dispensa.map((d, i) =>
                                                        i === idx ? { ...d, quantita: Math.max(0, Number(e.target.value) || 0) } : d
                                                    ),
                                                }))
                                            }
                                            className="w-24 min-h-[44px] text-center rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs font-bold"
                                        />
                                        <span className="text-xs font-bold text-gray-500 w-7">{pItem.unita}</span>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                updateConfig((c) => ({
                                                    ...c,
                                                    dispensa: c.dispensa.filter((d) => d.id !== pItem.id),
                                                }))
                                            }
                                            aria-label="Rimuovi scorta"
                                            className="min-w-[44px] min-h-[44px] rounded-xl text-red-600 flex items-center justify-center cursor-pointer"
                                        >
                                            <Trash2 size={15} />
                                        </button>
                                    </div>
                                ))}
                            </div>

                            {/* Budget vivo con mascotte */}
                            <BudgetBagSlider
                                budgetCentesimi={plan.configurazione.budgetCentesimi}
                                budgetModalita={plan.configurazione.budgetModalita}
                                budgetInput={budgetInput}
                                personeRiferimento={overview.personeRiferimento}
                                giorniCount={dates.length}
                                pastiGestitiCount={overview.momentiGestiti}
                                onBudgetInputChange={(nextInput, parsedCents) => {
                                    setBudgetInput(nextInput);
                                    updateConfig((c) => ({
                                        ...c,
                                        budgetCentesimi: parsedCents,
                                    }));
                                }}
                                onBudgetModalitaChange={(mode) =>
                                    updateConfig((c) => ({
                                        ...c,
                                        budgetModalita: mode,
                                    }))
                                }
                            />

                            {/* Condivisione trasparente Comunità Capi */}
                            <div className="border-t border-gray-100 dark:border-gray-700 pt-4">
                                <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/60 dark:bg-emerald-950/30 p-3.5 flex items-start gap-3">
                                    <span className="w-9 h-9 rounded-xl bg-scout-green text-white flex items-center justify-center shrink-0">
                                        <Users size={17} aria-hidden="true" />
                                    </span>
                                    <div className="space-y-0.5">
                                        <p className="text-xs font-black text-gray-900 dark:text-white">
                                            Condivisa con tutta la Comunità Capi
                                        </p>
                                        <p className="text-[11px] text-gray-600 dark:text-gray-300">
                                            Tutti i capi attivi del tuo gruppo possono consultare e modificare questa cambusa e la lista della spesa in piena trasparenza, senza restrizioni tra branche.
                                        </p>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Barra navigazione desktop */}
                    <div className="hidden md:flex items-center justify-between gap-3 pt-4 border-t border-gray-100 dark:border-gray-700">
                        <button
                            type="button"
                            disabled={step === 1}
                            onClick={handleWizardBack}
                            className="min-h-[44px] px-4 rounded-xl border border-gray-200 dark:border-gray-700 text-sm font-bold disabled:opacity-40 cursor-pointer"
                        >
                            {hasPrevDayInStep3 ? `← Giorno ${safeDayIdx}` : 'Indietro'}
                        </button>

                        {step < 6 ? (
                            <button
                                type="button"
                                onClick={handleWizardNext}
                                className="min-h-[48px] px-6 rounded-2xl bg-scout-green hover:bg-scout-green-dark text-white font-bold text-sm inline-flex items-center gap-2 cursor-pointer"
                            >
                                <span>
                                    {hasNextDayInStep3
                                        ? `Prossimo giorno: ${getWeekdayLabelIt(nextDayDate)} ${formatCompactDateIt(nextDayDate)} (${safeDayIdx + 2}/${dates.length})`
                                        : step === 3
                                        ? 'Conferma pasti e vai avanti'
                                        : 'Avanti'}
                                </span>
                                <ArrowRight size={16} aria-hidden="true" />
                            </button>
                        ) : (
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => void persistPlanAndFinish('manual_menu')}
                                    className="min-h-[48px] px-4 rounded-2xl border border-gray-200 dark:border-gray-700 text-sm font-bold cursor-pointer"
                                >
                                    Inserisco io i piatti
                                </button>
                                <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => void persistPlanAndFinish('generate_menu')}
                                    className="min-h-[48px] px-6 rounded-2xl bg-scout-green hover:bg-scout-green-dark text-white font-bold text-sm inline-flex items-center gap-2 cursor-pointer"
                                >
                                    <Sparkles size={16} aria-hidden="true" />
                                    <span>{saving ? 'Salvataggio...' : 'Prepara il menu'}</span>
                                </button>
                            </div>
                        )}
                    </div>
                </main>

                {/* Riepilogo vivo desktop a destra */}
                <aside className="hidden lg:block lg:col-span-4 sticky top-24 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-3xl p-5 space-y-4 shadow-xs">
                    <div className="flex items-center justify-center">
                        <GavettaScene branca={plan.branca} mood={step === 6 ? 'packed' : 'open'} fillRatio={step / 6} />
                    </div>
                    <dl className="space-y-2.5 text-xs">
                        <div className="flex justify-between gap-2 py-1.5 border-b border-gray-100 dark:border-gray-700/80">
                            <dt className="text-gray-500 dark:text-gray-400">Periodo</dt>
                            <dd className="font-bold text-gray-900 dark:text-white text-right">
                                {formatDateRangeIt(plan.dataInizio, plan.dataFine)}
                            </dd>
                        </div>
                        <div className="flex justify-between gap-2 py-1.5 border-b border-gray-100 dark:border-gray-700/80">
                            <dt className="text-gray-500 dark:text-gray-400">Presenti base</dt>
                            <dd className="font-bold text-gray-900 dark:text-white">{overview.personeRiferimento} persone</dd>
                        </div>
                        <div className="flex justify-between gap-2 py-1.5 border-b border-gray-100 dark:border-gray-700/80">
                            <dt className="text-gray-500 dark:text-gray-400">Pasti gestiti</dt>
                            <dd className="font-bold text-gray-900 dark:text-white">{overview.momentiGestiti} momenti · {overview.porzioniComplessive} porzioni</dd>
                        </div>
                        <div className="flex justify-between gap-2 py-1.5 border-b border-gray-100 dark:border-gray-700/80">
                            <dt className="text-gray-500 dark:text-gray-400">Frigo / Acqua</dt>
                            <dd className="font-bold text-gray-900 dark:text-white">
                                {plan.configurazione.cucina.hasFrigo === true ? 'Frigo sì' : 'Senza frigo'} ·{' '}
                                {plan.configurazione.cucina.hasAcquaPotabile === true ? 'Acqua sì' : 'No acqua'}
                            </dd>
                        </div>
                        <div className="flex justify-between gap-2 py-1.5 border-b border-gray-100 dark:border-gray-700/80">
                            <dt className="text-gray-500 dark:text-gray-400">Esigenze riservate</dt>
                            <dd className="font-bold text-gray-900 dark:text-white">
                                {plan.vincoliRiservati.vincoli.length} ({plan.vincoliRiservati.verificaStaffStato === 'confermata' ? 'verificate' : 'da verificare'})
                            </dd>
                        </div>
                        {plan.configurazione.budgetCentesimi !== null && (
                            <div className="flex justify-between gap-2 py-1.5">
                                <dt className="text-gray-500 dark:text-gray-400">Budget</dt>
                                <dd className="font-bold text-scout-green-dark dark:text-emerald-300">
                                    {formatEuroCents(plan.configurazione.budgetCentesimi)} ({plan.configurazione.budgetModalita === 'per_persona' ? 'a persona' : 'totale'})
                                </dd>
                            </div>
                        )}
                    </dl>
                </aside>
            </div>

            {/* Barra pollice mobile sopra Bottom Navigation Orme */}
            <div className="md:hidden fixed inset-x-0 bottom-[calc(4.6rem+env(safe-area-inset-bottom,0px))] z-40 px-3">
                <div className="max-w-lg mx-auto bg-white/95 dark:bg-gray-800/95 backdrop-blur-md border border-gray-200 dark:border-gray-700 rounded-2xl p-2 shadow-lg flex items-center gap-2">
                    <button
                        type="button"
                        disabled={step === 1}
                        onClick={handleWizardBack}
                        className="min-h-[48px] px-3.5 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold disabled:opacity-40 cursor-pointer shrink-0"
                    >
                        {hasPrevDayInStep3 ? `← G${safeDayIdx}` : 'Indietro'}
                    </button>
                    {step < 6 ? (
                        <button
                            type="button"
                            onClick={handleWizardNext}
                            className="flex-1 min-h-[48px] px-4 rounded-xl bg-scout-green hover:bg-scout-green-dark text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                            <span className="truncate">
                                {hasNextDayInStep3
                                    ? `Prossimo giorno · ${formatCompactDateIt(nextDayDate)} (${safeDayIdx + 2}/${dates.length})`
                                    : step === 3
                                    ? 'Conferma pasti · Avanti (3/6)'
                                    : `Avanti (${step}/6)`}
                            </span>
                            <ArrowRight size={16} className="shrink-0" aria-hidden="true" />
                        </button>
                    ) : (
                        <button
                            type="button"
                            disabled={saving}
                            onClick={() => void persistPlanAndFinish('generate_menu')}
                            className="flex-1 min-h-[48px] px-4 rounded-xl bg-scout-green hover:bg-scout-green-dark text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                            <Check size={16} aria-hidden="true" />
                            <span>{saving ? 'Salvo...' : 'Prepara il menu'}</span>
                        </button>
                    )}
                </div>
            </div>

            <MenuPreparingOverlay open={preparingMenu} />

            {specialitaTargetSlot && (
                <GroupRecipeModal
                    mode="specialita"
                    defaultSlotId={specialitaTargetSlot.id}
                    availableSlots={plan.configurazione.pasti.map((s) => ({
                        slotId: s.id,
                        date: s.date,
                        meal: s.meal,
                        label: `${formatCompactDateIt(s.date)} · ${MEAL_LABELS[s.meal]}`,
                    }))}
                    onClose={() => setSpecialitaTargetSlot(null)}
                    onSave={handleAssignSpecialitaRecipe}
                />
            )}
        </div>
    );
}
