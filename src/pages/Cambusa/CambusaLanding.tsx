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
import {
    Scout3DChoiceButton,
    Scout3DCtaButton,
    ScoutCornerDrapeSvg,
    ScoutCrestSvg,
} from '@/components/ui/ScoutTactile';
import { getBrancaScoutTheme } from '@/components/ui/scoutTactileTokens';
import { cn } from '@/lib/utils';

const STATUS_BADGES: Record<CambusaPlanListEntry['stato'], { label: string; cls: string }> = {
    bozza: { label: 'Bozza', cls: 'bg-amber-100 text-amber-900 border border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-700' },
    confermato: { label: 'Menu pronto', cls: 'bg-sky-100 text-sky-900 border border-sky-300 dark:bg-sky-950/60 dark:text-sky-200 dark:border-sky-700' },
    in_spesa: { label: 'In spesa', cls: 'bg-emerald-100 text-emerald-900 border border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-700' },
    in_campo: { label: 'Al campo', cls: 'bg-purple-100 text-purple-900 border border-purple-300 dark:bg-purple-950/60 dark:text-purple-200 dark:border-purple-700' },
    archiviato: { label: 'Archiviata', cls: 'bg-gray-200 text-gray-800 border border-gray-300 dark:bg-gray-700 dark:text-gray-200 dark:border-gray-600' },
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
                    className="orme-3d-panel rounded-2xl bg-amber-50 dark:bg-amber-950/40 border-2 border-amber-300 dark:border-amber-800 px-4 py-3 flex items-center gap-3 text-xs sm:text-sm font-bold text-amber-900 dark:text-amber-200"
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
                    className="orme-3d-panel rounded-2xl bg-sky-50 dark:bg-sky-950/50 border-2 border-sky-300 dark:border-sky-800 px-4 py-3 flex items-center justify-between gap-3 text-xs sm:text-sm font-bold text-sky-900 dark:text-sky-200"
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

            {/* Hero 3D Cambusa */}
            <section className="orme-3d-panel relative bg-gradient-to-br from-[#F4FBF6] via-[#FAF8F4] to-white dark:from-emerald-950/40 dark:via-gray-850 dark:to-gray-800 border-2 border-emerald-300/90 dark:border-emerald-800/80 rounded-3xl p-5 sm:p-7 overflow-hidden space-y-6">
                <span aria-hidden="true" className="pointer-events-none absolute top-0 right-0">
                    <ScoutCornerDrapeSvg type="pine" color="emerald" active={false} className="w-28 h-20" />
                </span>

                <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-5 min-w-0">
                        <div className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-3xl bg-white dark:bg-gray-900 border-2 border-amber-300 dark:border-amber-700 shadow-[0_4px_0_rgba(217,119,6,0.28)] p-2 mx-auto sm:mx-0 shrink-0 flex items-center justify-center">
                            <span className="pointer-events-none absolute -top-3.5 left-3 z-10">
                                <ScoutCrestSvg type="campfire" active={true} className="w-10 h-6" />
                            </span>
                            <img
                                src="/images/cambusa/mascot-sacca.jpg"
                                alt="Mascotte sacca della cambusa Orme"
                                className="w-full h-full object-contain rounded-2xl cambusa-bag-bob"
                            />
                        </div>
                        <div className="space-y-2 text-center sm:text-left min-w-0">
                            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100/90 text-emerald-950 border border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-200 dark:border-emerald-700 text-xs font-black uppercase tracking-wide">
                                <CookingPot size={14} aria-hidden="true" />
                                <span>Cambusa Orme</span>
                            </div>
                            <h1 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white tracking-tight">
                                {priorityPlan
                                    ? priorityPlan.callerPermesso === 'solo_spesa'
                                        ? 'Lista della spesa pronta'
                                        : 'La tua cambusa è pronta a partire'
                                    : 'Cosa mettiamo in cambusa oggi?'}
                            </h1>
                            <p className="text-sm text-gray-700 dark:text-gray-300 font-medium max-w-xl">
                                Piatti da campo per portate, porzioni automatiche, esigenze riservate e lista della spesa per reparti.
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-col sm:flex-row lg:flex-col gap-3 w-full lg:w-72 xl:w-80 lg:shrink-0 pt-2 sm:pt-0 min-w-0">
                        {priorityPlan && (
                            <Scout3DCtaButton
                                color="emerald"
                                size="lg"
                                crest="backpack_rope"
                                drape="pine"
                                chevronFlow={true}
                                icon={<ShoppingBasket size={18} aria-hidden="true" />}
                                onClick={() => handleOpenPlan(priorityPlan)}
                                title={priorityPlan.titolo}
                                className="w-full min-w-0"
                            >
                                {priorityPlan.callerPermesso === 'solo_spesa'
                                    ? `Apri spesa · ${priorityPlan.titolo}`
                                    : priorityPlan.stato === 'in_spesa'
                                    ? `Riprendi spesa · ${priorityPlan.titolo}`
                                    : priorityPlan.stato === 'in_campo'
                                    ? `Oggi in cucina · ${priorityPlan.titolo}`
                                    : `Apri ${priorityPlan.titolo}`}
                            </Scout3DCtaButton>
                        )}
                        <Scout3DCtaButton
                            color={priorityPlan ? 'amber' : 'emerald'}
                            variant={priorityPlan ? 'surface' : 'solid'}
                            size="lg"
                            crest={priorityPlan ? undefined : 'campfire'}
                            drape="footprints"
                            icon={<Plus size={18} aria-hidden="true" />}
                            onClick={() => {
                                if (!online) {
                                    setFeedback('Serve la connessione per creare una nuova cambusa.');
                                    return;
                                }
                                navigate('/cambusa/nuova');
                            }}
                            className="w-full"
                        >
                            Nuova cambusa
                        </Scout3DCtaButton>
                    </div>
                </div>

                {/* Avvio rapido 3D illustrato per Branca / Stile di Uscita */}
                {online && (
                    <div className="relative z-10 space-y-2.5 pt-3 border-t border-emerald-200/70 dark:border-gray-700">
                        <p className="text-[11px] font-black uppercase tracking-wider text-emerald-900/80 dark:text-emerald-300/80 px-0.5">
                            Avvio rapido per branca
                        </p>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-4 pt-2.5">
                            {(
                                [
                                    {
                                        label: 'Caccia L/C',
                                        sub: 'Branco in casa o VdB',
                                        branca: 'L/C',
                                        attivita: 'caccia',
                                        color: 'amber',
                                        crest: 'wolf_ears',
                                        drape: 'footprints',
                                    },
                                    {
                                        label: 'Campo E/G',
                                        sub: 'Angoli & squadriglie',
                                        branca: 'E/G',
                                        attivita: 'campo_eg',
                                        color: 'emerald',
                                        crest: 'tent',
                                        drape: 'pine',
                                    },
                                    {
                                        label: 'Route R/S',
                                        sub: 'Zaino & fornellino',
                                        branca: 'R/S',
                                        attivita: 'route',
                                        color: 'crimson',
                                        crest: 'rover_fork',
                                        drape: 'contours',
                                    },
                                    {
                                        label: 'Uscita Gruppo',
                                        sub: 'Tavolata comune',
                                        branca: 'Gruppo',
                                        attivita: 'pasto_comune',
                                        color: 'sky',
                                        crest: 'campfire',
                                        drape: 'rope',
                                    },
                                ] as const
                            ).map((preset) => (
                                <Scout3DChoiceButton
                                    key={preset.label}
                                    active={false}
                                    color={preset.color}
                                    crest={preset.crest}
                                    drape={preset.drape}
                                    size="lg"
                                    title={preset.label}
                                    subtitle={preset.sub}
                                    onClick={() =>
                                        navigate(
                                            `/cambusa/nuova?branca=${encodeURIComponent(preset.branca)}&attivita=${encodeURIComponent(preset.attivita)}`
                                        )
                                    }
                                />
                            ))}
                        </div>
                    </div>
                )}
            </section>

            {/* Cambuse Attive e Bozze */}
            {loading ? (
                <div className="orme-3d-panel bg-white dark:bg-gray-800 border-2 border-gray-200 dark:border-gray-700 rounded-3xl p-8 text-center text-sm font-bold text-gray-500 dark:text-gray-400">
                    Caricamento cambuse del gruppo...
                </div>
            ) : (
                activePlans.length > 0 && (
                    <section className="space-y-3">
                        <h2 className="text-base font-black text-gray-900 dark:text-white px-1 flex items-center gap-2">
                            <span>Attive e bozze ({activePlans.length})</span>
                        </h2>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {activePlans.map((p) => {
                                const status = STATUS_BADGES[p.stato];
                                const isOnlyShop = p.callerPermesso === 'solo_spesa';
                                const bTheme = getBrancaScoutTheme(p.branca);
                                return (
                                    <article
                                        key={p.id}
                                        className="orme-3d-panel relative overflow-hidden bg-white dark:bg-gray-800 border-2 border-gray-250 dark:border-gray-700 rounded-3xl p-5 flex flex-col justify-between gap-4"
                                    >
                                        <span aria-hidden="true" className="pointer-events-none absolute top-0 right-0">
                                            <ScoutCornerDrapeSvg type={bTheme.drape} color={bTheme.color} active={false} className="w-16 h-11" />
                                        </span>

                                        <div className="relative z-10 space-y-2.5">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div className="flex items-center gap-2">
                                                    <span
                                                        className="px-2.5 py-0.5 rounded-lg text-[11px] font-black shadow-2xs"
                                                        style={{
                                                            backgroundColor: getColorByBranca(p.branca),
                                                            color: p.branca === 'L/C' ? '#1F2937' : '#FFFFFF',
                                                        }}
                                                    >
                                                        {p.branca}
                                                    </span>
                                                    <span className={cn('px-2.5 py-0.5 rounded-lg text-[11px] font-extrabold', status.cls)}>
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
                                                        Offline
                                                    </span>
                                                )}
                                            </div>

                                            <div>
                                                <h3 className="text-lg font-black text-gray-900 dark:text-white leading-snug">
                                                    {p.titolo}
                                                </h3>
                                                <p className="text-xs font-bold text-gray-600 dark:text-gray-300 mt-0.5">
                                                    {formatDateRangeIt(p.dataInizio, p.dataFine)} · Rev. {p.revisione}
                                                </p>
                                            </div>
                                        </div>

                                        <div className="relative z-10 flex flex-wrap items-center gap-2 pt-3 border-t border-gray-100 dark:border-gray-700/80">
                                            <Scout3DCtaButton
                                                color="emerald"
                                                size="sm"
                                                drape="pine"
                                                trailingIcon={<ArrowRight size={15} aria-hidden="true" />}
                                                onClick={() => handleOpenPlan(p)}
                                                className="flex-1"
                                            >
                                                {isOnlyShop ? 'Apri lista spesa' : 'Apri cambusa'}
                                            </Scout3DCtaButton>
                                            {!isOnlyShop && (
                                                <>
                                                    <Scout3DCtaButton
                                                        color="slate"
                                                        variant="surface"
                                                        size="sm"
                                                        onClick={() => handleOpenPlan(p, `/cambusa/${p.id}/modifica`)}
                                                        ariaLabel={`Impostazioni guidate di ${p.titolo}`}
                                                        title="Impostazioni guidate"
                                                        className="px-3"
                                                    >
                                                        <Edit3 size={15} />
                                                    </Scout3DCtaButton>
                                                    <Scout3DCtaButton
                                                        color="slate"
                                                        variant="surface"
                                                        size="sm"
                                                        disabled={busyId === p.id}
                                                        onClick={() => void handleDuplicate(p)}
                                                        ariaLabel={`Duplica ${p.titolo}`}
                                                        title="Duplica senza spunte né vincoli riservati"
                                                        className="px-3"
                                                    >
                                                        <Copy size={15} />
                                                    </Scout3DCtaButton>
                                                    <Scout3DCtaButton
                                                        color="crimson"
                                                        variant="surface"
                                                        size="sm"
                                                        disabled={busyId === p.id}
                                                        onClick={() => void handleDelete(p)}
                                                        ariaLabel={`Elimina ${p.titolo}`}
                                                        title="Elimina"
                                                        className="px-3"
                                                    >
                                                        <Trash2 size={15} />
                                                    </Scout3DCtaButton>
                                                </>
                                            )}
                                        </div>
                                    </article>
                                );
                            })}
                        </div>
                    </section>
                )
            )}

            {/* Dal Calendario */}
            <section className="orme-3d-panel bg-white dark:bg-gray-800 border-2 border-gray-200 dark:border-gray-700 rounded-3xl p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-black text-gray-900 dark:text-white flex items-center gap-2">
                        <CalendarDays size={18} className="text-scout-green" aria-hidden="true" />
                        <span>Dal calendario di gruppo</span>
                    </h2>
                    <Scout3DCtaButton
                        color="emerald"
                        variant="surface"
                        size="sm"
                        onClick={() => navigate('/calendario')}
                    >
                        Apri calendario
                    </Scout3DCtaButton>
                </div>

                {events.length === 0 ? (
                    <p className="text-xs font-medium text-gray-500 dark:text-gray-400 py-1">
                        {online
                            ? 'Nessun evento futuro in calendario. Puoi iniziare con «Nuova cambusa».'
                            : 'Elenco eventi calendario disponibile quando torna la connessione.'}
                    </p>
                ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        {events.map((ev) => {
                            const linked = plans.find((p) => p.eventoId === ev.id);
                            const bTheme = getBrancaScoutTheme(ev.branca);
                            return (
                                <Scout3DChoiceButton
                                    key={ev.id}
                                    active={Boolean(linked)}
                                    color={bTheme.color}
                                    drape={bTheme.drape}
                                    size="lg"
                                    title={`${ev.branca} · ${ev.titolo}`}
                                    subtitle={`${formatDateRangeIt(ev.dataInizio, ev.dataFine || ev.dataInizio)} · ${linked ? 'Apri cambusa collegata' : 'Prepara cambusa'}`}
                                    onClick={() => {
                                        if (linked) {
                                            handleOpenPlan(linked);
                                        } else if (!online) {
                                            setFeedback('Serve la rete per preparare una cambusa da un evento.');
                                        } else {
                                            navigate(`/cambusa/nuova?eventoId=${encodeURIComponent(ev.id)}`);
                                        }
                                    }}
                                />
                            );
                        })}
                    </div>
                )}
            </section>

            {/* Archiviate */}
            {archivedPlans.length > 0 && (
                <section className="space-y-3">
                    <h2 className="text-sm font-black text-gray-700 dark:text-gray-300 px-1 flex items-center gap-1.5">
                        <Archive size={16} aria-hidden="true" />
                        <span>Cambuse archiviate ({archivedPlans.length})</span>
                    </h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {archivedPlans.map((p) => (
                            <div
                                key={p.id}
                                className="orme-3d-panel bg-white/90 dark:bg-gray-800/80 border-2 border-gray-200 dark:border-gray-700 rounded-2xl p-4 flex items-center justify-between gap-3"
                            >
                                <div className="min-w-0">
                                    <p className="text-sm font-extrabold text-gray-900 dark:text-white truncate">{p.titolo}</p>
                                    <p className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                                        {p.branca} · {formatDateRangeIt(p.dataInizio, p.dataFine)}
                                    </p>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                    {p.callerPermesso !== 'solo_spesa' && (
                                        <Scout3DCtaButton
                                            color="slate"
                                            variant="surface"
                                            size="sm"
                                            disabled={busyId === p.id}
                                            icon={<Copy size={14} aria-hidden="true" />}
                                            onClick={() => void handleDuplicate(p)}
                                        >
                                            Duplica
                                        </Scout3DCtaButton>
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
