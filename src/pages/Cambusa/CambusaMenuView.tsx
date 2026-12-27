import { useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
    Lock,
    Unlock,
    RefreshCw,
    Sparkles,
    Plus,
    ChefHat,
    Clock,
    AlertTriangle,
    RotateCcw,
    ArrowLeftRight,
    ArrowRight,
    Check,
    SlidersHorizontal,
    Info,
    ShoppingBasket,
    Award,
    Compass,
} from 'lucide-react';
import { getActivitiesForDate } from '@/lib/cambusa/activities';
import {
    CambusaPlan,
    MealCourseAssignment,
    MealSlotAssignment,
    MealType,
    RecipeDefinition,
    ShoppingSummary,
} from '@/lib/cambusa/types';
import { getRecipeById, RECIPE_CATALOG } from '@/lib/cambusa/catalog';
import { enumerateLocalDatesInclusive, formatCompactDateIt } from '@/lib/cambusa/dates';
import { formatEuroCents } from '@/lib/cambusa/ingredients';
import {
    computeDietaryLots,
    getCookingUnits,
    isCookedByCambusa,
    resolveSlotAttendance,
} from '@/lib/cambusa/attendance';
import { generateMenuAssignments, getCompatibleAlternatives } from '@/lib/cambusa/planner';
import { calculateShoppingDiff, calculateShoppingSummary, GroupPriceMemoryItem } from '@/lib/cambusa/shopping';
import { analyzeMenuVariety } from '@/lib/cambusa/variety';
import { DishIllustration } from './components/DishIllustration';
import { GroupRecipeModal } from './components/GroupRecipeModal';
import { cn } from '@/lib/utils';

interface CambusaMenuViewProps {
    plan: CambusaPlan;
    summary: ShoppingSummary;
    customRecipes: RecipeDefinition[];
    priceMemory: GroupPriceMemoryItem[];
    isOfflineView: boolean;
    onSavePlan: (nextPlan: CambusaPlan) => Promise<boolean | void>;
    onSaveCustomRecipe: (recipe: RecipeDefinition) => Promise<RecipeDefinition | null>;
}

const MEAL_NAMES: Record<MealType, string> = {
    colazione: 'Colazione',
    spuntino: 'Spuntino',
    pranzo: 'Pranzo',
    merenda: 'Merenda',
    cena: 'Cena',
    extra: 'Extra',
};

const SOURCE_LABELS: Record<string, string> = {
    cucina_noi: 'Cuciniamo noi',
    sacco_nostro: 'Al sacco preparato da noi',
    portato_casa: 'Portato da casa',
    struttura: 'Fornito dal posto',
    nessun_pasto: 'Non previsto',
};

