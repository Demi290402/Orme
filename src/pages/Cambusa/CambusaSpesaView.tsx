import { useMemo, useState, FormEvent } from 'react';
import {
    Check,
    Search,
    Plus,
    AlertTriangle,
    WifiOff,
    CloudOff,
    Download,
    Trash2,
    RotateCcw,
    ChevronDown,
    ChevronUp,
    Tag,
    CheckCircle2,
} from 'lucide-react';
import {
    CambusaPlan,
    Department,
    ManualShoppingExtra,
    PersistedShoppingRowState,
    ShoppingItemCalculated,
    ShoppingSummary,
    UnitType,
} from '@/lib/cambusa/types';
import { formatEuroCents, formatQuantityDisplay } from '@/lib/cambusa/ingredients';
import {
    CambusaSyncConflict,
    removeOfflineSnapshot,
    saveOfflineSnapshot,
} from '@/lib/cambusa/offlineStore';
import {
    saveGroupPriceMemoryItem,
    syncRowCheckoff,
} from '@/lib/cambusa/service';
import { resolveShoppingWindowsSorted } from '@/lib/cambusa/shopping';
import { isOnline } from '@/lib/offline';
import { cn } from '@/lib/utils';

interface CambusaSpesaViewProps {
    plan: CambusaPlan;
    summary: ShoppingSummary;
    currentUserId: string;
    callerPermesso: 'creatore' | 'gestore' | 'solo_spesa';
    hasOfflineCopy: boolean;
    pendingOpsCount: number;
    syncConflicts: CambusaSyncConflict[];
    isGuestMode?: boolean;
    onGuestSyncCheckoff?: (params: {
        item: ShoppingItemCalculated;
        preso: boolean;
        quantitaPresaConfezioni: number;
        quantitaPresaUnita: number;
        prezzoUnitarioCentesimi: number | null;
        prezzoOrigine: PersistedShoppingRowState['prezzoOrigine'];
        verificaEtichettaFatta: boolean;
        negozioId: string | null;
    }) => Promise<{ ok: true; updatedState: PersistedShoppingRowState } | { ok: false; error: string }>;
    onSavePlan: (nextPlan: CambusaPlan) => Promise<boolean | void>;
    onRowStateChange: (chiaveRiga: string, state: PersistedShoppingRowState) => void;
    onConflictResolved: (opId: string) => void;
    onOfflineCopyChange: (enabled: boolean) => void;
}

const DEPARTMENTS: Department[] = [
    'Ortofrutta',
    'Pane e forno',
    'Dispensa',
    'Frigo e latticini',
    'Banco fresco',
    'Bevande',
    'Materiale di consumo',
];

const DEPT_COLORS: Record<Department, { pillCls: string; headerBgCls: string }> = {
    Ortofrutta: {
        pillCls: 'bg-emerald-600 text-white',
        headerBgCls: 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200/70 dark:border-emerald-800/60',
    },
    'Pane e forno': {
        pillCls: 'bg-amber-600 text-white',
        headerBgCls: 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200/70 dark:border-amber-800/60',
    },
    Dispensa: {
        pillCls: 'bg-orange-600 text-white',
        headerBgCls: 'bg-orange-50/70 dark:bg-orange-950/30 border-orange-200/70 dark:border-orange-800/60',
    },
    'Frigo e latticini': {
        pillCls: 'bg-sky-600 text-white',
        headerBgCls: 'bg-sky-50/70 dark:bg-sky-950/30 border-sky-200/70 dark:border-sky-800/60',
    },
    'Banco fresco': {
        pillCls: 'bg-rose-600 text-white',
        headerBgCls: 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200/70 dark:border-rose-800/60',
    },
    Bevande: {
        pillCls: 'bg-cyan-700 text-white',
        headerBgCls: 'bg-cyan-50/70 dark:bg-cyan-950/30 border-cyan-200/70 dark:border-cyan-800/60',
    },
    'Materiale di consumo': {
        pillCls: 'bg-slate-600 text-white',
        headerBgCls: 'bg-slate-100/80 dark:bg-slate-900/50 border-slate-200 dark:border-slate-700',
    },
};

