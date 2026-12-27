import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
    ArrowLeft,
    CalendarClock,
    CookingPot,
    Printer,
    Edit3,
    ShoppingBasket,
    Utensils,
    Flame,
    AlertTriangle,
    ShieldCheck,
    WifiOff,
    Lock,
    UserPlus,
} from 'lucide-react';
import { getEventi } from '@/lib/calendario';
import { getAttrezziForEvento } from '@/lib/inventario';
import { getUser } from '@/lib/data';
import { isOnline } from '@/lib/offline';
import { formatDateRangeIt } from '@/lib/cambusa/dates';
import { validatePlanIssues } from '@/lib/cambusa/planDefaults';
import { calculateShoppingSummary, GroupPriceMemoryItem } from '@/lib/cambusa/shopping';
import { buildMinimizedShareText, ShareScope } from '@/lib/cambusa/exportPrint';
import {
    CambusaSyncConflict,
    getOfflineSnapshot,
    getPendingCambusaOps,
} from '@/lib/cambusa/offlineStore';
import {
    listGroupCustomRecipes,
    listGroupPriceMemory,
    loadCambusaPlanById,
    saveCambusaPlan,
    saveGroupCustomRecipe,
    wipeReservedConstraintsOnClose,
} from '@/lib/cambusa/service';
import { CambusaPlan, PersistedShoppingRowState, RecipeDefinition } from '@/lib/cambusa/types';
import { mapEventoAttrezziToKitchenSuggestions } from '@/lib/cambusa/inventoryBridge';
import { CambusaMenuView } from './CambusaMenuView';
import { CambusaSpesaView } from './CambusaSpesaView';
import { CambusaCampoView } from './CambusaCampoView';
import { CambusaPrintModal } from './CambusaPrintModal';
import { ExternalShareModal } from './components/ExternalShareModal';
import { GavettaScene } from './components/GavettaScene';
import { cn } from '@/lib/utils';

type TabKey = 'menu' | 'spesa' | 'campo';

