import { Check, Plus, ShoppingBag, Store, Trash2, Compass, Flame, Wallet, Sparkles } from 'lucide-react';
import { formatCompactDateIt } from '@/lib/cambusa/dates';
import { ShoppingWindow, StoreDef } from '@/lib/cambusa/types';
import { cn } from '@/lib/utils';

export type CookingStyleFocus = 'pratico' | 'risparmio' | 'una_pentola' | 'tradizione';

interface CookingStylePickerProps {
    selectedFocus: CookingStyleFocus;
    onSelectFocus: (focus: CookingStyleFocus) => void;
}

const STYLE_CARDS: Array<{
    id: CookingStyleFocus;
    label: string;
    subtitle: string;
    accentCls: string;
    icon: typeof Flame;
}> = [
    {
        id: 'pratico',
        label: 'Pratico e veloce',
        subtitle: 'Poca fatica tra un’attività e l’altra',
        accentCls: 'bg-sky-50 text-sky-900 border-sky-200 dark:bg-sky-950/40 dark:text-sky-200 dark:border-sky-800',
        icon: Compass,
    },
    {
        id: 'risparmio',
        label: 'Budget leggero',
        subtitle: 'Privilegia ricette semplici ed economiche',
        accentCls: 'bg-emerald-50 text-emerald-900 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800',
        icon: Wallet,
    },
    {
        id: 'una_pentola',
        label: 'Poche pentole',
        subtitle: 'Ideale per campo e lavaggio veloce',
        accentCls: 'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800',
        icon: Flame,
    },
    {
        id: 'tradizione',
        label: 'Tradizione scout',
        subtitle: 'Varietà equilibrata e piatti da campo',
        accentCls: 'bg-purple-50 text-purple-900 border-purple-200 dark:bg-purple-950/40 dark:text-purple-200 dark:border-purple-800',
        icon: Sparkles,
    },
];

/**
 * Griglia di card atmosfera/stile cucina (video frames 00:03) adattata al gergo scout Orme.
 */