export function CambusaSpesaView({
    plan,
    summary,
    currentUserId,
    callerPermesso,
    hasOfflineCopy,
    pendingOpsCount,
    syncConflicts,
    isGuestMode = false,
    onGuestSyncCheckoff,
    onSavePlan,
    onRowStateChange,
    onConflictResolved,
    onOfflineCopyChange,
}: CambusaSpesaViewProps) {
    const isOnlyShop = callerPermesso === 'solo_spesa';
    const online = isOnline();

    // Default "tutti" per NON spostare mai le righe sotto il dito quando si spunta
    const [filterStatus, setFilterStatus] = useState<'tutti' | 'da_comprare' | 'presi'>('tutti');
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedWindow, setSelectedWindow] = useState<string>('tutte');
    const [expandedKey, setExpandedKey] = useState<string | null>(null);
    const [editingPriceKey, setEditingPriceKey] = useState<string | null>(null);
    const [priceDraft, setPriceDraft] = useState('');
    const [showAddExtra, setShowAddExtra] = useState(false);

    // Form voce extra manuale
    const [extraName, setExtraName] = useState('');
    const [extraDept, setExtraDept] = useState<Department>('Materiale di consumo');
    const [extraQty, setExtraQty] = useState('1');
    const [extraUnit, setExtraUnit] = useState<UnitType>('pz');
    const [extraNonFood, setExtraNonFood] = useState(true);

    const [undoState, setUndoState] = useState<{
        item: ShoppingItemCalculated;
        prevState: PersistedShoppingRowState;
    } | null>(null);
    const [syncNote, setSyncNote] = useState<string | null>(null);

    const windows = useMemo(() => resolveShoppingWindowsSorted(plan), [plan]);

    const filteredItems = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return summary.items.filter((it) => {
            if (selectedWindow !== 'tutte' && it.finestraId !== selectedWindow) return false;
            if (filterStatus === 'da_comprare' && it.preso) return false;
            if (filterStatus === 'presi' && !it.preso) return false;
            if (q && !it.nome.toLowerCase().includes(q) && !it.reparto.toLowerCase().includes(q)) return false;
            return true;
        });
    }, [summary.items, selectedWindow, filterStatus, searchQuery]);

    const grouped = useMemo(() => {
        const winMap = new Map<string, { label: string; depts: Map<Department, ShoppingItemCalculated[]> }>();
        for (const it of filteredItems) {
            if (!winMap.has(it.finestraId)) {
                winMap.set(it.finestraId, { label: it.finestraLabel, depts: new Map() });
            }
            const dMap = winMap.get(it.finestraId)!.depts;
            if (!dMap.has(it.reparto)) dMap.set(it.reparto, []);
            dMap.get(it.reparto)!.push(it);
        }
        return Array.from(winMap.entries());
    }, [filteredItems]);

    const buildPrevRowState = (item: ShoppingItemCalculated): PersistedShoppingRowState => ({
        chiaveRiga: item.chiaveRiga,
        id: item.persistedId,
        preso: item.preso,
        quantitaPresaConfezioni: item.quantitaPresaConfezioni,
        quantitaPresaUnita: item.quantitaPresaUnita,
        prezzoUnitarioCentesimi: item.prezzoUnitarioCentesimi,
        prezzoOrigine: item.prezzoOrigine,
        negozioId: item.negozioId,
        verificaEtichettaFatta: item.verificaEtichettaFatta,
        rigaRevisione: item.rigaRevisione,
    });

    const handleCheckoffMutation = async (
        item: ShoppingItemCalculated,
        patch: {
            preso: boolean;
            quantitaPresaConfezioni: number;
            quantitaPresaUnita: number;
            prezzoUnitarioCentesimi?: number | null;
            prezzoOrigine?: PersistedShoppingRowState['prezzoOrigine'];
            verificaEtichettaFatta?: boolean;
        },
        withUndo = true
    ) => {
        const prev = buildPrevRowState(item);
        const optimistic: PersistedShoppingRowState = {
            ...prev,
            preso: patch.preso,
            quantitaPresaConfezioni: patch.quantitaPresaConfezioni,
            quantitaPresaUnita: patch.quantitaPresaUnita,
            prezzoUnitarioCentesimi: patch.prezzoUnitarioCentesimi !== undefined ? patch.prezzoUnitarioCentesimi : prev.prezzoUnitarioCentesimi,
            prezzoOrigine: patch.prezzoOrigine || prev.prezzoOrigine,
            verificaEtichettaFatta: patch.verificaEtichettaFatta !== undefined ? patch.verificaEtichettaFatta : prev.verificaEtichettaFatta,
        };

        onRowStateChange(item.chiaveRiga, optimistic);
        if (withUndo) setUndoState({ item, prevState: prev });

        if (onGuestSyncCheckoff) {
            const gRes = await onGuestSyncCheckoff({
                item,
                preso: optimistic.preso,
                quantitaPresaConfezioni: optimistic.quantitaPresaConfezioni,
                quantitaPresaUnita: optimistic.quantitaPresaUnita,
                prezzoUnitarioCentesimi: optimistic.prezzoUnitarioCentesimi,
                prezzoOrigine: optimistic.prezzoOrigine,
                verificaEtichettaFatta: optimistic.verificaEtichettaFatta,
                negozioId: optimistic.negozioId || null,
            });
            if (gRes.ok) {
                onRowStateChange(item.chiaveRiga, gRes.updatedState);
                setSyncNote('Salvato');
            } else {
                onRowStateChange(item.chiaveRiga, prev);
                setSyncNote(gRes.error);
            }
            return;
        }

        const res = await syncRowCheckoff({
            plan,
            item,
            preso: optimistic.preso,
            quantitaPresaConfezioni: optimistic.quantitaPresaConfezioni,
            quantitaPresaUnita: optimistic.quantitaPresaUnita,
            prezzoUnitarioCentesimi: optimistic.prezzoUnitarioCentesimi,
            prezzoOrigine: optimistic.prezzoOrigine,
            verificaEtichettaFatta: optimistic.verificaEtichettaFatta,
            negozioId: optimistic.negozioId || null,
        });

        if (res.status === 'ok') {
            onRowStateChange(item.chiaveRiga, res.updatedState);
            setSyncNote('Salvato');
        } else if (res.status === 'queued_offline') {
            onRowStateChange(item.chiaveRiga, res.updatedState);
            setSyncNote('Salvato in locale (in attesa di connessione)');
        } else if (res.status === 'rejected') {
            onRowStateChange(item.chiaveRiga, prev);
            setSyncNote(res.message);
        } else if (res.status === 'conflict') {
            setSyncNote('Conflitto di revisione rilevato: controlla in alto prima di proseguire.');
        }
    };

    const handlePriceSubmit = async (item: ShoppingItemCalculated) => {
        const parsed = Number(priceDraft.replace(',', '.'));
        const cents = !priceDraft.trim() || !Number.isFinite(parsed) || parsed < 0 ? null : Math.round(parsed * 100);
        setEditingPriceKey(null);
        await handleCheckoffMutation(
            item,
            {
                preso: item.preso,
                quantitaPresaConfezioni: item.quantitaPresaConfezioni,
                quantitaPresaUnita: item.quantitaPresaUnita,
                prezzoUnitarioCentesimi: cents,
                prezzoOrigine: cents !== null ? 'inserito' : 'mancante',
            },
            false
        );
        if (!isGuestMode && cents !== null && item.ingredienteId && item.formatoScelto && isOnline()) {
            const storeName = plan.configurazione.negozi.find((n) => n.id === item.negozioId)?.nome || '';
            await saveGroupPriceMemoryItem({
                ingredienteId: item.ingredienteId,
                negozioLabel: storeName,
                formatoContenuto: item.formatoScelto.contenutoUtile,
                formatoUnita: item.formatoScelto.unitaContenuto,
                prezzoCentesimi: cents,
            });
        }
    };

    const handleAddExtra = async (e: FormEvent) => {
        e.preventDefault();
        if (!extraName.trim() || (isOnlyShop && !isGuestMode)) return;
        const entry: ManualShoppingExtra = {
            id: crypto.randomUUID(),
            nome: extraName.trim(),
            reparto: extraDept,
            quantita: Math.max(1, Number(extraQty) || 1),
            unita: extraUnit,
            finestraId: windows[0]?.id || 'win_iniziale',
            negozioId: plan.configurazione.negozi[0]?.id,
            prezzoUnitarioCentesimi: null,
            prezzoOrigine: 'mancante',
            isNonFood: extraNonFood,
        };
        const updated: CambusaPlan = {
            ...plan,
            configurazione: {
                ...plan.configurazione,
                extraManuali: [...plan.configurazione.extraManuali, entry],
            },
        };
        setExtraName('');
        setShowAddExtra(false);
        await onSavePlan(updated);
    };

    const handleToggleOffline = () => {
        if (!currentUserId || !plan.groupId) return;
        if (hasOfflineCopy) {
            removeOfflineSnapshot(currentUserId, plan.groupId, plan.id);
            onOfflineCopyChange(false);
        } else {
            saveOfflineSnapshot(currentUserId, plan, summary, callerPermesso);
            onOfflineCopyChange(true);
        }
    };

    const takenCount = summary.items.filter((i) => i.preso).length;

    return (
        <>
        <div className="space-y-5 pb-20 md:pb-16 cambusa-step-enter">
            {/* Conflitti sincronizzazione offline */}
            {syncConflicts.length > 0 && (
                <section
                    role="alert"
                    className="rounded-3xl bg-amber-50 dark:bg-amber-950/40 border-2 border-amber-400 p-4 space-y-3"
                >
                    <h2 className="text-sm font-black text-amber-900 dark:text-amber-200 flex items-center gap-2">
                        <AlertTriangle size={18} />
                        <span>Modifiche diverse dallo stesso articolo ({syncConflicts.length})</span>
                    </h2>
                    {syncConflicts.map((conf) => {
                        const row = summary.items.find((i) => i.chiaveRiga === conf.op.chiaveRiga);
                        return (
                            <div
                                key={conf.op.opId}
                                className="rounded-2xl bg-white dark:bg-gray-900 p-3.5 border border-amber-200 dark:border-amber-800 space-y-2"
                            >
                                <p className="text-xs font-extrabold text-gray-900 dark:text-white">
                                    {row?.nome || conf.op.chiaveRiga}
                                </p>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                                    <div className="p-2 rounded-xl bg-gray-50 dark:bg-gray-800">
                                        Questo dispositivo:{' '}
                                        <strong>
                                            {conf.op.desiredState.preso ? 'Preso' : 'Da comprare'} ({conf.op.desiredState.quantitaPresaConfezioni} conf.)
                                        </strong>
                                    </div>
                                    <div className="p-2 rounded-xl bg-gray-50 dark:bg-gray-800">
                                        Sul server (rev. {conf.serverRevisione}):{' '}
                                        <strong>
                                            {conf.serverPreso ? 'Preso' : 'Da comprare'} ({conf.serverQuantitaPresaConfezioni} conf.)
                                        </strong>
                                    </div>
                                </div>
                                <div className="flex flex-wrap gap-2">
                                    <button
                                        type="button"
                                        onClick={async () => {
                                            if (!row) return;
                                            await syncRowCheckoff({
                                                plan,
                                                item: { ...row, rigaRevisione: conf.serverRevisione },
                                                preso: conf.op.desiredState.preso,
                                                quantitaPresaConfezioni: conf.op.desiredState.quantitaPresaConfezioni,
                                                quantitaPresaUnita: conf.op.desiredState.quantitaPresaUnita,
                                                prezzoUnitarioCentesimi: conf.op.desiredState.prezzoUnitarioCentesimi,
                                                prezzoOrigine: conf.op.desiredState.prezzoOrigine,
                                                verificaEtichettaFatta: conf.op.desiredState.verificaEtichettaFatta,
                                                negozioId: conf.op.desiredState.negozioId,
                                            });
                                            onConflictResolved(conf.op.opId);
                                        }}
                                        className="min-h-[44px] px-3.5 rounded-xl bg-scout-green text-white text-xs font-bold cursor-pointer"
                                    >
                                        Tieni questo dispositivo
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            onRowStateChange(conf.op.chiaveRiga, {
                                                chiaveRiga: conf.op.chiaveRiga,
                                                id: conf.op.rigaId,
                                                preso: conf.serverPreso,
                                                quantitaPresaConfezioni: conf.serverQuantitaPresaConfezioni,
                                                quantitaPresaUnita: 0,
                                                prezzoUnitarioCentesimi: row?.prezzoUnitarioCentesimi ?? null,
                                                prezzoOrigine: row?.prezzoOrigine || 'mancante',
                                                verificaEtichettaFatta: row?.verificaEtichettaFatta || false,
                                                rigaRevisione: conf.serverRevisione,
                                            });
                                            onConflictResolved(conf.op.opId);
                                        }}
                                        className="min-h-[44px] px-3.5 rounded-xl border border-gray-300 dark:border-gray-600 text-xs font-bold cursor-pointer"
                                    >
                                        Usa versione server
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </section>
            )}

            {/* Riepilogo totali spesa + Opt-in offline */}
            <section className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-3xl p-4 sm:p-5 space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="rounded-2xl bg-gray-50 dark:bg-gray-900/50 p-3">
                        <p className="text-gray-500 dark:text-gray-400">Articoli presi</p>
                        <p className="text-lg font-black text-gray-900 dark:text-white">
                            {takenCount} / {summary.items.length}
                        </p>
                    </div>
                    <div className="rounded-2xl bg-gray-50 dark:bg-gray-900/50 p-3">
                        <p className="text-gray-500 dark:text-gray-400">Già acquistato</p>
                        <p className="text-lg font-black text-scout-green-dark dark:text-emerald-300">
                            {formatEuroCents(summary.giaAcquistatoCentesimi)}
                        </p>
                    </div>
                    <div className="rounded-2xl bg-gray-50 dark:bg-gray-900/50 p-3">
                        <p className="text-gray-500 dark:text-gray-400">Ancora da comprare</p>
                        <p className="text-lg font-black text-gray-900 dark:text-white">
                            {formatEuroCents(summary.ancoraDaComprareCentesimi)}
                        </p>
                    </div>
                    <div className="rounded-2xl bg-gray-50 dark:bg-gray-900/50 p-3">
                        <p className="text-gray-500 dark:text-gray-400">Totale previsto</p>
                        <p className="text-lg font-black text-gray-900 dark:text-white">
                            {formatEuroCents(summary.totalePrevistoCentesimi)}
                        </p>
                        {summary.budgetNonDichiarabile && (
                            <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                                {summary.prezziMancantiCount} prezzi mancanti
                            </p>
                        )}
                    </div>
                </div>

                {/* Stato rete, opt-in offline e undo */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-gray-100 dark:border-gray-700">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        {!online ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 font-bold">
                                <WifiOff size={14} /> Offline
                            </span>
                        ) : pendingOpsCount > 0 ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-100 text-sky-900 font-bold">
                                <CloudOff size={14} /> {pendingOpsCount} in sincronizzazione
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200 font-bold">
                                <CheckCircle2 size={14} /> {syncNote || 'Sincronizzato'}
                            </span>
                        )}
                    </div>

                    {online && !isGuestMode && (
                        <button
                            type="button"
                            onClick={handleToggleOffline}
                            aria-pressed={hasOfflineCopy}
                            className={cn(
                                'min-h-[44px] px-3.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer',
                                hasOfflineCopy
                                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
                                    : 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-200'
                            )}
                        >
                            <Download size={14} aria-hidden="true" />
                            <span>{hasOfflineCopy ? 'Copia offline attiva (rimuovi)' : 'Disponibile senza rete (solo questo dispositivo)'}</span>
                        </button>
                    )}
                </div>
            </section>

            {/* Barra ricerca, filtri e aggiunta extra */}
            <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                    <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden="true" />
                    <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Cerca ingrediente o reparto..."
                        className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm"
                    />
                </div>

                {windows.length > 1 && (
                    <select
                        value={selectedWindow}
                        onChange={(e) => setSelectedWindow(e.target.value)}
                        className="min-h-[44px] px-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs font-bold"
                    >
                        <option value="tutte">Tutte le spese</option>
                        {windows.map((w) => (
                            <option key={w.id} value={w.id}>
                                {w.label}
                            </option>
                        ))}
                    </select>
                )}

                {(['tutti', 'da_comprare', 'presi'] as const).map((st) => (
                    <button
                        key={st}
                        type="button"
                        onClick={() => setFilterStatus(st)}
                        className={cn(
                            'min-h-[44px] px-3.5 rounded-xl border text-xs font-bold cursor-pointer',
                            filterStatus === st
                                ? 'bg-scout-green text-white border-scout-green'
                                : 'bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 border-gray-200 dark:border-gray-600'
                        )}
                    >
                        {st === 'tutti' ? 'Tutti' : st === 'da_comprare' ? 'Da comprare' : 'Presi'}
                    </button>
                ))}

                {(!isOnlyShop || isGuestMode) && online && (
                    <button
                        type="button"
                        onClick={() => setShowAddExtra((v) => !v)}
                        className="min-h-[44px] px-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-scout-green-dark dark:text-emerald-300 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                        <Plus size={15} /> Aggiungi extra
                    </button>
                )}
            </div>

            {showAddExtra && (
                <form
                    onSubmit={handleAddExtra}
                    className="bg-white dark:bg-gray-800 border border-emerald-200 dark:border-emerald-800 rounded-2xl p-4 space-y-3"
                >
                    <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-bold text-gray-500 dark:text-gray-400 mr-1">
                            Rapidi cucina/campo:
                        </span>
                        {[
                            { nome: 'Carta da forno', qty: '2', unit: 'pz' as UnitType },
                            { nome: 'Rotolone Scottex', qty: '2', unit: 'pz' as UnitType },
                            { nome: 'Spugne e sgrassatore', qty: '1', unit: 'pz' as UnitType },
                            { nome: 'Alluminio e pellicola', qty: '1', unit: 'pz' as UnitType },
                            { nome: 'Guanti monouso', qty: '1', unit: 'pz' as UnitType },
                            { nome: 'Detersivo piatti bio', qty: '1', unit: 'pz' as UnitType },
                        ].map((preset) => (
                            <button
                                key={preset.nome}
                                type="button"
                                onClick={() => {
                                    setExtraName(preset.nome);
                                    setExtraDept('Materiale di consumo');
                                    setExtraQty(preset.qty);
                                    setExtraUnit(preset.unit);
                                    setExtraNonFood(true);
                                }}
                                className="min-h-[34px] px-2.5 rounded-lg bg-gray-100 dark:bg-gray-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 border border-gray-200 dark:border-gray-700 text-[11px] font-bold text-gray-800 dark:text-gray-200 cursor-pointer"
                            >
                                + {preset.nome}
                            </button>
                        ))}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end">
                    <label className="block space-y-1 sm:col-span-2">
                        <span className="text-xs font-bold text-gray-700 dark:text-gray-200">Articolo extra</span>
                        <input
                            type="text"
                            required
                            value={extraName}
                            onChange={(e) => setExtraName(e.target.value)}
                            placeholder="Es. Sapone biodegradabile / Sacchi spazzatura"
                            className="w-full min-h-[44px] px-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm"
                        />
                    </label>
                    <label className="block space-y-1">
                        <span className="text-xs font-bold text-gray-700 dark:text-gray-200">Reparto</span>
                        <select
                            value={extraDept}
                            onChange={(e) => setExtraDept(e.target.value as Department)}
                            className="w-full min-h-[44px] px-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs"
                        >
                            {DEPARTMENTS.map((d) => (
                                <option key={d} value={d}>
                                    {d}
                                </option>
                            ))}
                        </select>
                    </label>
                    <div className="flex gap-2">
                        <input
                            type="number"
                            min={1}
                            value={extraQty}
                            onChange={(e) => setExtraQty(e.target.value)}
                            aria-label="Quantità extra"
                            className="w-20 min-h-[44px] px-2 text-center rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm"
                        />
                        <select
                            value={extraUnit}
                            onChange={(e) => setExtraUnit(e.target.value as UnitType)}
                            className="min-h-[44px] px-2 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs"
                        >
                            <option value="pz">pz</option>
                            <option value="g">g</option>
                            <option value="ml">ml</option>
                        </select>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-1.5 text-xs font-bold">
                            <input
                                type="checkbox"
                                checked={extraNonFood}
                                onChange={(e) => setExtraNonFood(e.target.checked)}
                                className="w-4 h-4 accent-scout-green"
                            />
                            Non alimentare
                        </label>
                        <button
                            type="submit"
                            className="min-h-[44px] px-4 rounded-xl bg-scout-green text-white text-xs font-bold cursor-pointer"
                        >
                            Salva
                        </button>
                    </div>
                    </div>
                </form>
            )}

            {/* Lista divisa per finestra e reparto */}
            {grouped.length === 0 ? (
                <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-3xl p-8 text-center text-sm text-gray-500">
                    Nessun articolo corrispondente ai filtri attuali.
                </div>
            ) : (
                grouped.map(([winId, winData]) => (
                    <section key={winId} className="space-y-4">
                        <h2 className="text-base font-black text-gray-900 dark:text-white px-1">
                            {winData.label}
                        </h2>
                        {Array.from(winData.depts.entries()).map(([dept, rows]) => {
                            const theme = DEPT_COLORS[dept] || DEPT_COLORS['Materiale di consumo'];
                            return (
                            <div
                                key={`${winId}_${dept}`}
                                className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-3xl overflow-hidden shadow-xs"
                            >
                                <div className={cn('px-4 py-2.5 border-b flex items-center justify-between gap-2', theme.headerBgCls)}>
                                    <span className={cn('px-3 py-1 rounded-full text-xs font-black tracking-wide shadow-2xs', theme.pillCls)}>
                                        {dept}
                                    </span>
                                    <span className="text-[11px] font-extrabold text-gray-700 dark:text-gray-200">
                                        {rows.filter((r) => r.preso).length}/{rows.length} presi
                                    </span>
                                </div>

                                <div className="divide-y divide-gray-100 dark:divide-gray-700/80">
                                    {rows.map((item) => {
                                        const isExpanded = expandedKey === item.chiaveRiga;
                                        const isEditingPrice = editingPriceKey === item.chiaveRiga;
                                        return (
                                            <div
                                                key={item.chiaveRiga}
                                                className={cn(
                                                    'p-3.5 sm:p-4 transition-colors',
                                                    item.preso ? 'bg-emerald-50/35 dark:bg-emerald-950/15' : ''
                                                )}
                                            >
                                                <div className="flex items-start gap-3">
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            void handleCheckoffMutation(item, {
                                                                preso: !item.preso,
                                                                quantitaPresaConfezioni: !item.preso
                                                                    ? Math.max(1, item.confezioniRichieste)
                                                                    : 0,
                                                                quantitaPresaUnita: !item.preso ? item.fabbisognoNetto : 0,
                                                            })
                                                        }
                                                        aria-pressed={item.preso}
                                                        aria-label={`Segna ${item.nome} come ${item.preso ? 'da comprare' : 'preso'}`}
                                                        className={cn(
                                                            'min-w-[44px] min-h-[44px] rounded-full border-2 flex items-center justify-center shrink-0 transition-all cursor-pointer',
                                                            item.preso
                                                                ? 'bg-scout-green border-scout-green text-white cambusa-check-pop'
                                                                : 'bg-white dark:bg-gray-900 border-gray-300 dark:border-gray-500 text-transparent hover:border-scout-green'
                                                        )}
                                                    >
                                                        <Check size={18} strokeWidth={3} />
                                                    </button>

                                                    <div className="min-w-0 flex-1 space-y-1">
                                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                                            <p
                                                                className={cn(
                                                                    'text-sm sm:text-base font-extrabold',
                                                                    item.preso
                                                                        ? 'line-through text-gray-500 dark:text-gray-400'
                                                                        : 'text-gray-900 dark:text-white'
                                                                )}
                                                            >
                                                                {item.nome}
                                                            </p>

                                                            <div className="flex items-center gap-2">
                                                                {isEditingPrice ? (
                                                                    <div className="inline-flex items-center gap-1">
                                                                        <input
                                                                            type="text"
                                                                            inputMode="decimal"
                                                                            value={priceDraft}
                                                                            onChange={(e) => setPriceDraft(e.target.value)}
                                                                            placeholder="€"
                                                                            className="w-20 min-h-[38px] px-2 rounded-lg border border-scout-green bg-white dark:bg-gray-900 text-gray-900 dark:text-white text-xs font-bold"
                                                                        />
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => void handlePriceSubmit(item)}
                                                                            className="min-h-[38px] px-2.5 rounded-lg bg-scout-green text-white text-xs font-bold cursor-pointer"
                                                                        >
                                                                            OK
                                                                        </button>
                                                                    </div>
                                                                ) : (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            setEditingPriceKey(item.chiaveRiga);
                                                                            setPriceDraft(
                                                                                item.prezzoUnitarioCentesimi !== null
                                                                                    ? (item.prezzoUnitarioCentesimi / 100).toFixed(2).replace('.', ',')
                                                                                    : ''
                                                                            );
                                                                        }}
                                                                        className={cn(
                                                                            'min-h-[36px] px-2.5 rounded-lg text-xs font-bold border cursor-pointer',
                                                                            item.prezzoUnitarioCentesimi === null
                                                                                ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200'
                                                                                : 'border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100'
                                                                        )}
                                                                    >
                                                                        {item.costoStimatoRigaCentesimi !== null
                                                                            ? formatEuroCents(item.costoStimatoRigaCentesimi)
                                                                            : 'Inserisci prezzo'}
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </div>

                                                        <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
                                                            <span className="font-bold text-gray-900 dark:text-gray-100">
                                                                {item.formatoScelto
                                                                    ? `${item.confezioniRichieste} × ${item.formatoScelto.label}`
                                                                    : formatQuantityDisplay(item.fabbisognoNetto, item.unita)}
                                                            </span>
                                                            {item.statoMateriaPrima === 'sgocciolato' && (
                                                                <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-900 text-[10px] font-bold">
                                                                    Sgocciolato
                                                                </span>
                                                            )}
                                                            {item.isNonFood && (
                                                                <span className="px-1.5 py-0.5 rounded bg-gray-200 text-gray-800 text-[10px] font-bold">
                                                                    Non alimentare
                                                                </span>
                                                            )}
                                                            {item.statoRiga === 'serve_ancora' && (
                                                                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold">
                                                                    Serve ancora {Math.max(0, item.confezioniRichieste - item.quantitaPresaConfezioni)}
                                                                </span>
                                                            )}
                                                            {item.statoRiga === 'gia_acquistato_avanza' && (
                                                                <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-900 text-[10px] font-extrabold">
                                                                    Già acquistato · avanza
                                                                </span>
                                                            )}
                                                        </div>

                                                        {/* Requisiti allergeni / controllo etichetta */}
                                                        {(item.requisitiProdotto.length > 0 || item.verificaEtichettaRichiesta) && (
                                                            <div className="flex flex-wrap items-center gap-2 pt-1">
                                                                {item.requisitiProdotto.map((req, idx) => (
                                                                    <span
                                                                        key={idx}
                                                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-[11px] font-bold text-red-800 dark:text-red-200"
                                                                    >
                                                                        <Tag size={10} /> {req}
                                                                    </span>
                                                                ))}
                                                                {item.verificaEtichettaRichiesta && (
                                                                    <label className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-900 dark:text-amber-200 cursor-pointer">
                                                                        <input
                                                                            type="checkbox"
                                                                            checked={item.verificaEtichettaFatta}
                                                                            onChange={(e) =>
                                                                                void handleCheckoffMutation(
                                                                                    item,
                                                                                    {
                                                                                        preso: item.preso,
                                                                                        quantitaPresaConfezioni: item.quantitaPresaConfezioni,
                                                                                        quantitaPresaUnita: item.quantitaPresaUnita,
                                                                                        verificaEtichettaFatta: e.target.checked,
                                                                                    },
                                                                                    false
                                                                                )
                                                                            }
                                                                            className="w-4 h-4 accent-amber-600"
                                                                        />
                                                                        Etichetta controllata in negozio
                                                                    </label>
                                                                )}
                                                            </div>
                                                        )}

                                                        {/* Controllo parziale + perché serve */}
                                                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                                            {item.confezioniRichieste > 1 && (
                                                                <div className="inline-flex items-center gap-1 text-[11px]">
                                                                    <span className="text-gray-500">Presi:</span>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            const q = Math.max(0, item.quantitaPresaConfezioni - 1);
                                                                            void handleCheckoffMutation(item, {
                                                                                preso: q >= item.confezioniRichieste,
                                                                                quantitaPresaConfezioni: q,
                                                                                quantitaPresaUnita: item.formatoScelto
                                                                                    ? q * item.formatoScelto.contenutoUtile
                                                                                    : 0,
                                                                            });
                                                                        }}
                                                                        className="min-w-[32px] min-h-[32px] rounded-lg border border-gray-200 dark:border-gray-700 font-bold cursor-pointer"
                                                                    >
                                                                        −
                                                                    </button>
                                                                    <span className="px-1.5 font-extrabold">
                                                                        {item.quantitaPresaConfezioni}/{item.confezioniRichieste}
                                                                    </span>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            const q = item.quantitaPresaConfezioni + 1;
                                                                            void handleCheckoffMutation(item, {
                                                                                preso: q >= item.confezioniRichieste,
                                                                                quantitaPresaConfezioni: q,
                                                                                quantitaPresaUnita: item.formatoScelto
                                                                                    ? q * item.formatoScelto.contenutoUtile
                                                                                    : 0,
                                                                            });
                                                                        }}
                                                                        className="min-w-[32px] min-h-[32px] rounded-lg border border-gray-200 dark:border-gray-700 font-bold cursor-pointer"
                                                                    >
                                                                        +
                                                                    </button>
                                                                </div>
                                                            )}

                                                            {!isOnlyShop && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        setExpandedKey(isExpanded ? null : item.chiaveRiga)
                                                                    }
                                                                    className="text-[11px] font-bold text-scout-green-dark dark:text-emerald-300 inline-flex items-center gap-1 cursor-pointer ml-auto"
                                                                >
                                                                    <span>Perché serve</span>
                                                                    {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                                                                </button>
                                                            )}

                                                            {item.isManuale && (!isOnlyShop || isGuestMode) && (
                                                                <button
                                                                    type="button"
                                                                    onClick={async () => {
                                                                        await onSavePlan({
                                                                            ...plan,
                                                                            configurazione: {
                                                                                ...plan.configurazione,
                                                                                extraManuali: plan.configurazione.extraManuali.filter(
                                                                                    (ex) => !item.chiaveRiga.includes(ex.id)
                                                                                ),
                                                                            },
                                                                        });
                                                                    }}
                                                                    className="text-red-700 dark:text-red-400 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer hover:underline"
                                                                >
                                                                    <Trash2 size={12} /> Rimuovi
                                                                </button>
                                                            )}
                                                        </div>

                                                        {isExpanded && !isOnlyShop && (
                                                            <div className="mt-2 rounded-xl bg-gray-50 dark:bg-gray-900/60 p-2.5 text-[11px] text-gray-600 dark:text-gray-300 space-y-1">
                                                                <p>
                                                                    Servono {formatQuantityDisplay(item.fabbisognoLordo, item.unita)} · in dispensa{' '}
                                                                    {formatQuantityDisplay(item.dispensaAllocata, item.unita)} · restano da coprire{' '}
                                                                    <strong>{formatQuantityDisplay(item.fabbisognoNetto, item.unita)}</strong>
                                                                </p>
                                                                {item.destinazioni.map((d, i) => (
                                                                    <p key={i}>
                                                                        • {d.date} {d.meal}: {d.recipeName} ({formatQuantityDisplay(d.quantitaDose, d.unita)})
                                                                    </p>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                            );
                        })}
                    </section>
                ))
            )}
        </div>
        <div
            role={undoState ? 'status' : undefined}
            className={cn(
                'fixed inset-x-3 z-40 max-w-lg mx-auto rounded-2xl bg-gray-900 dark:bg-gray-700 text-white px-4 py-2.5 shadow-xl border border-gray-700 dark:border-gray-500 flex items-center justify-between gap-3 text-xs font-bold no-print',
                isGuestMode
                    ? 'bottom-4'
                    : 'bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] md:bottom-5'
            )}
        >
            {undoState ? (
                <>
                    <span className="truncate">Aggiornato «{undoState.item.nome}»</span>
                    <button
                        type="button"
                        onClick={async () => {
                            const target = undoState;
                            setUndoState(null);
                            await handleCheckoffMutation(
                                target.item,
                                {
                                    preso: target.prevState.preso,
                                    quantitaPresaConfezioni: target.prevState.quantitaPresaConfezioni,
                                    quantitaPresaUnita: target.prevState.quantitaPresaUnita,
                                },
                                false
                            );
                        }}
                        className="inline-flex items-center gap-1 underline cursor-pointer min-h-[36px] px-2 shrink-0 text-emerald-300"
                    >
                        <RotateCcw size={13} /> Annulla spunta
                    </button>
                </>
            ) : (
                <>
                    <span>
                        {takenCount} / {summary.items.length} articoli presi
                    </span>
                    <span className="text-emerald-300">
                        Previsto {formatEuroCents(summary.totalePrevistoCentesimi)}
                    </span>
                </>
            )}
        </div>
        </>
    );
}
