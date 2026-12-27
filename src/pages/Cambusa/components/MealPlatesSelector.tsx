import { Check, Sparkles, Utensils } from 'lucide-react';
import { formatCompactDateIt } from '@/lib/cambusa/dates';
import { MealSlotConfig, MealSource, MealType } from '@/lib/cambusa/types';
import { cn } from '@/lib/utils';

export interface MealSourceOption {
    id: MealSource;
    label: string;
    desc: string;
}

interface MealPlatesSelectorProps {
    dates: string[];
    activeDayIdx: number;
    onSelectDay: (idx: number) => void;
    slots: MealSlotConfig[];
    personeRiferimento: number;
    mealLabels: Record<MealType, string>;
    mealSources: MealSourceOption[];
    onChangeSource: (slotId: string, source: MealSource) => void;
    onChangePartialExternal: (slotId: string, externalCount: number | null) => void;
    onQuickPresetMain: () => void;
    onQuickPresetAll: () => void;
}

const MEAL_DISH_IMAGE: Record<MealType, { img: string; saccoImg?: string; alt: string }> = {
    colazione: { img: '/images/cambusa/dish-colazione.jpg', alt: 'Piatto colazione scout' },
    spuntino: { img: '/images/cambusa/dish-frutta.jpg', alt: 'Spuntino frutta e biscotti' },
    pranzo: {
        img: '/images/cambusa/dish-pasta.jpg',
        saccoImg: '/images/cambusa/dish-panino.jpg',
        alt: 'Piatto pranzo scout',
    },
    merenda: { img: '/images/cambusa/dish-frutta.jpg', alt: 'Merenda scout' },
    cena: {
        img: '/images/cambusa/dish-zuppa.jpg',
        saccoImg: '/images/cambusa/dish-panino.jpg',
        alt: 'Piatto cena calda',
    },
    extra: { img: '/images/cambusa/dish-insalata.jpg', alt: 'Piatto extra' },
};

const SOURCE_BADGE: Record<MealSource, { short: string; cls: string }> = {
    cucina_noi: {
        short: 'In cambusa',
        cls: 'bg-emerald-600 text-white border-emerald-700',
    },
    sacco_nostro: {
        short: 'Al sacco nostro',
        cls: 'bg-sky-600 text-white border-sky-700',
    },
    portato_casa: {
        short: 'Da casa',
        cls: 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-700',
    },
    struttura: {
        short: 'Struttura',
        cls: 'bg-purple-100 text-purple-900 border-purple-300 dark:bg-purple-950/70 dark:text-purple-200 dark:border-purple-700',
    },
    nessun_pasto: {
        short: 'Off',
        cls: 'bg-gray-200 text-gray-600 border-gray-300 dark:bg-gray-700 dark:text-gray-300 dark:border-gray-600',
    },
};

/**
 * Selettore visivo a "piatti circolari" ispirato al video interattivo:
 * ogni pasto del giorno ha un piatto illustrato che si riempie con il tocco,
 * abbinato al dettaglio completo delle 5 sorgenti Orme e degli esterni.
 */
