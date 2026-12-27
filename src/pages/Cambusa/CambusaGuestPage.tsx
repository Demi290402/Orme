import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
    CookingPot,
    Flame,
    Lock,
    Printer,
    RefreshCw,
    ShieldCheck,
    ShoppingBasket,
    Utensils,
    WifiOff,
} from 'lucide-react';
import { formatDateRangeIt } from '@/lib/cambusa/dates';
import { buildMinimizedShareText, ShareScope } from '@/lib/cambusa/exportPrint';
import { calculateShoppingSummary } from '@/lib/cambusa/shopping';
import {
    buildGuestOnlyShopSummary,
    ExternalShareScope,
    GuestRawSpesaRow,
    guestSavePlan,
    guestSyncCheckoff,
    loadGuestCambusaByToken,
} from '@/lib/cambusa/externalShareService';
import { CambusaPlan, PersistedShoppingRowState, RecipeDefinition } from '@/lib/cambusa/types';
import { CambusaMenuView } from './CambusaMenuView';
import { CambusaSpesaView } from './CambusaSpesaView';
import { CambusaCampoView } from './CambusaCampoView';
import { CambusaPrintModal } from './CambusaPrintModal';
import { GavettaScene } from './components/GavettaScene';
import { cn } from '@/lib/utils';

type GuestTab = 'menu' | 'spesa' | 'campo';

/**
 * Pagina completamente isolata per collaboratori esterni alla Comunità Capi
 * (genitori o cambusieri invitati tramite link segreto a scadenza).
 *
 * Montata FUORI da <Layout /> e <ProtectedRoute>: non contiene alcun link,
 * navigazione o chiamata ad altre sezioni/dati di Orme.
 */
