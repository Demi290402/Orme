import { useMemo, useState } from 'react';
import {
    Flame,
    Users,
    Compass,
    AlertTriangle,
    Droplets,
    Maximize2,
    Minimize2,
    Share2,
    ShieldAlert,
    ArrowRightLeft,
} from 'lucide-react';
import {
    CambusaPlan,
    MealType,
    RecipeDefinition,
    ShoppingSummary,
} from '@/lib/cambusa/types';
import { getRecipeById } from '@/lib/cambusa/catalog';
import { getIngredientById, formatQuantityDisplay } from '@/lib/cambusa/ingredients';
import { enumerateLocalDatesInclusive, formatCompactDateIt } from '@/lib/cambusa/dates';
import {
    computeDietaryLots,
    getCookingUnits,
    isCookedByCambusa,
    resolveSlotAttendance,
} from '@/lib/cambusa/attendance';
import {
    calculateRouteStageLoads,
    calculateShoppingSummary,
    calculateSquadrigliaDistribution,
    GroupPriceMemoryItem,
} from '@/lib/cambusa/shopping';
import { ShareScope } from '@/lib/cambusa/exportPrint';
import { DishIllustration } from './components/DishIllustration';
import { cn } from '@/lib/utils';

interface CambusaCampoViewProps {
    plan: CambusaPlan;
    summary: ShoppingSummary;
    customRecipes: RecipeDefinition[];
    priceMemory: GroupPriceMemoryItem[];
    isOfflineView: boolean;
    onOpenPrintModal: (scope: ShareScope, unitId?: string) => void;
    onSavePlan: (nextPlan: CambusaPlan) => Promise<boolean | void>;
}

const MEAL_NAMES: Record<MealType, string> = {
    colazione: 'Colazione',
    spuntino: 'Spuntino',
    pranzo: 'Pranzo',
    merenda: 'Merenda',
    cena: 'Cena',
    extra: 'Extra',
};

function formatKgOrGrams(grams: number): string {
    if (grams >= 1000) {
        return `${(grams / 1000).toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 2 })} kg`;
    }
    return `${Math.round(grams)} g`;
}