export function CambusaPlanShell({ activeTab }: { activeTab: TabKey }) {
    const navigate = useNavigate();
    const { id: pianoId = '' } = useParams<{ id: string }>();

    const [loading, setLoading] = useState(true);
    const [errorState, setErrorState] = useState<'none' | 'offline_missing' | 'unauthorized' | 'not_found'>('none');
    const [plan, setPlan] = useState<CambusaPlan | null>(null);
    const [callerPermesso, setCallerPermesso] = useState<'creatore' | 'gestore' | 'solo_spesa'>('creatore');
    const [isOfflineView, setIsOfflineView] = useState(false);
    const [currentUserId, setCurrentUserId] = useState('');
    const [customRecipes, setCustomRecipes] = useState<RecipeDefinition[]>([]);
    const [priceMemory, setPriceMemory] = useState<GroupPriceMemoryItem[]>([]);
    const [syncConflicts, setSyncConflicts] = useState<CambusaSyncConflict[]>([]);
    const [hasOfflineCopy, setHasOfflineCopy] = useState(false);
    const [pendingOpsCount, setPendingOpsCount] = useState(0);
    const [calendarDriftNotice, setCalendarDriftNotice] = useState<string | null>(null);
    const [saveError, setSaveError] = useState<string | null>(null);

    const [printModalConfig, setPrintModalConfig] = useState<{ open: boolean; scope?: ShareScope; unitId?: string }>({
        open: false,
    });
    const [printDocContent, setPrintDocContent] = useState<{ scope: ShareScope; unitId?: string }>({
        scope: 'lista_spesa',
    });
    const [showExternalShareModal, setShowExternalShareModal] = useState(false);

    const loadAll = useCallback(async () => {
        if (!pianoId) return;
        setLoading(true);
        setErrorState('none');
        try {
            const user = await getUser().catch(() => null);
            const uid = user?.id || '';
            const gid = user?.groupId ? String(user.groupId) : '';
            setCurrentUserId(uid);

            const [loaded, recipes, prices] = await Promise.all([
                loadCambusaPlanById(pianoId),
                listGroupCustomRecipes(),
                listGroupPriceMemory(),
            ]);

            if (loaded.status === 'offline_not_available') {
                setErrorState('offline_missing');
                setPlan(null);
                return;
            }
            if (loaded.status === 'unauthorized') {
                setErrorState('unauthorized');
                setPlan(null);
                return;
            }
            if (loaded.status === 'not_found' || !loaded.plan) {
                setErrorState('not_found');
                setPlan(null);
                return;
            }

            const perm = loaded.callerPermesso || 'creatore';
            if (perm === 'solo_spesa' && activeTab !== 'spesa') {
                navigate(`/cambusa/${pianoId}/spesa`, { replace: true });
                return;
            }

            let nextPlan = loaded.plan;
            if (perm !== 'solo_spesa' && nextPlan.eventoId && isOnline()) {
                const [events, rels] = await Promise.all([
                    getEventi().catch(() => []),
                    getAttrezziForEvento(nextPlan.eventoId).catch(() => []),
                ]);
                const ev = events.find((e) => e.id === nextPlan.eventoId);
                if (!ev) {
                    setCalendarDriftNotice('L’evento di calendario collegato non esiste più. Questa cambusa resta salvata in autonomia.');
                } else if (
                    ev.dataInizio !== nextPlan.dataInizio ||
                    (ev.dataFine || ev.dataInizio) !== nextPlan.dataFine
                ) {
                    setCalendarDriftNotice(
                        `L’evento in calendario è stato spostato (${ev.dataInizio}). Verifica date e pasti della cambusa.`
                    );
                } else {
                    setCalendarDriftNotice(null);
                }
                const gear = mapEventoAttrezziToKitchenSuggestions(rels);
                if (gear.length > 0 && nextPlan.configurazione.cucina.inventarioLinks.length === 0) {
                    nextPlan = {
                        ...nextPlan,
                        configurazione: {
                            ...nextPlan.configurazione,
                            cucina: { ...nextPlan.configurazione.cucina, inventarioLinks: gear },
                        },
                    };
                }
            }

            setPlan(nextPlan);
            setCallerPermesso(perm);
            setIsOfflineView(loaded.status === 'offline_snapshot');
            setCustomRecipes(recipes);
            setPriceMemory(prices);
            setSyncConflicts(loaded.syncResult?.conflicts || []);
            if (uid && gid) {
                setHasOfflineCopy(Boolean(getOfflineSnapshot(uid, gid, pianoId)));
                setPendingOpsCount(getPendingCambusaOps(uid, gid, pianoId).length);
            }
        } finally {
            setLoading(false);
        }
    }, [pianoId, activeTab, navigate]);

    useEffect(() => {
        void loadAll();
        const handleNet = () => {
            if (isOnline()) void loadAll();
        };
        window.addEventListener('online', handleNet);
        return () => window.removeEventListener('online', handleNet);
    }, [loadAll]);

    const summary = useMemo(
        () => (plan ? calculateShoppingSummary(plan, customRecipes, priceMemory) : null),
        [plan, customRecipes, priceMemory]
    );

    const issues = useMemo(
        () => (plan && summary && callerPermesso !== 'solo_spesa' ? validatePlanIssues(plan, summary) : []),
        [plan, summary, callerPermesso]
    );

    const printPayload = useMemo(() => {
        if (!plan || !summary) return null;
        return buildMinimizedShareText({
            plan,
            summary,
            scope: callerPermesso === 'solo_spesa' ? 'lista_spesa' : printDocContent.scope,
            unitId: printDocContent.unitId,
            customRecipes,
        });
    }, [plan, summary, callerPermesso, printDocContent, customRecipes]);

    const handleSavePlan = async (nextPlan: CambusaPlan): Promise<boolean> => {
        setSaveError(null);
        const nextSummary = calculateShoppingSummary(nextPlan, customRecipes, priceMemory);
        const res = await saveCambusaPlan(nextPlan, nextSummary);
        if (res.ok) {
            setPlan(res.plan);
            return true;
        } else {
            setSaveError(res.error);
            return false;
        }
    };

    const handleRowStateChange = (chiaveRiga: string, state: PersistedShoppingRowState) => {
        setPlan((prev) =>
            prev
                ? {
                      ...prev,
                      configurazione: {
                          ...prev.configurazione,
                          shoppingRowStates: {
                              ...prev.configurazione.shoppingRowStates,
                              [chiaveRiga]: state,
                          },
                      },
                  }
                : prev
        );
        if (currentUserId && plan?.groupId) {
            setPendingOpsCount(getPendingCambusaOps(currentUserId, plan.groupId, plan.id).length);
        }
    };

    const handleCloseAndWipeReserved = async () => {
        if (!plan || callerPermesso === 'solo_spesa' || !isOnline()) return;
        if (!confirm('Vuoi chiudere questa cambusa e rimuovere tutti i vincoli alimentari riservati?')) return;
        await wipeReservedConstraintsOnClose(plan.id);
        await handleSavePlan({
            ...plan,
            stato: 'archiviato',
            vincoliRiservati: {
                verificaStaffStato: 'da_verificare',
                verificaStaffAt: null,
                verificaStaffBy: null,
                vincoli: [],
                sovrapposizioni: [],
            },
        });
        navigate('/cambusa');
    };

    if (loading) {
        return (
            <div className="max-w-5xl mx-auto p-8 text-center text-sm text-gray-500 dark:text-gray-400">
                Apertura cambusa in corso...
            </div>
        );
    }

    if (errorState !== 'none' || !plan || !summary) {
        const msg =
            errorState === 'offline_missing'
                ? 'Apri questa cambusa con la rete per renderla disponibile qui'
                : errorState === 'unauthorized'
                ? 'Non hai i permessi per accedere a questa cambusa.'
                : 'Cambusa non trovata.';
        return (
            <div className="max-w-xl mx-auto bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-3xl p-6 text-center space-y-4">
                <p className="text-sm font-bold text-gray-900 dark:text-white">{msg}</p>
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

    const isOnlyShop = callerPermesso === 'solo_spesa';

    return (
        <>
            <div className="max-w-6xl mx-auto space-y-5 pb-12 no-print">
                {/* Header Piano */}
                <header className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-3xl p-4 sm:p-5 space-y-4 shadow-xs">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="flex items-center gap-3.5 min-w-0">
                            <button
                                type="button"
                                onClick={() => navigate('/cambusa')}
                                className="min-w-[44px] min-h-[44px] rounded-xl border border-gray-200 dark:border-gray-700 flex items-center justify-center hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer shrink-0"
                                aria-label="Torna a Cambusa"
                            >
                                <ArrowLeft size={18} />
                            </button>
                            <GavettaScene
                                branca={plan.branca}
                                mood={activeTab === 'campo' ? 'cooking' : activeTab === 'spesa' ? 'packed' : 'open'}
                                compact
                                className="hidden sm:inline-flex"
                            />
                            <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-scout-green/10 text-scout-green-dark dark:bg-emerald-950/50 dark:text-emerald-300 text-[11px] font-black">
                                        <CookingPot size={12} /> {plan.branca}
                                    </span>
                                    <span className="text-xs font-bold text-gray-500 dark:text-gray-400">
                                        {formatDateRangeIt(plan.dataInizio, plan.dataFine)} · Rev. {plan.revisione}
                                    </span>
                                    {isOfflineView && (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 text-[11px] font-bold">
                                            <WifiOff size={12} /> Offline locale
                                        </span>
                                    )}
                                    {isOnlyShop && (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-sky-100 text-sky-900 text-[11px] font-bold">
                                            <Lock size={12} /> Solo lista spesa
                                        </span>
                                    )}
                                </div>
                                <h1 className="text-xl sm:text-2xl font-black text-gray-900 dark:text-white truncate">
                                    {plan.titolo}
                                </h1>
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            {!isOnlyShop && !isOfflineView && (
                                <button
                                    type="button"
                                    onClick={() => navigate(`/cambusa/${plan.id}/modifica`)}
                                    className="min-h-[44px] px-3.5 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                    <Edit3 size={15} /> Impostazioni guidate
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => setPrintModalConfig({ open: true })}
                                className="min-h-[44px] px-3.5 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                                <Printer size={15} /> Stampa / Condividi
                            </button>
                            {!isOnlyShop && !isOfflineView && (
                                <button
                                    type="button"
                                    onClick={() => setShowExternalShareModal(true)}
                                    className="min-h-[44px] px-3.5 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50/70 dark:bg-emerald-950/40 text-scout-green-dark dark:text-emerald-200 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer hover:bg-emerald-100/70 dark:hover:bg-emerald-950/60"
                                >
                                    <UserPlus size={15} /> Esterni / Genitori
                                </button>
                            )}
                            {!isOnlyShop && !isOfflineView && (
                                <button
                                    type="button"
                                    onClick={() => void handleCloseAndWipeReserved()}
                                    className="min-h-[44px] px-3.5 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold text-gray-700 dark:text-gray-200 inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                    <ShieldCheck size={15} /> Chiudi e pulisci vincoli
                                </button>
                            )}
                        </div>
                    </div>

                {/* Avviso disallineamento evento calendario */}
                    {calendarDriftNotice && (
                        <div className="rounded-2xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-sky-900 dark:text-sky-200">
                            <span className="inline-flex items-center gap-1.5">
                                <CalendarClock size={15} /> {calendarDriftNotice}
                            </span>
                            <button
                                type="button"
                                onClick={() => navigate(`/cambusa/${plan.id}/modifica`)}
                                className="underline font-extrabold cursor-pointer"
                            >
                                Rivedi date e pasti
                            </button>
                        </div>
                    )}

                    {saveError && (
                        <div
                            role="alert"
                            className="rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-bold text-red-800 dark:text-red-200"
                        >
                            <span>{saveError}</span>
                            <button type="button" onClick={() => setSaveError(null)} className="underline cursor-pointer">
                                Chiudi
                            </button>
                        </div>
                    )}

                    {/* 3 Schede collegate (solo Spesa se solo_spesa) */}
                    {!isOnlyShop && (
                        <nav aria-label="Sezioni cambusa" className="grid grid-cols-3 gap-2 pt-1">
                            <Link
                                to={`/cambusa/${plan.id}/menu`}
                                className={cn(
                                    'min-h-[44px] px-3 rounded-2xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 border transition-colors',
                                    activeTab === 'menu'
                                        ? 'bg-scout-green text-white border-scout-green shadow-xs'
                                        : 'bg-gray-100 dark:bg-gray-900 text-gray-900 dark:text-gray-100 border-gray-300 dark:border-gray-600 hover:bg-gray-200 dark:hover:bg-gray-700'
                                )}
                            >
                                <Utensils size={16} aria-hidden="true" />
                                <span>Menu</span>
                            </Link>
                            <Link
                                to={`/cambusa/${plan.id}/spesa`}
                                className={cn(
                                    'min-h-[44px] px-3 rounded-2xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 border transition-colors',
                                    activeTab === 'spesa'
                                        ? 'bg-scout-green text-white border-scout-green shadow-xs'
                                        : 'bg-gray-100 dark:bg-gray-900 text-gray-900 dark:text-gray-100 border-gray-300 dark:border-gray-600 hover:bg-gray-200 dark:hover:bg-gray-700'
                                )}
                            >
                                <ShoppingBasket size={16} aria-hidden="true" />
                                <span>Spesa</span>
                            </Link>
                            <Link
                                to={`/cambusa/${plan.id}/campo`}
                                className={cn(
                                    'min-h-[44px] px-3 rounded-2xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 border transition-colors',
                                    activeTab === 'campo'
                                        ? 'bg-scout-green text-white border-scout-green shadow-xs'
                                        : 'bg-gray-100 dark:bg-gray-900 text-gray-900 dark:text-gray-100 border-gray-300 dark:border-gray-600 hover:bg-gray-200 dark:hover:bg-gray-700'
                                )}
                            >
                                <Flame size={16} aria-hidden="true" />
                                <span>Al campo</span>
                            </Link>
                        </nav>
                    )}
                </header>

                {/* Banner problemi urgenti / Risolvi */}
                {issues.length > 0 && (
                    <section className="rounded-3xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-800 p-4 space-y-2">
                        <h2 className="text-xs font-black uppercase tracking-wide text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                            <AlertTriangle size={15} /> Da risolvere o confermare ({issues.length})
                        </h2>
                        <div className="space-y-1.5">
                            {issues.slice(0, 3).map((iss) => (
                                <div key={iss.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <span className="font-bold text-amber-950 dark:text-amber-100">
                                        {iss.titolo}: <span className="font-normal">{iss.descrizione}</span>
                                    </span>
                                    {iss.targetView && !isOfflineView && (
                                        <button
                                            type="button"
                                            onClick={() => navigate(`/cambusa/${plan.id}/${iss.targetView}`)}
                                            className="px-3 py-1 rounded-lg bg-amber-600 text-white font-bold cursor-pointer"
                                        >
                                            Risolvi
                                        </button>
                                    )}
                                </div>
                            ))}
                        </div>
                    </section>
                )}

                {/* Contenuto della scheda attiva */}
                {activeTab === 'menu' && !isOnlyShop && (
                    <CambusaMenuView
                        plan={plan}
                        summary={summary}
                        customRecipes={customRecipes}
                        priceMemory={priceMemory}
                        isOfflineView={isOfflineView}
                        onSavePlan={handleSavePlan}
                        onSaveCustomRecipe={async (rec) => {
                            const saved = await saveGroupCustomRecipe(rec);
                            if (saved) setCustomRecipes((prev) => [...prev.filter((r) => r.id !== saved.id), saved]);
                            return saved;
                        }}
                    />
                )}

                {activeTab === 'spesa' && (
                    <CambusaSpesaView
                        plan={plan}
                        summary={summary}
                        currentUserId={currentUserId}
                        callerPermesso={callerPermesso}
                        hasOfflineCopy={hasOfflineCopy}
                        pendingOpsCount={pendingOpsCount}
                        syncConflicts={syncConflicts}
                        onSavePlan={handleSavePlan}
                        onRowStateChange={handleRowStateChange}
                        onConflictResolved={(opId) => {
                            setSyncConflicts((prev) => prev.filter((c) => c.op.opId !== opId));
                            void loadAll();
                        }}
                        onOfflineCopyChange={setHasOfflineCopy}
                    />
                )}

                {activeTab === 'campo' && !isOnlyShop && (
                    <CambusaCampoView
                        plan={plan}
                        summary={summary}
                        customRecipes={customRecipes}
                        priceMemory={priceMemory}
                        isOfflineView={isOfflineView}
                        onOpenPrintModal={(scope, unitId) => {
                            setPrintDocContent({ scope, unitId });
                            setPrintModalConfig({ open: true, scope, unitId });
                        }}
                        onSavePlan={handleSavePlan}
                    />
                )}
            </div>

            {showExternalShareModal && (
                <ExternalShareModal
                    pianoId={plan.id}
                    planTitle={plan.titolo}
                    onClose={() => setShowExternalShareModal(false)}
                />
            )}

            {printModalConfig.open && (
                <CambusaPrintModal
                    plan={plan}
                    summary={summary}
                    customRecipes={customRecipes}
                    callerPermesso={callerPermesso}
                    initialScope={printModalConfig.scope}
                    initialUnitId={printModalConfig.unitId}
                    onSelectPrintContent={(scope, unitId) => setPrintDocContent({ scope, unitId })}
                    onClose={() => setPrintModalConfig({ open: false })}
                />
            )}

            {/* Area A4 stampabile pulita (nascosta a schermo, mostrata solo in @media print) */}
            {printPayload && (
                <section className="print-cambusa hidden print:block" aria-hidden="true">
                    <div className="page-container space-y-4">
                        <div className="border-b-2 border-gray-800 pb-2">
                            <h1 className="text-xl font-black text-gray-900">{printPayload.title}</h1>
                            <p className="text-xs text-gray-600">
                                {plan.branca} · {formatDateRangeIt(plan.dataInizio, plan.dataFine)} · Revisione {plan.revisione}
                            </p>
                        </div>
                        {printPayload.limitedNotice && (
                            <p className="text-xs font-bold border border-gray-400 p-2 rounded">
                                {printPayload.limitedNotice}
                            </p>
                        )}
                        <pre className="whitespace-pre-wrap text-xs font-sans leading-relaxed text-gray-900">
                            {printPayload.text}
                        </pre>
                    </div>
                </section>
            )}
        </>
    );
}