export default function CambusaGuestPage() {
    const { token = '' } = useParams<{ token: string }>();

    const [loading, setLoading] = useState(true);
    const [status, setStatus] = useState<'ok' | 'invalid_or_expired' | 'offline'>('ok');
    const [shareMeta, setShareMeta] = useState<{
        label: string;
        scope: ExternalShareScope;
        expiresAt: string;
    } | null>(null);
    const [plan, setPlan] = useState<CambusaPlan | null>(null);
    const [rawRows, setRawRows] = useState<GuestRawSpesaRow[]>([]);
    const [localGuestRecipes, setLocalGuestRecipes] = useState<RecipeDefinition[]>([]);
    const [activeTab, setActiveTab] = useState<GuestTab>('spesa');
    const [saveError, setSaveError] = useState<string | null>(null);
    const [printModalConfig, setPrintModalConfig] = useState<{
        open: boolean;
        scope?: ShareScope;
        unitId?: string;
    }>({ open: false });
    const [printDocContent, setPrintDocContent] = useState<{
        scope: ShareScope;
        unitId?: string;
    }>({ scope: 'lista_spesa' });

    const loadGuestPlan = useCallback(async () => {
        setLoading(true);
        setSaveError(null);
        try {
            const res = await loadGuestCambusaByToken(token);
            setStatus(res.status);
            if (res.status !== 'ok' || !res.plan || !res.share) {
                setPlan(null);
                setShareMeta(null);
                setRawRows([]);
                return;
            }
            setPlan(res.plan);
            setShareMeta(res.share);
            setRawRows(res.rawRows || []);
            setActiveTab(res.share.scope === 'menu_e_spesa' ? 'menu' : 'spesa');
        } finally {
            setLoading(false);
        }
    }, [token]);

    useEffect(() => {
        void loadGuestPlan();
    }, [loadGuestPlan]);

    const isOnlyShop = shareMeta?.scope === 'solo_spesa';

    const summary = useMemo(() => {
        if (!plan) return null;
        if (isOnlyShop) {
            return buildGuestOnlyShopSummary(plan, rawRows);
        }
        return calculateShoppingSummary(plan, localGuestRecipes, []);
    }, [plan, isOnlyShop, rawRows, localGuestRecipes]);

    const printPayload = useMemo(() => {
        if (!plan || !summary) return null;
        return buildMinimizedShareText({
            plan,
            summary,
            scope: isOnlyShop ? 'lista_spesa' : printDocContent.scope,
            unitId: printDocContent.unitId,
            customRecipes: localGuestRecipes,
        });
    }, [plan, summary, isOnlyShop, printDocContent, localGuestRecipes]);

    const handleGuestSavePlan = async (nextPlan: CambusaPlan): Promise<boolean> => {
        setSaveError(null);
        const nextSummary = isOnlyShop
            ? buildGuestOnlyShopSummary(nextPlan, rawRows)
            : calculateShoppingSummary(nextPlan, localGuestRecipes, []);
        const res = await guestSavePlan(token, nextPlan, nextSummary);
        if (res.ok) {
            setPlan(res.plan);
            setRawRows(res.rawRows);
            return true;
        }
        setSaveError(res.error);
        return false;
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
    };

    if (loading) {
        return (
            <div className="min-h-screen bg-[#FAF8F4] dark:bg-gray-950 flex flex-col items-center justify-center p-6 text-center gap-3">
                <div className="w-10 h-10 border-[3px] border-scout-green border-t-transparent rounded-full animate-spin" />
                <p className="text-sm font-bold text-gray-600 dark:text-gray-300">
                    Verifica link cambusa condivisa...
                </p>
            </div>
        );
    }

    if (status === 'offline') {
        return (
            <div className="min-h-screen bg-[#FAF8F4] dark:bg-gray-950 flex items-center justify-center p-4">
                <div className="max-w-md w-full bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-3xl p-6 text-center space-y-4 shadow-sm">
                    <WifiOff size={34} className="mx-auto text-amber-600" aria-hidden="true" />
                    <h1 className="text-lg font-black text-gray-900 dark:text-white">
                        Connessione necessaria
                    </h1>
                    <p className="text-sm text-gray-600 dark:text-gray-300">
                        Per aprire una cambusa condivisa come collaboratore esterno serve una connessione internet attiva.
                    </p>
                    <button
                        type="button"
                        onClick={() => void loadGuestPlan()}
                        className="min-h-[44px] px-5 rounded-xl bg-scout-green text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
                    >
                        <RefreshCw size={15} /> Riprova
                    </button>
                </div>
            </div>
        );
    }

    if (status !== 'ok' || !plan || !shareMeta || !summary) {
        return (
            <div className="min-h-screen bg-[#FAF8F4] dark:bg-gray-950 flex items-center justify-center p-4">
                <div className="max-w-md w-full bg-white dark:bg-gray-900 border border-red-200 dark:border-red-900 rounded-3xl p-6 text-center space-y-3 shadow-sm">
                    <Lock size={34} className="mx-auto text-red-600 dark:text-red-400" aria-hidden="true" />
                    <h1 className="text-lg font-black text-gray-900 dark:text-white">
                        Accesso non consentito
                    </h1>
                    <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed">
                        Questo link non è valido, è scaduto oppure è stato revocato dalla Comunità Capi. Chiedi allo staff un nuovo link di collaborazione per la cambusa.
                    </p>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-[#FAF8F4] dark:bg-gray-950 text-gray-900 dark:text-gray-100">
            <main className="max-w-6xl mx-auto px-3 sm:px-5 py-5 sm:py-6 space-y-5 pb-20 no-print">
                {/* Fascia sicurezza accesso isolato */}
                <div className="rounded-2xl bg-emerald-50/90 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-extrabold text-emerald-950 dark:text-emerald-200">
                        <ShieldCheck size={15} className="text-scout-green shrink-0" aria-hidden="true" />
                        <span>Orme · Collaborazione esterna: {shareMeta.label}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 font-bold text-emerald-800 dark:text-emerald-300">
                        <Lock size={12} aria-hidden="true" />
                        <span>
                            {isOnlyShop ? 'Solo Lista Spesa' : 'Menu + Spesa'} · Accesso limitato a questo evento
                        </span>
                    </span>
                </div>

                {/* Header evento condiviso */}
                <header className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-3xl p-4 sm:p-5 space-y-4 shadow-xs">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="flex items-center gap-3.5 min-w-0">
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
                                </div>
                                <h1 className="text-xl sm:text-2xl font-black text-gray-900 dark:text-white truncate">
                                    {plan.titolo}
                                </h1>
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                onClick={() => void loadGuestPlan()}
                                className="min-h-[44px] px-3.5 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                                <RefreshCw size={14} /> Aggiorna
                            </button>
                            <button
                                type="button"
                                onClick={() => setPrintModalConfig({ open: true })}
                                className="min-h-[44px] px-3.5 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                                <Printer size={15} /> Stampa / WhatsApp
                            </button>
                        </div>
                    </div>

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

                    {/* Navigazione interna all'evento (solo se scope === 'menu_e_spesa') */}
                    {!isOnlyShop && (
                        <nav aria-label="Sezioni cambusa condivisa" className="grid grid-cols-3 gap-2 pt-1">
                            <button
                                type="button"
                                onClick={() => setActiveTab('menu')}
                                className={cn(
                                    'min-h-[44px] px-3 rounded-2xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 border transition-colors cursor-pointer',
                                    activeTab === 'menu'
                                        ? 'bg-scout-green text-white border-scout-green shadow-xs'
                                        : 'bg-gray-100 dark:bg-gray-900 text-gray-900 dark:text-gray-100 border-gray-300 dark:border-gray-600'
                                )}
                            >
                                <Utensils size={16} aria-hidden="true" />
                                <span>Menu</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab('spesa')}
                                className={cn(
                                    'min-h-[44px] px-3 rounded-2xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 border transition-colors cursor-pointer',
                                    activeTab === 'spesa'
                                        ? 'bg-scout-green text-white border-scout-green shadow-xs'
                                        : 'bg-gray-100 dark:bg-gray-900 text-gray-900 dark:text-gray-100 border-gray-300 dark:border-gray-600'
                                )}
                            >
                                <ShoppingBasket size={16} aria-hidden="true" />
                                <span>Spesa</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab('campo')}
                                className={cn(
                                    'min-h-[44px] px-3 rounded-2xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 border transition-colors cursor-pointer',
                                    activeTab === 'campo'
                                        ? 'bg-scout-green text-white border-scout-green shadow-xs'
                                        : 'bg-gray-100 dark:bg-gray-900 text-gray-900 dark:text-gray-100 border-gray-300 dark:border-gray-600'
                                )}
                            >
                                <Flame size={16} aria-hidden="true" />
                                <span>Al campo</span>
                            </button>
                        </nav>
                    )}
                </header>

                {/* Contenuto della scheda attiva */}
                {!isOnlyShop && activeTab === 'menu' && (
                    <CambusaMenuView
                        plan={plan}
                        summary={summary}
                        customRecipes={localGuestRecipes}
                        priceMemory={[]}
                        isOfflineView={false}
                        allowRemoteAi={false}
                        onNavigateToSpesa={() => setActiveTab('spesa')}
                        onSavePlan={handleGuestSavePlan}
                        onSaveCustomRecipe={async (rec) => {
                            setLocalGuestRecipes((prev) => [...prev.filter((r) => r.id !== rec.id), rec]);
                            return rec;
                        }}
                    />
                )}

                {(isOnlyShop || activeTab === 'spesa') && (
                    <CambusaSpesaView
                        plan={plan}
                        summary={summary}
                        currentUserId=""
                        callerPermesso={isOnlyShop ? 'solo_spesa' : 'gestore'}
                        hasOfflineCopy={false}
                        pendingOpsCount={0}
                        syncConflicts={[]}
                        isGuestMode={true}
                        onGuestSyncCheckoff={(params) =>
                            guestSyncCheckoff({
                                token,
                                ...params,
                            })
                        }
                        onSavePlan={handleGuestSavePlan}
                        onRowStateChange={handleRowStateChange}
                        onConflictResolved={() => void loadGuestPlan()}
                        onOfflineCopyChange={() => {}}
                    />
                )}

                {!isOnlyShop && activeTab === 'campo' && (
                    <CambusaCampoView
                        plan={plan}
                        summary={summary}
                        customRecipes={localGuestRecipes}
                        priceMemory={[]}
                        isOfflineView={false}
                        onOpenPrintModal={(scope, unitId) => {
                            setPrintDocContent({ scope, unitId });
                            setPrintModalConfig({ open: true, scope, unitId });
                        }}
                        onSavePlan={handleGuestSavePlan}
                    />
                )}
            </main>

            {printModalConfig.open && (
                <CambusaPrintModal
                    plan={plan}
                    summary={summary}
                    customRecipes={localGuestRecipes}
                    callerPermesso={isOnlyShop ? 'solo_spesa' : 'gestore'}
                    initialScope={printModalConfig.scope}
                    initialUnitId={printModalConfig.unitId}
                    onSelectPrintContent={(scope, unitId) => setPrintDocContent({ scope, unitId })}
                    onClose={() => setPrintModalConfig({ open: false })}
                />
            )}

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
        </div>
    );
}