export function MealPlatesSelector({
    dates,
    activeDayIdx,
    onSelectDay,
    slots,
    personeRiferimento,
    mealLabels,
    mealSources,
    onChangeSource,
    onChangePartialExternal,
    onQuickPresetMain,
    onQuickPresetAll,
}: MealPlatesSelectorProps) {
    const activeCount = slots.filter(
        (s) => s.source === 'cucina_noi' || s.source === 'sacco_nostro'
    ).length;

    return (
        <div className="space-y-4">
            {/* Scorciatoie rapide */}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                    <button
                        type="button"
                        onClick={onQuickPresetMain}
                        className="min-h-[44px] px-3.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 hover:border-scout-green text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                        <Utensils size={14} className="text-scout-green" aria-hidden="true" />
                        <span>Colazioni, pranzi e cene</span>
                    </button>
                    <button
                        type="button"
                        onClick={onQuickPresetAll}
                        className="min-h-[44px] px-3.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 hover:border-scout-green text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                        <Sparkles size={14} className="text-scout-blue" aria-hidden="true" />
                        <span>Tutti i 5 momenti</span>
                    </button>
                </div>
                <span className="px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-scout-green-dark dark:text-emerald-300 text-xs font-extrabold">
                    {activeCount}/{slots.length} piatti in cambusa oggi
                </span>
            </div>

            {/* Giorni */}
            {dates.length > 1 && (
                <div className="flex gap-2 overflow-x-auto pb-1">
                    {dates.map((d, idx) => (
                        <button
                            key={d}
                            type="button"
                            onClick={() => onSelectDay(idx)}
                            className={cn(
                                'min-h-[44px] px-4 rounded-2xl text-xs font-extrabold whitespace-nowrap border cursor-pointer shrink-0 transition-all',
                                idx === activeDayIdx
                                    ? 'bg-scout-green text-white border-scout-green shadow-sm'
                                    : 'bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-200 border-gray-200 dark:border-gray-700 hover:border-scout-green/60'
                            )}
                        >
                            Giorno {idx + 1} · {formatCompactDateIt(d)}
                        </button>
                    ))}
                </div>
            )}

            {/* Vassoio dei piatti circolari (stile video tattile) */}
            <div className="rounded-3xl border border-emerald-200/80 dark:border-emerald-900/50 bg-[#FAF8F4] dark:bg-gray-900/60 p-4">
                <p className="text-[11px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-gray-300 mb-3 text-center sm:text-left">
                    Tocca un piatto per includerlo o escluderlo subito dal menu del giorno
                </p>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
                    {slots.map((slot) => {
                        const isManaged = slot.source === 'cucina_noi' || slot.source === 'sacco_nostro';
                        const imgCfg = MEAL_DISH_IMAGE[slot.meal] || MEAL_DISH_IMAGE.extra;
                        const dishSrc =
                            slot.source === 'sacco_nostro' && imgCfg.saccoImg
                                ? imgCfg.saccoImg
                                : imgCfg.img;
                        const badge = SOURCE_BADGE[slot.source];

                        return (
                            <button
                                key={`plate_${slot.id}`}
                                type="button"
                                onClick={() =>
                                    onChangeSource(
                                        slot.id,
                                        isManaged ? 'nessun_pasto' : 'cucina_noi'
                                    )
                                }
                                aria-pressed={isManaged}
                                aria-label={`${mealLabels[slot.meal]}: ${badge.short}. Tocca per attivare o disattivare`}
                                className="group flex flex-col items-center gap-1.5 min-h-[44px] cursor-pointer focus:outline-none"
                            >
                                <div
                                    className={cn(
                                        'relative w-20 h-20 sm:w-22 sm:h-22 rounded-full transition-all duration-200 flex items-center justify-center p-1 border-2',
                                        isManaged
                                            ? 'bg-white border-scout-green shadow-md scale-[1.03]'
                                            : 'bg-white/60 dark:bg-gray-800/70 border-dashed border-gray-300 dark:border-gray-600 opacity-75 group-hover:opacity-100'
                                    )}
                                >
                                    {isManaged ? (
                                        <>
                                            <img
                                                src={dishSrc}
                                                alt={imgCfg.alt}
                                                className="w-full h-full object-cover rounded-full cambusa-pop-in"
                                            />
                                            <span
                                                className={cn(
                                                    'absolute -top-1 -right-1 w-6 h-6 rounded-full flex items-center justify-center shadow-xs border border-white',
                                                    slot.source === 'sacco_nostro'
                                                        ? 'bg-scout-blue text-white'
                                                        : 'bg-scout-green text-white'
                                                )}
                                            >
                                                <Check size={13} strokeWidth={3} aria-hidden="true" />
                                            </span>
                                        </>
                                    ) : (
                                        <span className="text-[10px] font-extrabold text-gray-500 dark:text-gray-300 px-2 text-center leading-tight">
                                            {badge.short}
                                        </span>
                                    )}
                                </div>
                                <span className="text-xs font-extrabold text-gray-900 dark:text-white leading-tight">
                                    {mealLabels[slot.meal]}
                                </span>
                                <span
                                    className={cn(
                                        'px-2 py-0.5 rounded-full text-[10px] font-bold border',
                                        badge.cls
                                    )}
                                >
                                    {badge.short}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Dettaglio sorgenti ed esterni per ciascun pasto del giorno */}
            <div className="space-y-2.5">
                {slots.map((slot) => (
                    <div
                        key={slot.id}
                        className="rounded-2xl border border-gray-200 dark:border-gray-700 p-3.5 space-y-2.5 bg-gray-50/70 dark:bg-gray-900/40"
                    >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-extrabold text-gray-900 dark:text-white">
                                {mealLabels[slot.meal]} · {formatCompactDateIt(slot.date)}
                            </span>
                            {(slot.source === 'cucina_noi' || slot.source === 'sacco_nostro') && (
                                <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700 dark:text-gray-300">
                                    <span>Di cui esterni non in cambusa:</span>
                                    <input
                                        type="number"
                                        min={0}
                                        max={personeRiferimento}
                                        value={slot.partialExternalCount ?? 0}
                                        onChange={(e) => {
                                            const ext = Math.max(0, Number(e.target.value) || 0);
                                            onChangePartialExternal(slot.id, ext || null);
                                        }}
                                        className="w-16 min-h-[38px] text-center rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs font-bold"
                                    />
                                </label>
                            )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                            {mealSources.map((ms) => (
                                <button
                                    key={ms.id}
                                    type="button"
                                    onClick={() => onChangeSource(slot.id, ms.id)}
                                    aria-pressed={slot.source === ms.id}
                                    className={cn(
                                        'min-h-[44px] px-2.5 py-1.5 rounded-xl border text-left transition-colors cursor-pointer',
                                        slot.source === ms.id
                                            ? 'bg-scout-green text-white border-scout-green'
                                            : 'bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-200 border-gray-200 dark:border-gray-700 hover:border-scout-green/50'
                                    )}
                                >
                                    <p className="text-[11px] font-extrabold leading-tight">{ms.label}</p>
                                    <p
                                        className={cn(
                                            'text-[10px] leading-tight mt-0.5',
                                            slot.source === ms.id ? 'text-white/85' : 'text-gray-500 dark:text-gray-400'
                                        )}
                                    >
                                        {ms.desc}
                                    </p>
                                </button>
                            ))}
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}