export function CambusaMenuView({
    plan,
    summary,
    customRecipes,
    priceMemory,
    isOfflineView,
    onSavePlan,
    onSaveCustomRecipe,
}: CambusaMenuViewProps) {
    const dates = useMemo(
        () => enumerateLocalDatesInclusive(plan.dataInizio, plan.dataFine),
        [plan.dataInizio, plan.dataFine]
    );
    const units = useMemo(() => getCookingUnits(plan.branca, plan.configurazione), [plan]);

    const [selectedDay, setSelectedDay] = useState<string>('tutti');
    const [selectedUnitId, setSelectedUnitId] = useState<string>(units[0]?.unitId || 'comune');
    const [showVarietyPanel, setShowVarietyPanel] = useState(false);
    const [showHowEvaluated, setShowHowEvaluated] = useState(false);
    const [showRecipeModal, setShowRecipeModal] = useState(false);
    const [recipeModalMode, setRecipeModalMode] = useState<'gruppo' | 'specialita'>('gruppo');
    const [recipeModalDefaultSlotId, setRecipeModalDefaultSlotId] = useState<string | undefined>(undefined);
    const [busy, setBusy] = useState(false);

    // Stato cambio piatto con anteprima diff spesa
    const [swapTarget, setSwapTarget] = useState<{
        slotId: string;
        unitId: string;
        courseIdx: number;
        currentRecipeId: string;
    } | null>(null);
    const [swapSearch, setSwapSearch] = useState('');
    const [previewCandidateId, setPreviewCandidateId] = useState<string | null>(null);
    const [undoSnapshot, setUndoSnapshot] = useState<{
        label: string;
        assignments: MealSlotAssignment[];
    } | null>(null);

    const customMap = useMemo(() => new Map(customRecipes.map((r) => [r.id, r])), [customRecipes]);
    const resolveRecipe = useCallback(
        (id: string): RecipeDefinition | undefined => customMap.get(id) || getRecipeById(id),
        [customMap]
    );

    const varietyReport = useMemo(
        () => (showVarietyPanel ? analyzeMenuVariety(plan, customRecipes) : null),
        [showVarietyPanel, plan, customRecipes]
    );

    const visibleDates = selectedDay === 'tutti' ? dates : dates.filter((d) => d === selectedDay);

    const commitAssignments = async (
        nextAssignments: MealSlotAssignment[],
        undoLabel?: string,
        nextSeed?: number
    ) => {
        setBusy(true);
        try {
            const previousAssignments = plan.configurazione.menuAssignments;
            const updated: CambusaPlan = {
                ...plan,
                stato: plan.stato === 'bozza' && plan.vincoliRiservati.verificaStaffStato === 'confermata'
                    ? 'confermato'
                    : plan.stato,
                configurazione: {
                    ...plan.configurazione,
                    proposalSeed: nextSeed ?? plan.configurazione.proposalSeed,
                    menuAssignments: nextAssignments,
                },
            };
            const ok = await onSavePlan(updated);
            if (ok !== false && undoLabel) {
                setUndoSnapshot({
                    label: undoLabel,
                    assignments: previousAssignments,
                });
            }
        } finally {
            setBusy(false);
        }
    };

    const handleRegenerateFree = async () => {
        const nextSeed = plan.configurazione.proposalSeed + 1;
        const seededPlan: CambusaPlan = {
            ...plan,
            configurazione: {
                ...plan.configurazione,
                proposalSeed: nextSeed,
            },
        };
        const generated = generateMenuAssignments(seededPlan, customRecipes, {
            respectLocks: true,
            preferLowerCost: Boolean(plan.configurazione.budgetCentesimi),
        });
        await commitAssignments(generated, 'Rigenerazione pasti non bloccati', nextSeed);
    };

    const handleToggleLock = async (slotId: string, unitId: string) => {
        const next = plan.configurazione.menuAssignments.map((a) =>
            a.slotId === slotId && a.unitId === unitId ? { ...a, locked: !a.locked } : a
        );
        await commitAssignments(next);
    };

    const buildUpdatedAssignmentsForRecipe = useCallback((
        slotId: string,
        unitId: string,
        courseIdx: number,
        recipe: RecipeDefinition,
        mode: 'replace' | 'add_contorno'
    ): MealSlotAssignment[] => {
        const slot = plan.configurazione.pasti.find((s) => s.id === slotId);
        if (!slot) return plan.configurazione.menuAssignments;
        const existingIdx = plan.configurazione.menuAssignments.findIndex(
            (a) => a.slotId === slotId && a.unitId === unitId
        );
        const newCourse: MealCourseAssignment = {
            courseId: `${slotId}_${unitId}_${Date.now()}`,
            recipeId: recipe.id,
            recipeVersion: recipe.version,
            recipeSnapshot: recipe,
            locked: true,
        };
        if (existingIdx === -1) {
            return [
                ...plan.configurazione.menuAssignments,
                {
                    slotId,
                    date: slot.date,
                    meal: slot.meal,
                    unitId,
                    courses: [newCourse],
                },
            ];
        }
        return plan.configurazione.menuAssignments.map((a, idx) => {
            if (idx !== existingIdx) return a;
            if (mode === 'add_contorno') {
                return { ...a, courses: [...a.courses, newCourse] };
            }
            const nextCourses = [...a.courses];
            nextCourses[courseIdx] = { ...newCourse, locked: true };
            return { ...a, courses: nextCourses };
        });
    }, [plan.configurazione.menuAssignments, plan.configurazione.pasti]);

    const swapAlternatives = useMemo(() => {
        if (!swapTarget) return [];
        const candidates = getCompatibleAlternatives(
            plan,
            swapTarget.slotId,
            swapTarget.unitId,
            customRecipes,
            swapTarget.currentRecipeId
        );
        const q = swapSearch.trim().toLowerCase();
        const filtered = q
            ? candidates.filter((c) => c.recipe.nome.toLowerCase().includes(q))
            : candidates;
        return filtered.slice(0, q ? 12 : 4);
    }, [swapTarget, plan, customRecipes, swapSearch]);

    const swapDiffPreview = useMemo(() => {
        if (!swapTarget || !previewCandidateId) return null;
        const candRecipe = resolveRecipe(previewCandidateId);
        if (!candRecipe) return null;
        const nextAssignments = buildUpdatedAssignmentsForRecipe(
            swapTarget.slotId,
            swapTarget.unitId,
            swapTarget.courseIdx,
            candRecipe,
            'replace'
        );
        const simulatedPlan: CambusaPlan = {
            ...plan,
            configurazione: { ...plan.configurazione, menuAssignments: nextAssignments },
        };
        const afterSummary = calculateShoppingSummary(simulatedPlan, customRecipes, priceMemory);
        const diff = calculateShoppingDiff(summary, afterSummary);
        return { candRecipe, nextAssignments, diff, afterTotal: afterSummary.totalePrevistoCentesimi };
    }, [swapTarget, previewCandidateId, plan, customRecipes, priceMemory, summary, resolveRecipe, buildUpdatedAssignmentsForRecipe]);

    return (
        <div className="space-y-5 cambusa-step-enter">
            {/* Twin top summary cards (Budget + Vai alla Spesa) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div className="rounded-3xl bg-[#FAF8F4] dark:bg-gray-800 border border-amber-200/80 dark:border-gray-700 p-4 flex items-center gap-3.5 shadow-xs">
                    <div className="w-16 h-16 rounded-2xl bg-white border border-amber-200 p-1.5 shrink-0 flex items-center justify-center">
                        <img
                            src="/images/cambusa/mascot-sacca.jpg"
                            alt=""
                            className="w-full h-full object-contain rounded-xl"
                        />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-[11px] font-extrabold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                            Costo previsto spesa
                        </p>
                        <div className="flex flex-wrap items-baseline gap-2">
                            <span className="text-xl font-black text-gray-900 dark:text-white">
                                {formatEuroCents(summary.totalePrevistoCentesimi)}
                            </span>
                            {plan.configurazione.budgetCentesimi !== null && (
                                <span className="text-xs font-bold text-gray-600 dark:text-gray-300">
                                    / budget {formatEuroCents(plan.configurazione.budgetCentesimi)}
                                </span>
                            )}
                        </div>
                        {summary.prezziMancantiCount > 0 ? (
                            <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                                {summary.prezziMancantiCount} prezzi da stimare o inserire in negozio
                            </p>
                        ) : (
                            <p className="text-[11px] font-semibold text-scout-green-dark dark:text-emerald-300">
                                Stima allineata ai prezzi salvati
                            </p>
                        )}
                    </div>
                </div>

                <Link
                    to={`/cambusa/${plan.id}/spesa`}
                    className="group rounded-3xl bg-scout-green hover:bg-scout-green-dark text-white p-4 sm:p-5 flex items-center justify-between gap-4 shadow-sm transition-colors min-h-[84px]"
                >
                    <div className="flex items-center gap-3.5 min-w-0">
                        <span className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
                            <ShoppingBasket size={24} aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                            <p className="text-[11px] font-extrabold uppercase tracking-wide text-white/80">
                                Lista divisa per reparti
                            </p>
                            <p className="text-lg font-black leading-tight">
                                Vai alla Spesa ({summary.items.length} articoli)
                            </p>
                        </div>
                    </div>
                    <ArrowRight size={20} className="shrink-0 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </Link>
            </div>

            {/* Barra azioni menu */}
            <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-3xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        disabled={busy || isOfflineView}
                        onClick={() => void handleRegenerateFree()}
                        className="min-h-[44px] px-4 rounded-xl bg-scout-green hover:bg-scout-green-dark disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                        <RefreshCw size={15} aria-hidden="true" />
                        <span>Rigenera solo i pasti liberi</span>
                    </button>

                    <button
                        type="button"
                        disabled={busy || isOfflineView}
                        onClick={() => {
                            setRecipeModalMode('specialita');
                            setRecipeModalDefaultSlotId(undefined);
                            setShowRecipeModal(true);
                        }}
                        className="min-h-[44px] px-3.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-xs font-extrabold text-amber-900 dark:text-amber-200 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                        <Award size={15} aria-hidden="true" />
                        <span>Specialità Cuoco</span>
                    </button>

                    <button
                        type="button"
                        disabled={busy || isOfflineView}
                        onClick={() => {
                            setRecipeModalMode('gruppo');
                            setRecipeModalDefaultSlotId(undefined);
                            setShowRecipeModal(true);
                        }}
                        className="min-h-[44px] px-3.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 text-xs font-bold text-gray-800 dark:text-gray-200 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                        <Plus size={15} aria-hidden="true" />
                        <span>Nuova ricetta gruppo</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setShowVarietyPanel((v) => !v)}
                        aria-expanded={showVarietyPanel}
                        className={cn(
                            'min-h-[44px] px-3.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer',
                            showVarietyPanel
                                ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-300 dark:border-sky-700 text-sky-900 dark:text-sky-200'
                                : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-200'
                        )}
                    >
                        <SlidersHorizontal size={15} aria-hidden="true" />
                        <span>Come varia il menu?</span>
                    </button>
                </div>

                <p className="text-xs font-bold text-gray-500 dark:text-gray-400">
                    Tocca «Cambia» per vedere subito l&apos;impatto sulla spesa
                </p>
            </div>

            {undoSnapshot && (
                <div
                    role="status"
                    className="rounded-2xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 px-4 py-2.5 flex items-center justify-between gap-3 text-xs font-bold text-sky-900 dark:text-sky-200"
                >
                    <span>{undoSnapshot.label} applicata senza perdere gli acquisti già spuntati.</span>
                    <button
                        type="button"
                        onClick={async () => {
                            const prev = undoSnapshot.assignments;
                            setUndoSnapshot(null);
                            await commitAssignments(prev);
                        }}
                        className="min-h-[36px] px-3 rounded-lg bg-sky-700 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                        <RotateCcw size={13} />
                        Annulla
                    </button>
                </div>
            )}

            {/* Pannello varietà on-demand */}
            {showVarietyPanel && varietyReport && (
                <section className="bg-white dark:bg-gray-800 border border-sky-200 dark:border-sky-800 rounded-3xl p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <h2 className="text-base font-extrabold text-gray-900 dark:text-white">
                                Equilibrio e varietà del menu
                            </h2>
                            <p className="text-xs text-gray-600 dark:text-gray-300">
                                Analisi descrittiva su {varietyReport.pastiGestitiPrincipali} pasti principali gestiti in{' '}
                                {varietyReport.giorniTotali} giorni
                                {varietyReport.giorniParziali.length > 0
                                    ? ` (giorni parziali: ${varietyReport.giorniParziali.join(', ')})`
                                    : ''}
                                .
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => setShowHowEvaluated((v) => !v)}
                            className="min-h-[40px] px-3 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                            <Info size={14} /> Come lo valutiamo
                        </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                        <div className="rounded-2xl bg-gray-50 dark:bg-gray-900/50 p-3">
                            <p className="text-gray-500 dark:text-gray-400">Verdure in pranzi/cene</p>
                            <p className="text-lg font-black text-gray-900 dark:text-white">
                                {varietyReport.verdureInPastiPrincipali} / {varietyReport.pastiGestitiPrincipali}
                            </p>
                        </div>
                        <div className="rounded-2xl bg-gray-50 dark:bg-gray-900/50 p-3">
                            <p className="text-gray-500 dark:text-gray-400">Frutta in spuntini/colazioni</p>
                            <p className="text-lg font-black text-gray-900 dark:text-white">
                                {varietyReport.fruttaInMomenti} momenti
                            </p>
                        </div>
                        <div className="rounded-2xl bg-gray-50 dark:bg-gray-900/50 p-3">
                            <p className="text-gray-500 dark:text-gray-400">Fonti proteiche diverse</p>
                            <p className="text-sm font-extrabold text-gray-900 dark:text-white mt-0.5">
                                {varietyReport.fontiProteicheDistinte.length > 0
                                    ? varietyReport.fontiProteicheDistinte.join(', ')
                                    : 'Nessuna ancora assegnata'}
                            </p>
                        </div>
                    </div>

                    <div className="space-y-2.5">
                        {varietyReport.osservazioni.map((obs) => (
                            <div
                                key={obs.id}
                                className="rounded-2xl border border-gray-200 dark:border-gray-700 p-3.5 flex flex-wrap items-center justify-between gap-3 bg-gray-50/70 dark:bg-gray-900/40"
                            >
                                <div className="space-y-0.5 min-w-0">
                                    <p className="text-xs sm:text-sm font-bold text-gray-900 dark:text-white">{obs.testo}</p>
                                    {obs.denominatore && (
                                        <p className="text-[11px] text-gray-500 dark:text-gray-400">
                                            Base osservata: {obs.denominatore}
                                        </p>
                                    )}
                                </div>
                                {obs.azioneSuggerita && !isOfflineView && (
                                    <button
                                        type="button"
                                        disabled={busy}
                                        onClick={async () => {
                                            const r = resolveRecipe(obs.azioneSuggerita!.recipeId);
                                            if (!r) return;
                                            const nextAssignments = buildUpdatedAssignmentsForRecipe(
                                                obs.azioneSuggerita!.slotId,
                                                obs.azioneSuggerita!.unitId,
                                                0,
                                                r,
                                                obs.azioneSuggerita!.actionType === 'add_contorno' ? 'add_contorno' : 'replace'
                                            );
                                            await commitAssignments(nextAssignments, obs.azioneSuggerita!.label);
                                        }}
                                        className="min-h-[44px] px-3.5 rounded-xl bg-scout-green text-white text-xs font-bold cursor-pointer shrink-0"
                                    >
                                        {obs.azioneSuggerita.label}
                                        {obs.azioneSuggerita.deltaPrezzoCentesimi !== null
                                            ? ` (${obs.azioneSuggerita.deltaPrezzoCentesimi >= 0 ? '+' : ''}${formatEuroCents(obs.azioneSuggerita.deltaPrezzoCentesimi)})`
                                            : ''}
                                    </button>
                                )}
                            </div>
                        ))}
                    </div>

                    {showHowEvaluated && (
                        <ul className="list-disc pl-5 text-xs text-gray-600 dark:text-gray-300 space-y-1">
                            {varietyReport.comeValutiamo.map((line, idx) => (
                                <li key={idx}>{line}</li>
                            ))}
                        </ul>
                    )}
                </section>
            )}

            {/* Filtri giorno e unità E/G */}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-1.5 overflow-x-auto pb-1">
                    <button
                        type="button"
                        onClick={() => setSelectedDay('tutti')}
                        className={cn(
                            'min-h-[44px] px-3.5 rounded-xl text-xs font-bold border cursor-pointer shrink-0',
                            selectedDay === 'tutti'
                                ? 'bg-scout-green text-white border-scout-green'
                                : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'
                        )}
                    >
                        Tutti i giorni
                    </button>
                    {dates.map((d, idx) => (
                        <button
                            key={d}
                            type="button"
                            onClick={() => setSelectedDay(d)}
                            className={cn(
                                'min-h-[44px] px-3.5 rounded-xl text-xs font-bold border cursor-pointer shrink-0',
                                selectedDay === d
                                    ? 'bg-scout-green text-white border-scout-green'
                                    : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'
                            )}
                        >
                            G{idx + 1} · {formatCompactDateIt(d)}
                        </button>
                    ))}
                </div>

                {units.length > 1 && (
                    <div className="flex gap-1.5 overflow-x-auto pb-1">
                        {units.map((u) => (
                            <button
                                key={u.unitId}
                                type="button"
                                onClick={() => setSelectedUnitId(u.unitId)}
                                className={cn(
                                    'min-h-[44px] px-3 rounded-xl text-xs font-bold border cursor-pointer shrink-0',
                                    selectedUnitId === u.unitId
                                        ? 'bg-sky-700 text-white border-sky-700'
                                        : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'
                                )}
                            >
                                {u.unitName} ({u.baseCount})
                            </button>
                        ))}
                    </div>
                )}
            </div>

            {/* Modale anteprima cambio piatto */}
            {swapTarget && (
                <section
                    aria-label="Scegli piatto alternativo"
                    className="bg-white dark:bg-gray-800 border-2 border-scout-green rounded-3xl p-5 space-y-4 shadow-md"
                >
                    <div className="flex items-start justify-between gap-3">
                        <div>
                            <h3 className="text-base font-black text-gray-900 dark:text-white flex items-center gap-1.5">
                                <ArrowLeftRight size={17} className="text-scout-green" />
                                <span>Scegli una ricetta alternativa compatibile</span>
                            </h3>
                            <p className="text-xs text-gray-600 dark:text-gray-300">
                                Vengono mostrati solo piatti compatibili con attrezzatura, allergie e presenza frigo.
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => {
                                setSwapTarget(null);
                                setPreviewCandidateId(null);
                                setSwapSearch('');
                            }}
                            className="min-h-[44px] px-3 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold cursor-pointer"
                        >
                            Chiudi
                        </button>
                    </div>

                    <input
                        type="search"
                        value={swapSearch}
                        onChange={(e) => setSwapSearch(e.target.value)}
                        placeholder="Cerca fra ricette compatibili e ricette del gruppo..."
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm"
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {swapAlternatives.map((cand) => (
                            <button
                                key={cand.recipe.id}
                                type="button"
                                onClick={() => setPreviewCandidateId(cand.recipe.id)}
                                className={cn(
                                    'text-left p-3 rounded-2xl border flex items-center gap-3 transition-colors cursor-pointer min-h-[68px]',
                                    previewCandidateId === cand.recipe.id
                                        ? 'border-scout-green bg-emerald-50/70 dark:bg-emerald-950/40'
                                        : 'border-gray-200 dark:border-gray-700 bg-gray-50/60 dark:bg-gray-900/40'
                                )}
                            >
                                <DishIllustration type={cand.recipe.svgMotif} className="w-10 h-10" />
                                <div className="min-w-0 flex-1">
                                    <p className="text-sm font-extrabold text-gray-900 dark:text-white truncate">
                                        {cand.recipe.nome}
                                    </p>
                                    <p className="text-[11px] text-gray-600 dark:text-gray-300 truncate">
                                        {cand.recipe.tempoPrepMin + cand.recipe.tempoCotturaMin} min · {cand.reasonText}
                                    </p>
                                </div>
                            </button>
                        ))}
                        {swapAlternatives.length === 0 && (
                            <p className="text-xs text-gray-500 col-span-2 py-2">
                                Nessuna alternativa trovata per questa ricerca. Puoi aggiungere una «Nuova ricetta gruppo».
                            </p>
                        )}
                    </div>

                    {swapDiffPreview && (
                        <div className="rounded-2xl bg-gray-50 dark:bg-gray-900/70 border border-gray-200 dark:border-gray-700 p-4 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-xs font-extrabold text-gray-900 dark:text-white">
                                    Anteprima impatto spesa scegliendo «{swapDiffPreview.candRecipe.nome}»
                                </p>
                                <span className="text-xs font-black text-scout-green-dark dark:text-emerald-300">
                                    Nuovo totale: {formatEuroCents(swapDiffPreview.afterTotal)} (
                                    {swapDiffPreview.diff.deltaTotaleCentesimi >= 0 ? '+' : ''}
                                    {formatEuroCents(swapDiffPreview.diff.deltaTotaleCentesimi)})
                                </span>
                            </div>

                            {swapDiffPreview.diff.changedLines.length > 0 && (
                                <ul className="text-xs space-y-1 text-gray-700 dark:text-gray-200">
                                    {swapDiffPreview.diff.changedLines.slice(0, 6).map((line) => (
                                        <li key={line.chiaveRiga}>
                                            • {line.nome}:{' '}
                                            {line.deltaConfezioni >= 0 ? `+${line.deltaConfezioni}` : line.deltaConfezioni} conf.
                                        </li>
                                    ))}
                                </ul>
                            )}

                            <div className="flex justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setPreviewCandidateId(null)}
                                    className="min-h-[44px] px-3.5 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold cursor-pointer"
                                >
                                    Annulla
                                </button>
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={async () => {
                                        await commitAssignments(
                                            swapDiffPreview.nextAssignments,
                                            `Cambio pasto in «${swapDiffPreview.candRecipe.nome}»`
                                        );
                                        setSwapTarget(null);
                                        setPreviewCandidateId(null);
                                        setSwapSearch('');
                                    }}
                                    className="min-h-[44px] px-4 rounded-xl bg-scout-green text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                    <Check size={15} />
                                    Conferma cambio
                                </button>
                            </div>
                        </div>
                    )}
                </section>
            )}

            {/* Griglia giorni e pasti */}
            <div className="space-y-5">
                {visibleDates.map((dateStr) => {
                    const daySlots = plan.configurazione.pasti.filter((s) => s.date === dateStr);
                    const dayActivities = getActivitiesForDate(plan.configurazione.attivitaProgrammate, dateStr);
                    return (
                        <section key={dateStr} className="space-y-3">
                            <div className="flex flex-wrap items-center gap-2 px-1">
                                <h2 className="text-sm font-black uppercase tracking-wide text-gray-700 dark:text-gray-300">
                                    {formatCompactDateIt(dateStr)}
                                </h2>
                                {dayActivities.map((act) => (
                                    <span
                                        key={act.id}
                                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-sky-100 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200 text-[11px] font-extrabold border border-sky-200 dark:border-sky-800"
                                    >
                                        <Compass size={12} aria-hidden="true" />
                                        <span>{act.titolo}</span>
                                    </span>
                                ))}
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                                {daySlots.map((slot) => {
                                    const att = resolveSlotAttendance(plan.branca, plan.configurazione, slot);
                                    const isCambusa = isCookedByCambusa(slot.source) && att.cookedPorzioni > 0;

                                    if (!isCambusa) {
                                        return (
                                            <div
                                                key={slot.id}
                                                className="rounded-2xl border border-dashed border-gray-200 dark:border-gray-700 px-4 py-3 flex items-center justify-between gap-3 bg-white/60 dark:bg-gray-800/50 text-xs"
                                            >
                                                <span className="font-bold text-gray-700 dark:text-gray-300">
                                                    {MEAL_NAMES[slot.meal]}
                                                </span>
                                                <span className="font-semibold text-gray-500 dark:text-gray-400">
                                                    {SOURCE_LABELS[slot.source] || slot.source}
                                                </span>
                                            </div>
                                        );
                                    }

                                    const activeUnitId =
                                        units.length === 1
                                            ? units[0].unitId
                                            : selectedUnitId;
                                    const unitPortions =
                                        activeUnitId === 'comune'
                                            ? att.cookedPorzioni
                                            : att.perUnitCooked[activeUnitId] || att.cookedPorzioni;

                                    const assign =
                                        plan.configurazione.menuAssignments.find(
                                            (a) => a.slotId === slot.id && a.unitId === activeUnitId
                                        ) ||
                                        plan.configurazione.menuAssignments.find(
                                            (a) => a.slotId === slot.id && a.unitId === 'comune'
                                        );

                                    const lots = computeDietaryLots(
                                        unitPortions,
                                        plan.vincoliRiservati,
                                        activeUnitId === 'comune' ? undefined : activeUnitId
                                    );
                                    const firstCourse = assign?.courses[0];
                                    const primaryRecipe = firstCourse
                                        ? firstCourse.recipeSnapshot || resolveRecipe(firstCourse.recipeId)
                                        : undefined;

                                    return (
                                        <article
                                            key={slot.id}
                                            className={cn(
                                                'bg-white dark:bg-gray-800 border rounded-3xl p-4 sm:p-5 flex flex-col justify-between gap-3 shadow-xs',
                                                assign?.blockingIssue
                                                    ? 'border-red-300 dark:border-red-800'
                                                    : 'border-gray-200 dark:border-gray-700'
                                            )}
                                        >
                                            <div className="flex items-start gap-3.5">
                                                <DishIllustration
                                                    type={primaryRecipe?.svgMotif || 'pasta'}
                                                    size="lg"
                                                    className="hidden sm:flex"
                                                />
                                                <DishIllustration
                                                    type={primaryRecipe?.svgMotif || 'pasta'}
                                                    size="md"
                                                    className="sm:hidden"
                                                />
                                                <div className="min-w-0 flex-1 space-y-1">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-scout-green-dark dark:text-emerald-300 text-[11px] font-extrabold">
                                                            {MEAL_NAMES[slot.meal]}
                                                        </span>
                                                        <span className="text-[11px] font-bold text-gray-500 dark:text-gray-400">
                                                            {unitPortions} porz.
                                                            {att.externalPorzioni > 0 ? ` (${att.externalPorzioni} fuori cambusa)` : ''}
                                                        </span>
                                                        {assign?.locked && (
                                                            <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200 text-[10px] font-extrabold">
                                                                <Lock size={10} /> Bloccato
                                                            </span>
                                                        )}
                                                        {primaryRecipe?.isSpecialitaCuoco && (
                                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500 text-white text-[10px] font-black">
                                                                <Award size={10} aria-hidden="true" />
                                                                <span>
                                                                    Specialità Cuoco
                                                                    {primaryRecipe.propostoDa ? ` · ${primaryRecipe.propostoDa}` : ''}
                                                                </span>
                                                            </span>
                                                        )}
                                                    </div>

                                                    {assign?.courses && assign.courses.length > 0 ? (
                                                        <div className="space-y-1">
                                                            {assign.courses.map((c, cIdx) => {
                                                                const r = c.recipeSnapshot || resolveRecipe(c.recipeId);
                                                                return (
                                                                    <div key={c.courseId || cIdx} className="flex items-center gap-2">
                                                                        <h3 className="text-base font-black text-gray-900 dark:text-white leading-snug">
                                                                            {r?.nome || c.recipeId}
                                                                        </h3>
                                                                        {r?.isGroupRecipe && (
                                                                            <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-900 text-[10px] font-bold">
                                                                                Gruppo
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    ) : (
                                                        <p className="text-sm font-bold text-amber-700 dark:text-amber-300">
                                                            Pasto da scegliere manualmente
                                                        </p>
                                                    )}

                                                    {primaryRecipe && (
                                                        <p className="text-xs text-gray-600 dark:text-gray-300 flex items-center gap-2">
                                                            <Clock size={12} aria-hidden="true" />
                                                            <span>{primaryRecipe.tempoPrepMin + primaryRecipe.tempoCotturaMin} min</span>
                                                            {firstCourse?.reasonText && <span>· {firstCourse.reasonText}</span>}
                                                        </p>
                                                    )}

                                                    {firstCourse?.lotOverrides && Object.keys(firstCourse.lotOverrides).length > 0 && (
                                                        <div className="mt-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-2.5 py-1.5 text-[11px] font-bold text-amber-900 dark:text-amber-200">
                                                            Variante dedicata per {lots.lots.length - 1} sottogruppo/i con esigenze alimentari
                                                        </div>
                                                    )}

                                                    {assign?.blockingIssue && (
                                                        <div className="mt-1.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 px-2.5 py-1.5 text-xs font-bold text-red-800 dark:text-red-200 flex items-center gap-1.5">
                                                            <AlertTriangle size={14} className="shrink-0" />
                                                            <span>{assign.blockingIssue}</span>
                                                        </div>
                                                    )}
                                                </div>
                                            </div>

                                            {!isOfflineView && (
                                                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-100 dark:border-gray-700/80">
                                                    <button
                                                        type="button"
                                                        disabled={busy}
                                                        onClick={() => {
                                                            setSwapTarget({
                                                                slotId: slot.id,
                                                                unitId: activeUnitId,
                                                                courseIdx: 0,
                                                                currentRecipeId: firstCourse?.recipeId || '',
                                                            });
                                                            setPreviewCandidateId(null);
                                                        }}
                                                        className="min-h-[44px] px-3.5 rounded-xl border border-gray-200 dark:border-gray-700 hover:border-scout-green text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                                                    >
                                                        <ChefHat size={14} aria-hidden="true" />
                                                        <span>{primaryRecipe ? 'Cambia' : 'Scegli piatto'}</span>
                                                    </button>

                                                    {primaryRecipe && (
                                                        <>
                                                            <button
                                                                type="button"
                                                                disabled={busy}
                                                                onClick={async () => {
                                                                    const nextCand = getCompatibleAlternatives(
                                                                        plan,
                                                                        slot.id,
                                                                        activeUnitId,
                                                                        customRecipes,
                                                                        primaryRecipe.id
                                                                    )[0];
                                                                    if (!nextCand) return;
                                                                    const nextAssignments = buildUpdatedAssignmentsForRecipe(
                                                                        slot.id,
                                                                        activeUnitId,
                                                                        0,
                                                                        nextCand.recipe,
                                                                        'replace'
                                                                    );
                                                                    await commitAssignments(nextAssignments, `Proposta alternativa: «${nextCand.recipe.nome}»`);
                                                                }}
                                                                className="min-h-[44px] px-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-scout-green-dark dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                                                            >
                                                                <Sparkles size={14} aria-hidden="true" />
                                                                <span>Altra proposta</span>
                                                            </button>

                                                            <button
                                                                type="button"
                                                                disabled={busy}
                                                                onClick={() => {
                                                                    setRecipeModalMode('specialita');
                                                                    setRecipeModalDefaultSlotId(slot.id);
                                                                    setShowRecipeModal(true);
                                                                }}
                                                                className="min-h-[44px] px-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                                                                title="Assegna una ricetta di Specialità Cuoco a questo pasto"
                                                            >
                                                                <Award size={14} aria-hidden="true" />
                                                                <span>Specialità</span>
                                                            </button>

                                                            <button
                                                                type="button"
                                                                disabled={busy}
                                                                onClick={() => void handleToggleLock(slot.id, activeUnitId)}
                                                                aria-pressed={Boolean(assign?.locked)}
                                                                className="min-h-[44px] px-3 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer ml-auto"
                                                            >
                                                                {assign?.locked ? <Unlock size={14} /> : <Lock size={14} />}
                                                                <span>{assign?.locked ? 'Sblocca' : 'Blocca'}</span>
                                                            </button>
                                                        </>
                                                    )}
                                                </div>
                                            )}
                                        </article>
                                    );
                                })}
                            </div>
                        </section>
                    );
                })}
            </div>

            {showRecipeModal && (
                <GroupRecipeModal
                    mode={recipeModalMode}
                    defaultSlotId={recipeModalDefaultSlotId}
                    availableSlots={plan.configurazione.pasti
                        .filter((s) => isCookedByCambusa(s.source))
                        .map((s) => ({
                            slotId: s.id,
                            date: s.date,
                            meal: s.meal,
                            label: `${formatCompactDateIt(s.date)} · ${MEAL_NAMES[s.meal]}`,
                        }))}
                    onClose={() => setShowRecipeModal(false)}
                    onSave={async (rec, assignedSlotId) => {
                        await onSaveCustomRecipe(rec);
                        if (assignedSlotId) {
                            const activeUnitId = units.length === 1 ? units[0].unitId : selectedUnitId;
                            const nextAssigns = buildUpdatedAssignmentsForRecipe(
                                assignedSlotId,
                                activeUnitId,
                                0,
                                rec,
                                'replace'
                            ).map((a) =>
                                a.slotId === assignedSlotId && a.unitId === activeUnitId
                                    ? { ...a, locked: true }
                                    : a
                            );
                            await commitAssignments(
                                nextAssigns,
                                `Specialità Cuoco fissata: «${rec.nome}»`
                            );
                        }
                    }}
                />
            )}

            {/* Catalog count note subtle */}
            <p className="text-[11px] text-gray-500 dark:text-gray-400 text-center">
                Catalogo Cambusa: {RECIPE_CATALOG.length} ricette base + {customRecipes.length} ricette di gruppo
            </p>
        </div>
    );
}
