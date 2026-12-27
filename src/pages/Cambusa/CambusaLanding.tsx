import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    CalendarDays,
    Plus,
    ArrowRight,
    Copy,
    Trash2,
    Edit3,
    ShoppingBasket,
    CookingPot,
    WifiOff,
    CheckCircle2,
    Archive,
    Lock,
} from 'lucide-react';
import { getEventi, EventoCalendario, getColorByBranca } from '@/lib/calendario';
import { getUser } from '@/lib/data';
import { isOnline } from '@/lib/offline';
import { formatDateRangeIt } from '@/lib/cambusa/dates';
import {
    CambusaPlanListEntry,
    deleteCambusaPlan,
    listAccessibleCambusaPlans,
    loadCambusaPlanById,
    saveCambusaPlan,
} from '@/lib/cambusa/service';
import { duplicateCambusaPlan } from '@/lib/cambusa/planDefaults';
import { calculateShoppingSummary } from '@/lib/cambusa/shopping';
import { cn } from '@/lib/utils';

const STATUS_BADGES: Record<CambusaPlanListEntry['stato'], { label: string; cls: string }> = {
    bozza: { label: 'Bozza', cls: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200' },
    confermato: { label: 'Menu pronto', cls: 'bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-200' },
    in_spesa: { label: 'In spesa', cls: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200' },
    in_campo: { label: 'Al campo', cls: 'bg-purple-100 text-purple-900 dark:bg-purple-950/60 dark:text-purple-200' },
    archiviato: { label: 'Archiviata', cls: 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200' },
};

export function CambusaLanding() {
    const navigate = useNavigate();
    const [plans, setPlans] = useState<CambusaPlanListEntry[]>([]);
    const [events, setEvents] = useState<EventoCalendario[]>([]);
    const [loading, setLoading] = useState(true);
    const [online, setOnline] = useState(() => isOnline());
    const [feedback, setFeedback] = useState<string | null>(null);
    const [busyId, setBusyId] = useState<string | null>(null);

    const refreshData = async () => {
        setLoading(true);
        try {
            const today = new Date();
            const todayYmd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
            const [loadedPlans, loadedEvents] = await Promise.all([
                listAccessibleCambusaPlans(),
                isOnline() ? getEventi().catch(() => []) : Promise.resolve([]),
            ]);
            setPlans(loadedPlans);
            setEvents(
                loadedEvents
                    .filter((ev) => (ev.dataFine || ev.dataInizio) >= todayYmd)
                    .sort((a, b) => a.dataInizio.localeCompare(b.dataInizio))
                    .slice(0, 6)
            );
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        void refreshData();
        const handleNet = () => {
            setOnline(isOnline());
            void refreshData();
        };
        window.addEventListener('online', handleNet);
        window.addEventListener('offline', handleNet);
        return () => {
            window.removeEventListener('online', handleNet);
            window.removeEventListener('offline', handleNet);
        };
    }, []);

    const activePlans = plans.filter((p) => p.stato !== 'archiviato');
    const archivedPlans = plans.filter((p) => p.stato === 'archiviato');

    const priorityPlan =
        activePlans.find((p) => p.stato === 'in_spesa') ||
        activePlans.find((p) => p.stato === 'in_campo') ||
        activePlans[0] ||
        null;

    const getPriorityDestination = (p: CambusaPlanListEntry) => {
        if (p.callerPermesso === 'solo_spesa' || p.stato === 'in_spesa') return `/cambusa/${p.id}/spesa`;
        if (p.stato === 'in_campo') return `/cambusa/${p.id}/campo`;
        return `/cambusa/${p.id}/menu`;
    };

    const handleOpenPlan = (p: CambusaPlanListEntry, targetPath?: string) => {
        if (!online && !p.hasOfflineCopy) {
            setFeedback('Apri questa cambusa con la rete per renderla disponibile qui');
            return;
        }
        navigate(targetPath || getPriorityDestination(p));
    };

    const handleDuplicate = async (p: CambusaPlanListEntry) => {
        if (!online) {
            setFeedback('Serve la rete per duplicare una cambusa.');
            return;
        }
        setBusyId(p.id);
        setFeedback(null);
        try {
            const user = await getUser();
            const res = await loadCambusaPlanById(p.id);
            if ((res.status !== 'ok' && res.status !== 'offline_snapshot') || !res.plan || !user?.id) {
                setFeedback('Impossibile aprire il piano da duplicare.');
                return;
            }
            const copy = duplicateCambusaPlan(res.plan, user.id);
            const sum = calculateShoppingSummary(copy);
            const saved = await saveCambusaPlan(copy, sum);
            if (saved.ok) {
                navigate(`/cambusa/${saved.plan.id}/modifica`);
            } else {
                setFeedback(saved.error || 'Errore durante la duplicazione.');
            }
        } finally {
            setBusyId(null);
        }
    };

    const handleDelete = async (p: CambusaPlanListEntry) => {
        if (!online) {
            setFeedback('Serve la rete per eliminare una cambusa.');
            return;
        }
        if (!confirm(`Vuoi davvero eliminare «${p.titolo}»?`)) return;
        setBusyId(p.id);
        try {
            const ok = await deleteCambusaPlan(p.id);
            if (ok) {
                await refreshData();
            } else {
                setFeedback('Permessi insufficienti per eliminare questa cambusa (solo creatore o Capo Gruppo).');
            }
        } finally {
            setBusyId(null);
        }
    };

    return (
        <div className="max-w-5xl mx-auto space-y-6 pb-8 cambusa-step-enter">
            {!online && (
                <div
                    role="status"
                    className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-4 py-3 flex items-center gap-3 text-xs sm:text-sm font-bold text-amber-900 dark:text-amber-200"
                >
                    <WifiOff size={18} className="shrink-0" aria-hidden="true" />
                    <span>
                        Modalità offline · Visibili solo le cambuse salvate esplicitamente su questo dispositivo.
                    </span>
                </div>
            )}

            {feedback && (
                <div
                    role="status"
                    className="rounded-2xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 px-4 py-3 flex items-center justify-between gap-3 text-xs sm:text-sm font-bold text-sky-900 dark:text-sky-200"
                >
                    <span>{feedback}</span>
                    <button
                        type="button"
                        onClick={() => setFeedback(null)}
                        className="underline text-xs font-extrabold cursor-pointer min-h-[36px] px-2"
                    >
                        Chiudi
                    </button>
                </div>
            )}

            {/* Hero Cambusa */}
            <section className="bg-[#FAF8F4] dark:bg-gray-800 border border-emerald-200/80 dark:border-gray-700 rounded-3xl p-5 sm:p-7 shadow-xs overflow-hidden space-y-5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-5 min-w-0">
                        <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-3xl bg-white border border-amber-200/80 shadow-sm p-2 mx-auto sm:mx-0 shrink-0 flex items-center justify-center">
                            <img
                                src="/images/cambusa/mascot-sacca.jpg"
                                alt="Mascotte sacca della cambusa Orme"
                                className="w-full h-full object-contain rounded-2xl cambusa-bag-bob"
                            />
                        </div>
                        <div className="space-y-2 text-center sm:text-left min-w-0">
                            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-scout-green/12 text-scout-green-dark dark:bg-emerald-950/60 dark:text-emerald-300 text-xs font-extrabold">
                                <CookingPot size={15} aria-hidden="true" />
                                <span>Cambusa Orme</span>
                            </div>
                            <h1 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white tracking-tight">
                                {priorityPlan
                                    ? priorityPlan.callerPermesso === 'solo_spesa'
                                        ? 'Lista della spesa pronta'
                                        : 'La tua cambusa è pronta a partire'
                                    : 'Cosa mettiamo in cambusa oggi?'}
                            </h1>
                            <p className="text-sm text-gray-600 dark:text-gray-300 max-w-xl">
                                Piatti da campo, porzioni automatiche, esigenze riservate e lista della spesa per reparti.
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-col sm:flex-row lg:flex-col gap-2.5 w-full lg:w-auto lg:max-w-xs lg:shrink-0">
                        {priorityPlan && (
                            <button
                                type="button"
                                onClick={() => handleOpenPlan(priorityPlan)}
                                className="min-h-[48px] px-4 py-3 rounded-2xl bg-scout-green hover:bg-scout-green-dark text-white font-bold text-sm inline-flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer text-center"
                            >
                                <ShoppingBasket size={18} className="shrink-0" aria-hidden="true" />
                                <span className="break-words">
                                    {priorityPlan.callerPermesso === 'solo_spesa'
                                        ? `Apri spesa · ${priorityPlan.titolo}`
                                        : priorityPlan.stato === 'in_spesa'
                                        ? `Riprendi la spesa · ${priorityPlan.titolo}`
                                        : priorityPlan.stato === 'in_campo'
                                        ? `Oggi in cucina · ${priorityPlan.titolo}`
                                        : `Apri ${priorityPlan.titolo}`}
                                </span>
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => {
                                if (!online) {
                                    setFeedback('Serve la connessione per creare una nuova cambusa.');
                                    return;
                                }
                                navigate('/cambusa/nuova');
                            }}
                            className={cn(
                                'min-h-[48px] px-5 py-3 rounded-2xl font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer',
                                priorityPlan
                                    ? 'bg-white dark:bg-gray-900 text-scout-green-dark dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                                    : 'bg-scout-green hover:bg-scout-green-dark text-white shadow-sm'
                            )}
                        >
                            <Plus size={18} className="shrink-0" aria-hidden="true" />
                            <span>Nuova cambusa</span>
                        </button>
                    </div>
                </div>

                {/* Avvio rapido per branca / stile di uscita */}
                {online && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-emerald-200/60 dark:border-gray-700">
                        {[
                            { label: 'Caccia L/C', sub: 'Branco in casa', branca: 'L/C', attivita: 'caccia', pill: 'bg-[#FDD835] text-gray-900' },
                            { label: 'Campo E/G', sub: 'Angoli & squadriglie', branca: 'E/G', attivita: 'campo_eg', pill: 'bg-[#2E7D32] text-white' },
                            { label: 'Route R/S', sub: 'Zaino & fornellino', branca: 'R/S', attivita: 'route', pill: 'bg-[#C62828] text-white' },
                            { label: 'Uscita Gruppo', sub: 'Tavolata comune', branca: 'Gruppo', attivita: 'pasto_comune', pill: 'bg-[#0369A1] text-white' },
                        ].map((preset) => (
                            <button
                                key={preset.label}
                                type="button"
                                onClick={() =>
                                    navigate(`/cambusa/nuova?branca=${encodeURIComponent(preset.branca)}&attivita=${encodeURIComponent(preset.attivita)}`)
                                }
                                className="rounded-2xl bg-white dark:bg-gray-900/70 border border-gray-200 dark:border-gray-700 hover:border-scout-green p-3 text-left transition-all flex items-center justify-between gap-2 min-h-[56px] cursor-pointer"
                            >
                                <div className="min-w-0">
                                    <span className={cn('inline-block px-2 py-0.5 rounded-md text-[10px] font-black', preset.pill)}>
                                        {preset.branca}
                                    </span>
                                    <p className="text-xs font-extrabold text-gray-900 dark:text-white truncate mt-1">
                                        {preset.label}
                                    </p>
                                    <p className="text-[10px] text-gray-500 dark:text-gray-400 truncate">
                                        {preset.sub}
                                    </p>
                                </div>
                                <ArrowRight size={14} className="text-scout-green shrink-0" aria-hidden="true" />
                            </button>
                        ))}
                    </div>
                )}
            </section>

            {/* Cambuse Attive e Bozze */}
            {loading ? (
                <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-3xl p-8 text-center text-sm text-gray-500 dark:text-gray-400">
                    Caricamento cambuse del gruppo...
                </div>
            ) : activePlans.length > 0 && (
                <section className="space-y-3">
                    <h2 className="text-base font-extrabold text-gray-900 dark:text-white px-1">
                        Attive e bozze ({activePlans.length})
                    </h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {activePlans.map((p) => {
                            const status = STATUS_BADGES[p.stato];
                            const isOnlyShop = p.callerPermesso === 'solo_spesa';
                            return (
                                <article
                                    key={p.id}
                                    className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-3xl p-5 flex flex-col justify-between gap-4 shadow-xs"
                                >
                                    <div className="space-y-2.5">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex items-center gap-2">
                                                <span
                                                    className="px-2.5 py-0.5 rounded-lg text-[11px] font-black"
                                                    style={{
                                                        backgroundColor: getColorByBranca(p.branca),
                                                        color: p.branca === 'L/C' ? '#1F2937' : '#FFFFFF',
                                                    }}
                                                >
                                                    {p.branca}
                                                </span>
                                                <span className={cn('px-2.5 py-0.5 rounded-lg text-[11px] font-bold', status.cls)}>
                                                    {status.label}
                                                </span>
                                                {isOnlyShop && (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-200 text-[11px] font-bold">
                                                        <Lock size={11} aria-hidden="true" />
                                                        Solo spesa
                                                    </span>
                                                )}
                                            </div>
                                            {p.hasOfflineCopy && (
                                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                                                    <CheckCircle2 size={13} aria-hidden="true" />
                                                    Disponibile offline
                                                </span>
                                            )}
                                        </div>

                                        <div>
                                            <h3 className="text-lg font-extrabold text-gray-900 dark:text-white leading-snug">
                                                {p.titolo}
                                            </h3>
                                            <p className="text-xs font-medium text-gray-600 dark:text-gray-300 mt-0.5">
                                                {formatDateRangeIt(p.dataInizio, p.dataFine)} · Rev. {p.revisione}
                                            </p>
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-100 dark:border-gray-700/80">
                                        <button
                                            type="button"
                                            onClick={() => handleOpenPlan(p)}
                                            className="flex-1 min-h-[44px] px-4 rounded-xl bg-scout-green hover:bg-scout-green-dark text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                                        >
                                            <span>{isOnlyShop ? 'Apri lista spesa' : 'Apri cambusa'}</span>
                                            <ArrowRight size={15} aria-hidden="true" />
                                        </button>
                                        {!isOnlyShop && (
                                            <>
                                                <button
                                                    type="button"
                                                    onClick={() => handleOpenPlan(p, `/cambusa/${p.id}/modifica`)}
                                                    className="min-w-[44px] min-h-[44px] px-3 rounded-xl border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                                                    aria-label={`Impostazioni guidate di ${p.titolo}`}
                                                    title="Impostazioni guidate"
                                                >
                                                    <Edit3 size={15} />
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={busyId === p.id}
                                                    onClick={() => void handleDuplicate(p)}
                                                    className="min-w-[44px] min-h-[44px] px-3 rounded-xl border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                                                    aria-label={`Duplica ${p.titolo}`}
                                                    title="Duplica senza spunte né vincoli riservati"
                                                >
                                                    <Copy size={15} />
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={busyId === p.id}
                                                    onClick={() => void handleDelete(p)}
                                                    className="min-w-[44px] min-h-[44px] px-3 rounded-xl border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-bold inline-flex items-center justify-center cursor-pointer"
                                                    aria-label={`Elimina ${p.titolo}`}
                                                    title="Elimina"
                                                >
                                                    <Trash2 size={15} />
                                                </button>
                                            </>
                                        )}
                                    </div>
                                </article>
                            );
                        })}
                    </div>
                </section>
            )}

            {/* Dal Calendario */}
            <section className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-3xl p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-extrabold text-gray-900 dark:text-white flex items-center gap-2">
                        <CalendarDays size={18} className="text-scout-green" aria-hidden="true" />
                        <span>Dal calendario</span>
                    </h2>
                    <button
                        type="button"
                        onClick={() => navigate('/calendario')}
                        className="text-xs font-bold text-scout-green-dark dark:text-emerald-300 hover:underline min-h-[44px] px-2 inline-flex items-center cursor-pointer"
                    >
                        Apri calendario
                    </button>
                </div>

                {events.length === 0 ? (
                    <p className="text-xs text-gray-500 dark:text-gray-400 py-1">
                        {online
                            ? 'Nessun evento futuro in calendario. Puoi iniziare con «Nuova cambusa».'
                            : 'Elenco eventi calendario disponibile quando torna la connessione.'}
                    </p>
                ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {events.map((ev) => {
                            const linked = plans.find((p) => p.eventoId === ev.id);
                            return (
                                <button
                                    key={ev.id}
                                    type="button"
                                    onClick={() => {
                                        if (linked) {
                                            handleOpenPlan(linked);
                                        } else if (!online) {
                                            setFeedback('Serve la rete per preparare una cambusa da un evento.');
                                        } else {
                                            navigate(`/cambusa/nuova?eventoId=${encodeURIComponent(ev.id)}`);
                                        }
                                    }}
                                    className="text-left p-4 rounded-2xl border border-gray-200 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-900/40 hover:border-scout-green transition-colors flex items-center justify-between gap-3 min-h-[64px] cursor-pointer"
                                >
                                    <div className="min-w-0 space-y-1">
                                        <div className="flex items-center gap-2">
                                            <span
                                                className="px-2 py-0.5 rounded-md text-[10px] font-black"
                                                style={{
                                                    backgroundColor: getColorByBranca(ev.branca),
                                                    color: ev.branca === 'L/C' ? '#1F2937' : '#FFFFFF',
                                                }}
                                            >
                                                {ev.branca}
                                            </span>
                                            <span className="text-xs font-semibold text-gray-600 dark:text-gray-300">
                                                {formatDateRangeIt(ev.dataInizio, ev.dataFine || ev.dataInizio)}
                                            </span>
                                        </div>
                                        <p className="text-sm font-bold text-gray-900 dark:text-white truncate">{ev.titolo}</p>
                                        <p className="text-[11px] font-semibold text-scout-green-dark dark:text-emerald-300">
                                            {linked ? 'Apri cambusa collegata' : 'Prepara la cambusa'}
                                        </p>
                                    </div>
                                    <ArrowRight size={16} className="text-scout-green shrink-0" aria-hidden="true" />
                                </button>
                            );
                        })}
                    </div>
                )}
            </section>

            {/* Archiviate */}
            {archivedPlans.length > 0 && (
                <section className="space-y-3">
                    <h2 className="text-sm font-extrabold text-gray-700 dark:text-gray-300 px-1 flex items-center gap-1.5">
                        <Archive size={16} aria-hidden="true" />
                        <span>Cambuse archiviate ({archivedPlans.length})</span>
                    </h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {archivedPlans.map((p) => (
                            <div
                                key={p.id}
                                className="bg-white/80 dark:bg-gray-800/70 border border-gray-200 dark:border-gray-700 rounded-2xl p-4 flex items-center justify-between gap-3"
                            >
                                <div className="min-w-0">
                                    <p className="text-sm font-bold text-gray-900 dark:text-white truncate">{p.titolo}</p>
                                    <p className="text-xs text-gray-500 dark:text-gray-400">
                                        {p.branca} · {formatDateRangeIt(p.dataInizio, p.dataFine)}
                                    </p>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                    {p.callerPermesso !== 'solo_spesa' && (
                                        <button
                                            type="button"
                                            disabled={busyId === p.id}
                                            onClick={() => void handleDuplicate(p)}
                                            className="min-h-[44px] px-3 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold text-gray-800 dark:text-gray-200 inline-flex items-center gap-1.5 hover:bg-gray-50 dark:hover:bg-gray-700 cursor-pointer"
                                        >
                                            <Copy size={14} aria-hidden="true" />
                                            <span>Duplica</span>
                                        </button>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </section>
            )}
        </div>
    );
}