export function CambusaCampoView({
    plan,
    summary,
    customRecipes,
    priceMemory,
    isOfflineView,
    onOpenPrintModal,
    onSavePlan,
}: CambusaCampoViewProps) {
    const dates = useMemo(
        () => enumerateLocalDatesInclusive(plan.dataInizio, plan.dataFine),
        [plan.dataInizio, plan.dataFine]
    );
    const units = useMemo(() => getCookingUnits(plan.branca, plan.configurazione), [plan]);
    const customMap = useMemo(() => new Map(customRecipes.map((r) => [r.id, r])), [customRecipes]);

    const [selectedDay, setSelectedDay] = useState<string>(dates[0] || plan.dataInizio);
    const [largeText, setLargeText] = useState(false);
    const [selectedSquadrigliaId, setSelectedSquadrigliaId] = useState<string>('tutte');
    const [closedShopStageIds, setClosedShopStageIds] = useState<string[]>([]);

    const squadrigliaDist = useMemo(
        () =>
            plan.branca === 'E/G' || plan.configurazione.cookingMode === 'squadriglie'
                ? calculateSquadrigliaDistribution(plan, summary)
                : [],
        [plan, summary]
    );

    const routePlanForSimulation = useMemo(() => {
        if (closedShopStageIds.length === 0) return plan;
        const firstWinId = plan.configurazione.finestreSpesa[0]?.id || 'win_iniziale';
        const closedWinIds = new Set(
            plan.configurazione.tappe
                .filter((t) => closedShopStageIds.includes(t.id) && t.rifornimentoWindowId)
                .map((t) => t.rifornimentoWindowId!)
        );
        return {
            ...plan,
            configurazione: {
                ...plan.configurazione,
                finestreSpesa: plan.configurazione.finestreSpesa.map((w) =>
                    closedWinIds.has(w.id) ? { ...w, id: firstWinId, beforeDate: plan.dataInizio } : w
                ),
                tappe: plan.configurazione.tappe.map((t) =>
                    closedShopStageIds.includes(t.id)
                        ? { ...t, rifornimentoWindowId: firstWinId }
                        : t
                ),
            },
        };
    }, [plan, closedShopStageIds]);

    const routeLoads = useMemo(() => {
        if (plan.branca !== 'R/S' && plan.configurazione.cookingMode !== 'tappe_route') return [];
        const activeSummary =
            closedShopStageIds.length > 0
                ? calculateShoppingSummary(routePlanForSimulation, customRecipes, priceMemory)
                : summary;
        return calculateRouteStageLoads(routePlanForSimulation, activeSummary);
    }, [plan.branca, plan.configurazione.cookingMode, closedShopStageIds, routePlanForSimulation, customRecipes, priceMemory, summary]);

    const daySlots = useMemo(
        () =>
            plan.configurazione.pasti.filter(
                (s) => s.date === selectedDay && isCookedByCambusa(s.source)
            ),
        [plan.configurazione.pasti, selectedDay]
    );

    return (
        <div className="space-y-6 cambusa-step-enter">
            {/* Promemoria igiene e sicurezza campo */}
            <div className="rounded-2xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 text-xs text-sky-900 dark:text-sky-200">
                    <p className="font-extrabold flex items-center gap-1.5">
                        <ShieldAlert size={16} aria-hidden="true" />
                        <span>Regole di sicurezza al campo</span>
                    </p>
                    <p>
                        Lava mani e superfici prima di ogni lotto senza allergeni; conserva i freschi sotto i 5 °C o consuma entro 2 ore in assenza di frigo.
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => setLargeText((v) => !v)}
                    aria-pressed={largeText}
                    className="min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-gray-800 border border-sky-300 dark:border-sky-700 text-xs font-bold text-sky-900 dark:text-sky-200 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                    {largeText ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                    <span>{largeText ? 'Testo normale' : 'Testo grande ai fornelli'}</span>
                </button>
            </div>

            {/* SEZIONE R/S ROUTE: CARICO ZAINI PER TAPPA */}
            {(plan.branca === 'R/S' || plan.configurazione.cookingMode === 'tappe_route') && routeLoads.length > 0 && (
                <section className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-base font-black text-gray-900 dark:text-white flex items-center gap-2">
                            <Compass size={18} className="text-scout-green" aria-hidden="true" />
                            <span>Tappe e peso negli zaini</span>
                        </h2>
                        <button
                            type="button"
                            onClick={() => onOpenPrintModal('distinta_rs')}
                            className="min-h-[40px] px-3 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                            <Share2 size={14} /> Stampa distinta pesi
                        </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                        {routeLoads.map((load, idx) => {
                            const isSimulatedClosed = closedShopStageIds.includes(load.stageId);
                            return (
                                <article
                                    key={load.stageId}
                                    className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-3xl p-4 sm:p-5 space-y-3 shadow-xs"
                                >
                                    <div className="flex items-start justify-between gap-2">
                                        <div>
                                            <span className="text-[11px] font-extrabold uppercase text-scout-green-dark dark:text-emerald-300">
                                                Tappa {idx + 1} · {formatCompactDateIt(load.dateStart)} → {formatCompactDateIt(load.dateEnd)}
                                            </span>
                                            <h3 className="text-base font-black text-gray-900 dark:text-white">{load.titolo}</h3>
                                        </div>
                                        <span className="px-2.5 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-scout-green-dark dark:text-emerald-300 text-xs font-black">
                                            {formatKgOrGrams(load.pesoMedioPerPortatoreGrams)} / portatore
                                        </span>
                                    </div>

                                    <dl className="grid grid-cols-2 gap-2 text-xs">
                                        <div className="rounded-xl bg-gray-50 dark:bg-gray-900/50 p-2.5">
                                            <dt className="text-gray-500">Totale cibo trasportato</dt>
                                            <dd className="font-black text-gray-900 dark:text-white">
                                                {formatKgOrGrams(load.pesoTotaleTrasportatoGrams)}
                                            </dd>
                                        </div>
                                        <div className="rounded-xl bg-gray-50 dark:bg-gray-900/50 p-2.5">
                                            <dt className="text-gray-500">Residuo + nuovo carico</dt>
                                            <dd className="font-bold text-gray-800 dark:text-gray-200">
                                                {formatKgOrGrams(load.pesoResiduoPrimaRifornimentoGrams)} +{' '}
                                                {formatKgOrGrams(load.pesoNuovoCaricoGrams)}
                                            </dd>
                                        </div>
                                    </dl>

                                    <p className="text-[11px] text-gray-500 dark:text-gray-400">
                                        Include ~{formatKgOrGrams(load.pesoImballoStimatoGrams)} di imballi stimati · {load.notaEsclusioni}
                                    </p>

                                    {load.pesoParziale && (
                                        <p className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3 py-1.5 text-[11px] font-bold text-amber-900 dark:text-amber-200">
                                            Peso parziale: {load.datiPesoMancantiCount} ingredienti senza peso dichiarato.
                                        </p>
                                    )}

                                    {idx > 0 && (
                                        <div className="flex flex-wrap gap-2 pt-1">
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setClosedShopStageIds((prev) =>
                                                        prev.includes(load.stageId)
                                                            ? prev.filter((x) => x !== load.stageId)
                                                            : [...prev, load.stageId]
                                                    )
                                                }
                                                className={cn(
                                                    'min-h-[44px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer',
                                                    isSimulatedClosed
                                                        ? 'bg-amber-600 text-white border-amber-600'
                                                        : 'bg-gray-50 dark:bg-gray-900 border-gray-200 dark:border-gray-700'
                                                )}
                                            >
                                                <ArrowRightLeft size={14} />
                                                <span>
                                                    {isSimulatedClosed
                                                        ? 'Simulazione negozio chiuso attiva (ripristina)'
                                                        : 'Negozio tappa chiuso → sposta carico alla partenza'}
                                                </span>
                                            </button>
                                            {isSimulatedClosed && !isOfflineView && (
                                                <button
                                                    type="button"
                                                    onClick={() => void onSavePlan(routePlanForSimulation)}
                                                    className="min-h-[44px] px-3 rounded-xl bg-scout-green text-white text-xs font-bold cursor-pointer"
                                                >
                                                    Applica nel piano
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </article>
                            );
                        })}
                    </div>
                </section>
            )}

            {/* SEZIONE E/G SQUADRIGLIE: DISTRIBUZIONE E DISTINTA ISOLATA */}
            {squadrigliaDist.length > 0 && (
                <section className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-base font-black text-gray-900 dark:text-white flex items-center gap-2">
                            <Users size={18} className="text-scout-green" aria-hidden="true" />
                            <span>Distribuisci alle squadriglie</span>
                        </h2>
                        <div className="flex flex-wrap gap-1.5">
                            <button
                                type="button"
                                onClick={() => setSelectedSquadrigliaId('tutte')}
                                className={cn(
                                    'min-h-[40px] px-3 rounded-xl text-xs font-bold border cursor-pointer',
                                    selectedSquadrigliaId === 'tutte'
                                        ? 'bg-scout-green text-white border-scout-green'
                                        : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'
                                )}
                            >
                                Tutte
                            </button>
                            {units.map((u) => (
                                <button
                                    key={u.unitId}
                                    type="button"
                                    onClick={() => setSelectedSquadrigliaId(u.unitId)}
                                    className={cn(
                                        'min-h-[40px] px-3 rounded-xl text-xs font-bold border cursor-pointer',
                                        selectedSquadrigliaId === u.unitId
                                            ? 'bg-scout-green text-white border-scout-green'
                                            : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'
                                    )}
                                >
                                    {u.unitName}
                                </button>
                            ))}
                            {selectedSquadrigliaId !== 'tutte' && (
                                <button
                                    type="button"
                                    onClick={() => onOpenPrintModal('squadriglia_eg', selectedSquadrigliaId)}
                                    className="min-h-[40px] px-3 rounded-xl bg-sky-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                    <Share2 size={14} /> Condividi distinta squadriglia
                                </button>
                            )}
                        </div>
                    </div>

                    <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-3xl overflow-hidden divide-y divide-gray-100 dark:divide-gray-700">
                        {squadrigliaDist.map((row, idx) => {
                            const visibleUnits =
                                selectedSquadrigliaId === 'tutte'
                                    ? row.perUnita
                                    : row.perUnita.filter((u) => u.unitId === selectedSquadrigliaId);
                            if (visibleUnits.every((u) => u.quantita <= 0)) return null;

                            return (
                                <div key={`${row.nome}_${idx}`} className="p-3.5 sm:p-4 space-y-2">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="text-sm font-extrabold text-gray-900 dark:text-white">
                                            {row.nome}
                                        </span>
                                        <span className="text-xs font-bold text-gray-500">
                                            Totale: {formatQuantityDisplay(row.totaleNecessario, row.unita)}
                                            {row.residuoTotale > 0 && ` · avanza ${formatQuantityDisplay(row.residuoTotale, row.unita)}`}
                                        </span>
                                    </div>
                                    {row.indivisibileAvviso && (
                                        <p className="text-[11px] font-bold text-amber-800 dark:text-amber-200">
                                            {row.indivisibileAvviso}
                                        </p>
                                    )}
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                        {visibleUnits.map((u) => (
                                            <div
                                                key={u.unitId}
                                                className={cn(
                                                    'rounded-xl px-3 py-2 text-xs border',
                                                    u.lotSegregato
                                                        ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800'
                                                        : 'bg-gray-50 dark:bg-gray-900/50 border-gray-200 dark:border-gray-700'
                                                )}
                                            >
                                                <p className="font-bold text-gray-900 dark:text-white">{u.unitName}</p>
                                                <p className="text-scout-green-dark dark:text-emerald-300 font-black">
                                                    {formatQuantityDisplay(u.quantita, row.unita)}
                                                </p>
                                                {u.requisiti.length > 0 && (
                                                    <p className="text-[10px] font-bold text-red-700 dark:text-red-300 mt-0.5">
                                                        {u.requisiti.join(', ')}
                                                    </p>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </section>
            )}

            {/* SEZIONE OGGI IN CUCINA: DOSI SCALATE E PASSAGGI */}
            <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-black text-gray-900 dark:text-white flex items-center gap-2">
                        <Flame size={18} className="text-scout-green" aria-hidden="true" />
                        <span>Oggi in cucina · Dosi e passaggi</span>
                    </h2>
                    <div className="flex gap-1.5 overflow-x-auto pb-1">
                        {dates.map((d, idx) => (
                            <button
                                key={d}
                                type="button"
                                onClick={() => setSelectedDay(d)}
                                className={cn(
                                    'min-h-[40px] px-3 rounded-xl text-xs font-bold border cursor-pointer shrink-0',
                                    selectedDay === d
                                        ? 'bg-scout-green text-white border-scout-green'
                                        : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'
                                )}
                            >
                                G{idx + 1} · {formatCompactDateIt(d)}
                            </button>
                        ))}
                    </div>
                </div>

                {daySlots.length === 0 ? (
                    <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-3xl p-6 text-center text-sm text-gray-500">
                        Nessun pasto preparato in cambusa per questa giornata.
                    </div>
                ) : (
                    <div className="space-y-4">
                        {daySlots.map((slot) => {
                            const att = resolveSlotAttendance(plan.branca, plan.configurazione, slot);
                            if (att.cookedPorzioni <= 0) return null;

                            const assigns = plan.configurazione.menuAssignments.filter(
                                (a) =>
                                    a.slotId === slot.id &&
                                    (selectedSquadrigliaId === 'tutte' || a.unitId === selectedSquadrigliaId || a.unitId === 'comune')
                            );

                            return assigns.map((assign) => {
                                const unitPortions =
                                    assign.unitId === 'comune'
                                        ? att.cookedPorzioni
                                        : att.perUnitCooked[assign.unitId] || att.cookedPorzioni;
                                const unitObj = units.find((u) => u.unitId === assign.unitId);
                                const lots = computeDietaryLots(
                                    unitPortions,
                                    plan.vincoliRiservati,
                                    assign.unitId === 'comune' ? undefined : assign.unitId
                                );

                                return (
                                    <article
                                        key={`${slot.id}_${assign.unitId}`}
                                        className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-3xl p-5 space-y-4 shadow-xs"
                                    >
                                        {assign.courses.map((course, cIdx) => {
                                            const recipe = course.recipeSnapshot || customMap.get(course.recipeId) || getRecipeById(course.recipeId);
                                            if (!recipe) return null;

                                            const potCap = plan.configurazione.cucina.capienzaPentolaPorzioni || recipe.maxPorzioniPerLotto;
                                            const needsBatches = potCap !== null && potCap > 0 && unitPortions > potCap;
                                            const batchCount = needsBatches && potCap ? Math.ceil(unitPortions / potCap) : 1;
                                            const totalWaterLiters = ((recipe.acquaPreparazioneMlPerPorzione || 0) * unitPortions) / 1000;

                                            return (
                                                <div key={course.courseId || cIdx} className="space-y-3">
                                                    <div className="flex flex-wrap items-start justify-between gap-3">
                                                        <div className="flex items-center gap-3">
                                                            <DishIllustration type={recipe.svgMotif} />
                                                            <div>
                                                                <p className="text-xs font-extrabold text-scout-green-dark dark:text-emerald-300 uppercase">
                                                                    {MEAL_NAMES[slot.meal]}
                                                                    {unitObj && units.length > 1 ? ` · ${unitObj.unitName}` : ''} · {unitPortions} porzioni
                                                                </p>
                                                                <h3 className={cn('font-black text-gray-900 dark:text-white', largeText ? 'text-2xl' : 'text-lg')}>
                                                                    {recipe.nome}
                                                                </h3>
                                                            </div>
                                                        </div>
                                                        {totalWaterLiters > 0 && (
                                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-sky-50 dark:bg-sky-950/50 text-sky-900 dark:text-sky-200 text-xs font-bold">
                                                                <Droplets size={14} /> Acqua cottura ~{totalWaterLiters.toFixed(1)} L
                                                            </span>
                                                        )}
                                                    </div>

                                                    {needsBatches && (
                                                        <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3.5 py-2 text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-2">
                                                            <AlertTriangle size={15} className="shrink-0" />
                                                            <span>
                                                                Capienza pentola ({potCap} porz.): dividi la cottura in {batchCount} cotte da ~{Math.ceil(unitPortions / batchCount)} porzioni.
                                                            </span>
                                                        </div>
                                                    )}

                                                    {/* Ingredienti per lotto */}
                                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                                        {lots.lots.map((lot) => {
                                                            const overrideEntry = course.lotOverrides?.[lot.lotKey];
                                                            const lotRecipe =
                                                                overrideEntry?.recipeSnapshot ||
                                                                (overrideEntry?.recipeId
                                                                    ? customMap.get(overrideEntry.recipeId) || getRecipeById(overrideEntry.recipeId)
                                                                    : recipe) ||
                                                                recipe;
                                                            const scale = lot.count / Math.max(1, lotRecipe.resaBasePorzioni);

                                                            return (
                                                                <div
                                                                    key={lot.lotKey}
                                                                    className={cn(
                                                                        'rounded-2xl p-3.5 border space-y-1.5',
                                                                        lot.isBase
                                                                            ? 'bg-gray-50 dark:bg-gray-900/50 border-gray-200 dark:border-gray-700'
                                                                            : 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-800'
                                                                    )}
                                                                >
                                                                    <p className="text-xs font-black text-gray-900 dark:text-white">
                                                                        {lot.isBase ? `Pentola base (${lot.count} porz.)` : `${lot.label} (${lot.count} porz. separate)`}
                                                                        {lotRecipe.id !== recipe.id && ` · ${lotRecipe.nome}`}
                                                                    </p>
                                                                    <ul className={cn('space-y-0.5 text-gray-800 dark:text-gray-200', largeText ? 'text-base' : 'text-xs')}>
                                                                        {lotRecipe.ingredienti.map((ing, i) => {
                                                                            const cat = getIngredientById(ing.ingredientId);
                                                                            const qty =
                                                                                ing.unita !== 'qb' && ing.quantitaPerResa
                                                                                    ? Math.round(ing.quantitaPerResa * scale * 10) / 10
                                                                                    : null;
                                                                            return (
                                                                                <li key={i} className="flex justify-between gap-2">
                                                                                    <span>{ing.nomeLibero || cat?.nome || ing.ingredientId}</span>
                                                                                    <strong className="tabular-nums">
                                                                                        {qty !== null && ing.unita && ing.unita !== 'qb'
                                                                                            ? formatQuantityDisplay(qty, ing.unita)
                                                                                            : 'q.b.'}
                                                                                    </strong>
                                                                                </li>
                                                                            );
                                                                        })}
                                                                    </ul>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>

                                                    {/* Passaggi */}
                                                    <ol className={cn('list-decimal pl-5 space-y-1 text-gray-700 dark:text-gray-200', largeText ? 'text-base font-medium' : 'text-xs')}>
                                                        {recipe.passaggi.map((stepTxt, sIdx) => (
                                                            <li key={sIdx}>{stepTxt}</li>
                                                        ))}
                                                    </ol>
                                                </div>
                                            );
                                        })}
                                    </article>
                                );
                            });
                        })}
                    </div>
                )}
            </section>
        </div>
    );
}
