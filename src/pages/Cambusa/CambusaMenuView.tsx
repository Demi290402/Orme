import { useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
    Lock,
    Unlock,
    RefreshCw,
    Sparkles,
    Plus,
    Clock,
    AlertTriangle,
    RotateCcw,
    ArrowRight,
    SlidersHorizontal,
    Info,
    ShoppingBasket,
    Award,
    Compass,
    Trash2,
} from 'lucide-react';
import { getActivitiesForDate } from '@/lib/cambusa/activities';
import {
    CambusaPlan,
    MealCourseAssignment,
    MealCourseRole,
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
import {
    COURSE_ROLE_META,
    COURSE_ROLE_ORDER,
    generateMenuAssignments,
    getCompatibleAlternatives,
    inferCourseRoleFromRecipe,
} from '@/lib/cambusa/planner';
import { GroupPriceMemoryItem } from '@/lib/cambusa/shopping';
import { analyzeMenuVariety } from '@/lib/cambusa/variety';
import { DishIllustration } from './components/DishIllustration';
import { GroupRecipeModal } from './components/GroupRecipeModal';
import { PortataPickerModal } from './components/PortataPickerModal';
import {
    Scout3DChoiceButton,
    Scout3DCtaButton,
    ScoutCornerDrapeSvg,
    ScoutCrestSvg,
} from '@/components/ui/ScoutTactile';
import { SCOUT_PALETTES } from '@/components/ui/scoutTactileTokens';
import { cn } from '@/lib/utils';

interface CambusaMenuViewProps {
    plan: CambusaPlan;
    summary: ShoppingSummary;
    customRecipes: RecipeDefinition[];
    priceMemory: GroupPriceMemoryItem[];
    isOfflineView: boolean;
    allowRemoteAi?: boolean;
    onNavigateToSpesa?: () => void;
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
    sacco_nostro: 'Sacco Cambusa (comprato da noi)',
    portato_casa: 'Portato da Casa (già pronto · 0 €)',
    struttura: 'Offerto / Posto (sponsor o struttura · 0 €)',
    nessun_pasto: 'Fuori Orario',
};

export function CambusaMenuView({
    plan,
    summary,
    customRecipes,
    priceMemory,
    isOfflineView,
    allowRemoteAi = true,
    onNavigateToSpesa,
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

    // Modale portata (aggiungi o sostituisci Primo / Secondo / Contorno / Frutta / Dolce + AI)
    const [portataPicker, setPortataPicker] = useState<{
        slotId: string;
        unitId: string;
        mode: 'add' | 'replace';
        role: MealCourseRole;
        courseIdx?: number;
        currentRecipeId?: string;
    } | null>(null);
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
        mode: 'replace' | 'add_contorno' | 'add_course',
        courseRole?: MealCourseRole
    ): MealSlotAssignment[] => {
        const slot = plan.configurazione.pasti.find((s) => s.id === slotId);
        if (!slot) return plan.configurazione.menuAssignments;
        const resolvedRole = courseRole || inferCourseRoleFromRecipe(recipe);
        const existingIdx = plan.configurazione.menuAssignments.findIndex(
            (a) => a.slotId === slotId && a.unitId === unitId
        );
        const newCourse: MealCourseAssignment = {
            courseId: `${slotId}_${unitId}_${Date.now()}`,
            courseRole: resolvedRole,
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
            if (mode === 'add_contorno' || mode === 'add_course') {
                return { ...a, courses: [...a.courses, newCourse] };
            }
            const nextCourses = [...a.courses];
            nextCourses[courseIdx] = { ...newCourse, locked: true };
            return { ...a, courses: nextCourses };
        });
    }, [plan.configurazione.menuAssignments, plan.configurazione.pasti]);

    const handleRemoveCourse = async (slotId: string, unitId: string, courseIdx: number, recipeName: string) => {
        const nextAssignments = plan.configurazione.menuAssignments
            .map((a) => {
                if (a.slotId !== slotId || a.unitId !== unitId) return a;
                return { ...a, courses: a.courses.filter((_, idx) => idx !== courseIdx) };
            })
            .filter((a) => a.courses.length > 0);
        await commitAssignments(nextAssignments, `Rimossa portata «${recipeName}»`);
    };

    return (
        <div className="space-y-5 cambusa-step-enter">
            {/* Twin top summary cards 3D (Budget + Vai alla Spesa) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 pt-2">
                <div className="orme-3d-panel relative overflow-visible rounded-3xl bg-[#FAF8F4] dark:bg-gray-800 border-2 border-amber-300/90 dark:border-amber-800/80 p-4 flex items-center gap-3.5">
                    <span className="pointer-events-none absolute -top-3.5 left-4 z-10">
                        <ScoutCrestSvg type="wheat_gift" active={true} className="w-10 h-6" />
                    </span>
                    <div className="w-16 h-16 rounded-2xl bg-white dark:bg-gray-900 border-2 border-amber-200 dark:border-amber-700 p-1.5 shrink-0 flex items-center justify-center shadow-2xs">
                        <img
                            src="/images/cambusa/mascot-sacca.jpg"
                            alt=""
                            className="w-full h-full object-contain rounded-xl"
                        />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-[11px] font-black uppercase tracking-wide text-amber-900/80 dark:text-amber-300">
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
                            <p className="text-[11px] font-bold text-scout-green-dark dark:text-emerald-300">
                                Stima allineata ai prezzi salvati
                            </p>
                        )}
                    </div>
                </div>

                {onNavigateToSpesa ? (
                    <button
                        type="button"
                        onClick={onNavigateToSpesa}
                        style={SCOUT_PALETTES.sky.activeBodyStyle}
                        className="orme-3d-btn group relative overflow-visible rounded-3xl border-2 text-white p-4 sm:p-5 flex items-center justify-between gap-4 min-h-[88px] text-left cursor-pointer"
                    >
                        <span aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-[22px]">
                            <span
                                className="absolute inset-x-0 top-0 h-[48%]"
                                style={{
                                    background: 'linear-gradient(180deg, rgba(255,255,255,0.28) 0%, rgba(255,255,255,0.06) 100%)',
                                    borderBottomLeftRadius: '60% 28%',
                                    borderBottomRightRadius: '60% 28%',
                                }}
                            />
                            <svg
                                viewBox="0 0 280 88"
                                preserveAspectRatio="none"
                                className="absolute inset-0 w-[calc(100%+32px)] h-full opacity-18 orme-chevron-flow"
                            >
                                {[-28, 0, 28, 56, 84, 112, 140, 168, 196, 224, 252].map((x) => (
                                    <polygon
                                        key={x}
                                        points={`${x},0 ${x + 14},0 ${x + 28},44 ${x + 14},88 ${x},88 ${x + 14},44`}
                                        fill="#FFFFFF"
                                    />
                                ))}
                            </svg>
                            <span className="absolute top-0 right-0">
                                <ScoutCornerDrapeSvg type="rope" color="sky" active={true} className="w-16 h-11" />
                            </span>
                        </span>
                        <span className="pointer-events-none absolute -top-3.5 left-4 z-10">
                            <ScoutCrestSvg type="backpack_rope" active={true} className="w-11 h-6.5" />
                        </span>
                        <div className="relative z-10 flex items-center gap-3.5 min-w-0">
                            <span className="w-12 h-12 rounded-2xl bg-white/20 border border-white/30 flex items-center justify-center shrink-0">
                                <ShoppingBasket size={24} aria-hidden="true" />
                            </span>
                            <div className="min-w-0">
                                <p className="text-[11px] font-black uppercase tracking-wide text-white/90">
                                    Lista divisa per reparti
                                </p>
                                <p className="text-lg font-black leading-tight drop-shadow-[0_1px_1px_rgba(0,0,0,0.3)]">
                                    Vai alla Spesa ({summary.items.length} articoli)
                                </p>
                            </div>
                        </div>
                        <ArrowRight size={22} className="relative z-10 shrink-0 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                    </button>
                ) : (
                    <Link
                        to={`/cambusa/${plan.id}/spesa`}
                        style={SCOUT_PALETTES.sky.activeBodyStyle}
                        className="orme-3d-btn group relative overflow-visible rounded-3xl border-2 text-white p-4 sm:p-5 flex items-center justify-between gap-4 min-h-[88px]"
                    >
                        <span aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-[22px]">
                            <span
                                className="absolute inset-x-0 top-0 h-[48%]"
                                style={{
                                    background: 'linear-gradient(180deg, rgba(255,255,255,0.28) 0%, rgba(255,255,255,0.06) 100%)',
                                    borderBottomLeftRadius: '60% 28%',
                                    borderBottomRightRadius: '60% 28%',
                                }}
                            />
                            <svg
                                viewBox="0 0 280 88"
                                preserveAspectRatio="none"
                                className="absolute inset-0 w-[calc(100%+32px)] h-full opacity-18 orme-chevron-flow"
                            >
                                {[-28, 0, 28, 56, 84, 112, 140, 168, 196, 224, 252].map((x) => (
                                    <polygon
                                        key={x}
                                        points={`${x},0 ${x + 14},0 ${x + 28},44 ${x + 14},88 ${x},88 ${x + 14},44`}
                                        fill="#FFFFFF"
                                    />
                                ))}
                            </svg>
                            <span className="absolute top-0 right-0">
                                <ScoutCornerDrapeSvg type="rope" color="sky" active={true} className="w-16 h-11" />
                            </span>
                        </span>
                        <span className="pointer-events-none absolute -top-3.5 left-4 z-10">
                            <ScoutCrestSvg type="backpack_rope" active={true} className="w-11 h-6.5" />
                        </span>
                        <div className="relative z-10 flex items-center gap-3.5 min-w-0">
                            <span className="w-12 h-12 rounded-2xl bg-white/20 border border-white/30 flex items-center justify-center shrink-0">
                                <ShoppingBasket size={24} aria-hidden="true" />
                            </span>
                            <div className="min-w-0">
                                <p className="text-[11px] font-black uppercase tracking-wide text-white/90">
                                    Lista divisa per reparti
                                </p>
                                <p className="text-lg font-black leading-tight drop-shadow-[0_1px_1px_rgba(0,0,0,0.3)]">
                                    Vai alla Spesa ({summary.items.length} articoli)
                                </p>
                            </div>
                        </div>
                        <ArrowRight size={22} className="relative z-10 shrink-0 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                    </Link>
                )}
            </div>

            {/* Barra azioni menu 3D */}
            <div className="orme-3d-panel bg-white dark:bg-gray-800 border-2 border-gray-200 dark:border-gray-700 rounded-3xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <Scout3DCtaButton
                        color="emerald"
                        size="sm"
                        drape="pine"
                        disabled={busy || isOfflineView}
                        icon={<RefreshCw size={15} aria-hidden="true" />}
                        onClick={() => void handleRegenerateFree()}
                    >
                        Rigenera solo i pasti liberi
                    </Scout3DCtaButton>

                    <Scout3DCtaButton
                        color="amber"
                        variant="surface"
                        size="sm"
                        crest="trophy_flame"
                        drape="stars"
                        disabled={busy || isOfflineView}
                        icon={<Award size={15} aria-hidden="true" />}
                        onClick={() => {
                            setRecipeModalMode('specialita');
                            setRecipeModalDefaultSlotId(undefined);
                            setShowRecipeModal(true);
                        }}
                    >
                        Specialità Cuoco
                    </Scout3DCtaButton>

                    <Scout3DCtaButton
                        color="purple"
                        variant="surface"
                        size="sm"
                        drape="stars"
                        disabled={busy || isOfflineView}
                        icon={<Plus size={15} aria-hidden="true" />}
                        onClick={() => {
                            setRecipeModalMode('gruppo');
                            setRecipeModalDefaultSlotId(undefined);
                            setShowRecipeModal(true);
                        }}
                    >
                        Nuova ricetta gruppo
                    </Scout3DCtaButton>

                    <Scout3DChoiceButton
                        active={showVarietyPanel}
                        color="sky"
                        drape="contours"
                        size="sm"
                        icon={<SlidersHorizontal size={15} aria-hidden="true" />}
                        title="Come varia il menu?"
                        onClick={() => setShowVarietyPanel((v) => !v)}
                    />
                </div>

                <p className="text-xs font-bold text-gray-600 dark:text-gray-300">
                    Personalizza ogni pasto per portate (+ Primo, Secondo, Contorno, Frutta, Dolce) o chiedi all&apos;AI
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

            {/* Filtri giorno e unità E/G 3D */}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-2 overflow-x-auto pb-1.5">
                    <Scout3DChoiceButton
                        active={selectedDay === 'tutti'}
                        color="emerald"
                        size="sm"
                        align="center"
                        title="Tutti i giorni"
                        onClick={() => setSelectedDay('tutti')}
                        className="shrink-0"
                    />
                    {dates.map((d, idx) => (
                        <Scout3DChoiceButton
                            key={d}
                            active={selectedDay === d}
                            color="emerald"
                            size="sm"
                            align="center"
                            title={`G${idx + 1} · ${formatCompactDateIt(d)}`}
                            onClick={() => setSelectedDay(d)}
                            className="shrink-0"
                        />
                    ))}
                </div>

                {units.length > 1 && (
                    <div className="flex gap-2 overflow-x-auto pb-1.5">
                        {units.map((u) => (
                            <Scout3DChoiceButton
                                key={u.unitId}
                                active={selectedUnitId === u.unitId}
                                color="sky"
                                size="sm"
                                align="center"
                                title={`${u.unitName} (${u.baseCount})`}
                                onClick={() => setSelectedUnitId(u.unitId)}
                                className="shrink-0"
                            />
                        ))}
                    </div>
                )}
            </div>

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
                                    const isMainMeal = slot.meal === 'pranzo' || slot.meal === 'cena';
                                    const addableRoles: MealCourseRole[] = isMainMeal
                                        ? COURSE_ROLE_ORDER
                                        : ['frutta', 'dolce'];

                                    return (
                                        <article
                                            key={slot.id}
                                            className={cn(
                                                'orme-3d-panel bg-white dark:bg-gray-800 border-2 rounded-3xl p-4 sm:p-5 flex flex-col justify-between gap-3.5',
                                                assign?.blockingIssue
                                                    ? 'border-red-400 dark:border-red-800'
                                                    : 'border-emerald-200/90 dark:border-gray-700'
                                            )}
                                        >
                                            <div className="space-y-3">
                                                {/* Intestazione Pasto */}
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="px-2.5 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-scout-green-dark dark:text-emerald-300 text-xs font-black">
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
                                                    </div>

                                                    {!isOfflineView && primaryRecipe && (
                                                        <button
                                                            type="button"
                                                            disabled={busy}
                                                            onClick={() => void handleToggleLock(slot.id, activeUnitId)}
                                                            aria-pressed={Boolean(assign?.locked)}
                                                            className="min-h-[34px] px-2.5 rounded-lg border border-gray-200 dark:border-gray-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                                        >
                                                            {assign?.locked ? <Unlock size={12} /> : <Lock size={12} />}
                                                            <span>{assign?.locked ? 'Sblocca' : 'Blocca'}</span>
                                                        </button>
                                                    )}
                                                </div>

                                                {/* Elenco Portate del Pasto (Primo, Secondo, Contorno, Frutta, Dolce) */}
                                                {assign?.courses && assign.courses.length > 0 ? (
                                                    <div className="space-y-2">
                                                        {assign.courses.map((c, cIdx) => {
                                                            const r = c.recipeSnapshot || resolveRecipe(c.recipeId);
                                                            const role = c.courseRole || inferCourseRoleFromRecipe(r);
                                                            const roleMeta = COURSE_ROLE_META[role];
                                                            return (
                                                                <div
                                                                    key={c.courseId || cIdx}
                                                                    className="rounded-2xl border border-gray-100 dark:border-gray-700/80 bg-gray-50/60 dark:bg-gray-900/40 p-2.5 flex items-start gap-3"
                                                                >
                                                                    <DishIllustration
                                                                        type={r?.svgMotif || 'pasta'}
                                                                        size="sm"
                                                                    />
                                                                    <div className="min-w-0 flex-1 space-y-1">
                                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                                            <span
                                                                                className={cn(
                                                                                    'px-2 py-0.5 rounded-md text-[10px] font-black',
                                                                                    roleMeta.badgeCls
                                                                                )}
                                                                            >
                                                                                {roleMeta.shortLabel}
                                                                            </span>
                                                                            {r?.isSpecialitaCuoco && (
                                                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500 text-white text-[10px] font-black">
                                                                                    <Award size={10} aria-hidden="true" />
                                                                                    <span>
                                                                                        Specialità Cuoco
                                                                                        {r.propostoDa ? ` · ${r.propostoDa}` : ''}
                                                                                    </span>
                                                                                </span>
                                                                            )}
                                                                            {r?.isGroupRecipe && !r?.isSpecialitaCuoco && (
                                                                                <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-900 text-[10px] font-bold">
                                                                                    Gruppo / AI
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                        <h3 className="text-sm font-black text-gray-900 dark:text-white leading-snug">
                                                                            {r?.nome || c.recipeId}
                                                                        </h3>
                                                                        {r && (
                                                                            <p className="text-[11px] text-gray-600 dark:text-gray-300 flex items-center gap-1.5">
                                                                                <Clock size={11} aria-hidden="true" />
                                                                                <span>{r.tempoPrepMin + r.tempoCotturaMin} min</span>
                                                                                {c.reasonText && <span className="truncate">· {c.reasonText}</span>}
                                                                            </p>
                                                                        )}
                                                                    </div>
                                                                    {!isOfflineView && (
                                                                        <div className="flex items-center gap-1 shrink-0">
                                                                            <button
                                                                                type="button"
                                                                                disabled={busy}
                                                                                onClick={() =>
                                                                                    setPortataPicker({
                                                                                        slotId: slot.id,
                                                                                        unitId: activeUnitId,
                                                                                        mode: 'replace',
                                                                                        role,
                                                                                        courseIdx: cIdx,
                                                                                        currentRecipeId: c.recipeId,
                                                                                    })
                                                                                }
                                                                                className="min-h-[36px] px-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 hover:border-scout-green text-[11px] font-bold text-gray-800 dark:text-gray-100 cursor-pointer"
                                                                            >
                                                                                Cambia
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                disabled={busy}
                                                                                onClick={() =>
                                                                                    void handleRemoveCourse(
                                                                                        slot.id,
                                                                                        activeUnitId,
                                                                                        cIdx,
                                                                                        r?.nome || c.recipeId
                                                                                    )
                                                                                }
                                                                                aria-label={`Rimuovi portata ${r?.nome || roleMeta.shortLabel}`}
                                                                                className="min-w-[36px] min-h-[36px] rounded-xl text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center justify-center cursor-pointer"
                                                                            >
                                                                                <Trash2 size={14} />
                                                                            </button>
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                ) : (
                                                    <div className="rounded-2xl border border-dashed border-amber-300 dark:border-amber-700 bg-amber-50/40 dark:bg-amber-950/20 p-3 flex items-center justify-between gap-2">
                                                        <p className="text-xs font-bold text-amber-800 dark:text-amber-200">
                                                            Nessuna portata inserita — scegli sotto cosa aggiungere
                                                        </p>
                                                    </div>
                                                )}

                                                {firstCourse?.lotOverrides && Object.keys(firstCourse.lotOverrides).length > 0 && (
                                                    <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-2.5 py-1.5 text-[11px] font-bold text-amber-900 dark:text-amber-200">
                                                        Variante dedicata per {lots.lots.length - 1} sottogruppo/i con esigenze alimentari
                                                    </div>
                                                )}

                                                {assign?.blockingIssue && (
                                                    <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 px-2.5 py-1.5 text-xs font-bold text-red-800 dark:text-red-200 flex items-center gap-1.5">
                                                        <AlertTriangle size={14} className="shrink-0" />
                                                        <span>{assign.blockingIssue}</span>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Barra + Aggiungi portata (Primo, Secondo, Contorno, Frutta, Dolce) + azioni rapide */}
                                            {!isOfflineView && (
                                                <div className="space-y-2 pt-2.5 border-t border-gray-100 dark:border-gray-700/80">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="text-[10px] font-extrabold uppercase tracking-wide text-gray-500 dark:text-gray-400 mr-0.5">
                                                            + Portata:
                                                        </span>
                                                        {addableRoles.map((role) => (
                                                            <button
                                                                key={role}
                                                                type="button"
                                                                disabled={busy}
                                                                onClick={() =>
                                                                    setPortataPicker({
                                                                        slotId: slot.id,
                                                                        unitId: activeUnitId,
                                                                        mode: 'add',
                                                                        role,
                                                                    })
                                                                }
                                                                className="min-h-[34px] px-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 hover:border-scout-green text-[11px] font-extrabold text-gray-800 dark:text-gray-200 inline-flex items-center gap-1 cursor-pointer"
                                                            >
                                                                <Plus size={12} className="text-scout-green" aria-hidden="true" />
                                                                <span>{COURSE_ROLE_META[role].shortLabel}</span>
                                                            </button>
                                                        ))}
                                                    </div>

                                                    <div className="flex flex-wrap items-center gap-2">
                                                        {primaryRecipe && (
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
                                                                className="min-h-[38px] px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-scout-green-dark dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                                                            >
                                                                <Sparkles size={13} aria-hidden="true" />
                                                                <span>Altra proposta</span>
                                                            </button>
                                                        )}

                                                        <button
                                                            type="button"
                                                            disabled={busy}
                                                            onClick={() => {
                                                                setRecipeModalMode('specialita');
                                                                setRecipeModalDefaultSlotId(slot.id);
                                                                setShowRecipeModal(true);
                                                            }}
                                                            className="min-h-[38px] px-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                                                            title="Assegna una ricetta di Specialità Cuoco a questo pasto"
                                                        >
                                                            <Award size={13} aria-hidden="true" />
                                                            <span>Specialità</span>
                                                        </button>
                                                    </div>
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

            {portataPicker && (() => {
                const targetSlot = plan.configurazione.pasti.find((s) => s.id === portataPicker.slotId);
                if (!targetSlot) return null;
                return (
                    <PortataPickerModal
                        plan={plan}
                        summary={summary}
                        slot={targetSlot}
                        slotLabel={`${formatCompactDateIt(targetSlot.date)} · ${MEAL_NAMES[targetSlot.meal]}`}
                        unitId={portataPicker.unitId}
                        initialRole={portataPicker.role}
                        mode={portataPicker.mode}
                        courseIdx={portataPicker.courseIdx}
                        currentRecipeId={portataPicker.currentRecipeId}
                        customRecipes={customRecipes}
                        priceMemory={priceMemory}
                        allowRemoteAi={allowRemoteAi}
                        onPreviewNextAssignments={(role, rec) =>
                            buildUpdatedAssignmentsForRecipe(
                                portataPicker.slotId,
                                portataPicker.unitId,
                                portataPicker.courseIdx ?? 0,
                                rec,
                                portataPicker.mode === 'add' ? 'add_course' : 'replace',
                                role
                            )
                        }
                        onConfirmRecipe={async (role, rec) => {
                            const nextAssigns = buildUpdatedAssignmentsForRecipe(
                                portataPicker.slotId,
                                portataPicker.unitId,
                                portataPicker.courseIdx ?? 0,
                                rec,
                                portataPicker.mode === 'add' ? 'add_course' : 'replace',
                                role
                            );
                            await commitAssignments(
                                nextAssigns,
                                `${portataPicker.mode === 'add' ? 'Aggiunta' : 'Aggiornata'} portata ${COURSE_ROLE_META[role].shortLabel}: «${rec.nome}»`
                            );
                        }}
                        onOpenSpecialitaOrCustom={(m) => {
                            const sId = portataPicker.slotId;
                            setPortataPicker(null);
                            setRecipeModalMode(m);
                            setRecipeModalDefaultSlotId(sId);
                            setShowRecipeModal(true);
                        }}
                        onClose={() => setPortataPicker(null)}
                    />
                );
            })()}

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