export function CookingStylePicker({ selectedFocus, onSelectFocus }: CookingStylePickerProps) {
    return (
        <div className="space-y-2">
            <span className="text-xs font-bold text-gray-700 dark:text-gray-200">
                Stile della cambusa
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {STYLE_CARDS.map((card) => {
                    const Icon = card.icon;
                    const active = selectedFocus === card.id;
                    return (
                        <button
                            key={card.id}
                            type="button"
                            onClick={() => onSelectFocus(card.id)}
                            aria-pressed={active}
                            className={cn(
                                'relative rounded-2xl border p-3 text-left transition-all cursor-pointer min-h-[82px] flex flex-col justify-between gap-2',
                                active
                                    ? 'bg-scout-green text-white border-scout-green shadow-sm scale-[1.01]'
                                    : 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 hover:border-scout-green/60'
                            )}
                        >
                            <div className="flex items-center justify-between gap-1">
                                <span
                                    className={cn(
                                        'w-8 h-8 rounded-xl flex items-center justify-center border text-xs',
                                        active ? 'bg-white/20 border-white/30 text-white' : card.accentCls
                                    )}
                                >
                                    <Icon size={16} aria-hidden="true" />
                                </span>
                                {active && (
                                    <span className="w-5 h-5 rounded-full bg-white text-scout-green flex items-center justify-center">
                                        <Check size={12} strokeWidth={3} aria-hidden="true" />
                                    </span>
                                )}
                            </div>
                            <div>
                                <p className={cn('text-xs font-black leading-tight', active ? 'text-white' : 'text-gray-900 dark:text-white')}>
                                    {card.label}
                                </p>
                                <p className={cn('text-[10px] leading-tight mt-0.5', active ? 'text-white/85' : 'text-gray-500 dark:text-gray-400')}>
                                    {card.subtitle}
                                </p>
                            </div>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

const STORE_PRESETS: Array<{
    id: string;
    nome: string;
    shortBadge: string;
    colorCls: string;
    tipologia: StoreDef['tipologia'];
}> = [
    {
        id: 'store_supermercato',
        nome: 'Supermercato',
        shortBadge: 'SUPER',
        colorCls: 'bg-sky-600 text-white',
        tipologia: 'supermercato',
    },
    {
        id: 'store_discount',
        nome: 'Alimentari / Spesa locale',
        shortBadge: 'ALIM',
        colorCls: 'bg-amber-500 text-gray-950',
        tipologia: 'altro',
    },
    {
        id: 'store_mercato',
        nome: 'Mercato / Bottega',
        shortBadge: 'MKT',
        colorCls: 'bg-emerald-600 text-white',
        tipologia: 'mercato',
    },
    {
        id: 'store_decido_dopo',
        nome: 'Decido dopo',
        shortBadge: 'DOPO',
        colorCls: 'bg-gray-600 text-white',
        tipologia: 'decido_dopo',
    },
];

interface StoreTilePickerProps {
    selectedStores: StoreDef[];
    onToggleStore: (preset: { id: string; nome: string; tipologia: StoreDef['tipologia'] }) => void;
}

/**
 * Griglia di tile negozi con badge + segno di spunta nell'angolo (video frames 00:01–00:02).
 */
export function StoreTilePicker({ selectedStores, onToggleStore }: StoreTilePickerProps) {
    const activeIds = new Set(selectedStores.map((s) => s.id));

    return (
        <div className="space-y-2.5">
            <h3 className="text-sm font-extrabold text-gray-900 dark:text-white flex items-center gap-1.5">
                <Store size={16} className="text-scout-green" aria-hidden="true" />
                <span>Dove pensi di comprare?</span>
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {STORE_PRESETS.map((preset) => {
                    const selected = activeIds.has(preset.id);
                    return (
                        <button
                            key={preset.id}
                            type="button"
                            onClick={() => onToggleStore(preset)}
                            aria-pressed={selected}
                            className={cn(
                                'relative min-h-[84px] rounded-2xl border p-3 flex flex-col items-center justify-center gap-2 transition-all cursor-pointer',
                                selected
                                    ? 'bg-emerald-50/70 dark:bg-emerald-950/40 border-scout-green shadow-xs'
                                    : 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 hover:border-scout-green/60'
                            )}
                        >
                            <span
                                className={cn(
                                    'absolute top-2 right-2 w-5 h-5 rounded-full flex items-center justify-center border text-xs',
                                    selected
                                        ? 'bg-scout-green border-scout-green text-white'
                                        : 'border-gray-300 dark:border-gray-600 text-transparent'
                                )}
                            >
                                <Check size={12} strokeWidth={3} aria-hidden="true" />
                            </span>

                            <span
                                className={cn(
                                    'px-2.5 py-1 rounded-xl text-[11px] font-black tracking-wide shadow-2xs',
                                    preset.colorCls
                                )}
                            >
                                {preset.shortBadge}
                            </span>
                            <span className="text-xs font-extrabold text-gray-900 dark:text-white text-center leading-tight">
                                {preset.nome}
                            </span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

interface ShoppingSackCalendarProps {
    finestre: ShoppingWindow[];
    onAddWindow: () => void;
    onUpdateWindow: (idx: number, patch: Partial<ShoppingWindow>) => void;
    onRemoveWindow: (id: string) => void;
}

/**
 * Schede "sacchetto spesa" per le finestre di acquisto e rifornimenti (video frames 00:12–00:15).
 */
export function ShoppingSackCalendar({
    finestre,
    onAddWindow,
    onUpdateWindow,
    onRemoveWindow,
}: ShoppingSackCalendarProps) {
    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-extrabold text-gray-900 dark:text-white flex items-center gap-1.5">
                    <ShoppingBag size={16} className="text-scout-green" aria-hidden="true" />
                    <span>Momenti di spesa</span>
                </h3>
                <button
                    type="button"
                    onClick={onAddWindow}
                    className="min-h-[44px] px-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-scout-green-dark dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer border border-emerald-200 dark:border-emerald-800"
                >
                    <Plus size={14} aria-hidden="true" />
                    <span>Aggiungi rifornimento</span>
                </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {finestre.map((w, idx) => (
                    <div
                        key={w.id}
                        className="rounded-2xl border border-gray-200 dark:border-gray-700 p-3.5 bg-[#FAF8F4] dark:bg-gray-900/50 space-y-2.5"
                    >
                        <div className="flex items-center gap-2.5">
                            <div className="w-10 h-10 rounded-2xl bg-white dark:bg-gray-800 border border-amber-200 dark:border-amber-800/70 flex items-center justify-center shrink-0">
                                <ShoppingBag size={18} className="text-scout-green" aria-hidden="true" />
                            </div>
                            <div className="min-w-0 flex-1">
                                <p className="text-[10px] font-black uppercase tracking-wide text-scout-green-dark dark:text-emerald-300">
                                    {w.isPartenza ? 'Prima della partenza' : `Rifornimento #${idx + 1}`} ·{' '}
                                    {formatCompactDateIt(w.beforeDate || w.date)}
                                </p>
                                <input
                                    type="text"
                                    value={w.label}
                                    onChange={(e) => onUpdateWindow(idx, { label: e.target.value })}
                                    aria-label={`Nome finestra spesa ${idx + 1}`}
                                    className="w-full min-h-[38px] mt-0.5 px-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs font-extrabold text-gray-900 dark:text-white"
                                />
                            </div>
                            {finestre.length > 1 && (
                                <button
                                    type="button"
                                    onClick={() => onRemoveWindow(w.id)}
                                    aria-label="Rimuovi finestra"
                                    className="min-w-[44px] min-h-[44px] rounded-xl text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center justify-center cursor-pointer shrink-0"
                                >
                                    <Trash2 size={15} />
                                </button>
                            )}
                        </div>

                        <div className="flex items-center gap-2">
                            <span className="text-[11px] font-bold text-gray-600 dark:text-gray-300 shrink-0">
                                Data spesa:
                            </span>
                            <input
                                type="date"
                                value={w.beforeDate || w.date}
                                onChange={(e) =>
                                    onUpdateWindow(idx, { date: e.target.value, beforeDate: e.target.value })
                                }
                                aria-label={`Data spesa ${idx + 1}`}
                                className="flex-1 min-h-[40px] px-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs font-bold"
                            />
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}
