import { useState } from 'react';
import { Award, Check, Compass, Plus, Sparkles, SlidersHorizontal, Trash2, Utensils, X } from 'lucide-react';
import { BrancaType } from '@/types';
import { formatCompactDateIt } from '@/lib/cambusa/dates';
import {
    FIELD_ACTIVITY_EFFECT_LABELS,
    getActivitiesForDate,
    getPresetActivitiesForBranca,
} from '@/lib/cambusa/activities';
import {
    FieldActivityMealEffect,
    MealSlotConfig,
    MealSource,
    MealType,
    PlannedFieldActivity,
} from '@/lib/cambusa/types';
import { cn } from '@/lib/utils';

export interface MealSourceOption {
    id: MealSource;
    label: string;
    desc: string;
}

interface MealPlatesSelectorProps {
    branca: BrancaType;
    dates: string[];
    activeDayIdx: number;
    onSelectDay: (idx: number) => void;
    slots: MealSlotConfig[];
    personeRiferimento: number;
    mealLabels: Record<MealType, string>;
    mealSources: MealSourceOption[];
    activities: PlannedFieldActivity[];
    onAddActivity: (activity: PlannedFieldActivity) => void;
    onRemoveActivity: (activityId: string) => void;
    lockedSpecialitaBySlotId: Record<string, { recipeName: string; propostoDa?: string }>;
    onOpenSpecialitaForSlot: (slot: MealSlotConfig) => void;
    onClearSpecialitaForSlot: (slotId: string) => void;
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
        short: 'Al sacco',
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
 * Selettore visivo a "piatti circolari" con Attività di Branca (Uscita Natura, Hike),
 * prove di Specialità Cuoco e dettaglio progressivo (Legge di Prägnanz di Gestalt:
 * si modifica un pasto alla volta invece di mostrare 25 bottoni contemporaneamente).
 */
export function MealPlatesSelector({
    branca,
    dates,
    activeDayIdx,
    onSelectDay,
    slots,
    personeRiferimento,
    mealLabels,
    mealSources,
    activities,
    onAddActivity,
    onRemoveActivity,
    lockedSpecialitaBySlotId,
    onOpenSpecialitaForSlot,
    onClearSpecialitaForSlot,
    onChangeSource,
    onChangePartialExternal,
    onQuickPresetMain,
    onQuickPresetAll,
}: MealPlatesSelectorProps) {
    const activeDate = dates[Math.min(activeDayIdx, Math.max(0, dates.length - 1))] || slots[0]?.date || '';
    const dayActivities = getActivitiesForDate(activities, activeDate);
    const branchPresets = getPresetActivitiesForBranca(branca);

    const [focusedMealId, setFocusedMealId] = useState<string>('');
    const [showCustomActivityForm, setShowCustomActivityForm] = useState(false);
    const [customTitle, setCustomTitle] = useState('');
    const [customEffect, setCustomEffect] = useState<FieldActivityMealEffect>('pranzo_sacco_leggero');

    const activeDetailSlot = slots.find((s) => s.id === focusedMealId) || slots.find((s) => s.meal === 'pranzo') || slots[0];
    const activeCount = slots.filter(
        (s) => s.source === 'cucina_noi' || s.source === 'sacco_nostro'
    ).length;

    const handleAddCustomActivity = () => {
        if (!customTitle.trim() || !activeDate) return;
        onAddActivity({
            id: crypto.randomUUID(),
            presetId: 'personalizzata',
            titolo: customTitle.trim(),
            date: activeDate,
            mealEffect: customEffect,
        });
        setCustomTitle('');
        setShowCustomActivityForm(false);
    };

    return (
        <div className="space-y-4">
            {/* Scorciatoie rapide + contatore */}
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

            {/* Selettore Giorno (mostra indicatore se ci sono attività/specialità) */}
            {dates.length > 1 && (
                <div className="flex gap-2 overflow-x-auto pb-1">
                    {dates.map((d, idx) => {
                        const hasDayAct = getActivitiesForDate(activities, d).length > 0;
                        return (
                            <button
                                key={d}
                                type="button"
                                onClick={() => onSelectDay(idx)}
                                className={cn(
                                    'min-h-[44px] px-4 rounded-2xl text-xs font-extrabold whitespace-nowrap border cursor-pointer shrink-0 transition-all inline-flex items-center gap-1.5',
                                    idx === activeDayIdx
                                        ? 'bg-scout-green text-white border-scout-green shadow-sm'
                                        : 'bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-200 border-gray-200 dark:border-gray-700 hover:border-scout-green/60'
                                )}
                            >
                                <span>
                                    Giorno {idx + 1} · {formatCompactDateIt(d)}
                                </span>
                                {hasDayAct && (
                                    <span
                                        className={cn(
                                            'w-2 h-2 rounded-full',
                                            idx === activeDayIdx ? 'bg-amber-300' : 'bg-scout-green'
                                        )}
                                        aria-hidden="true"
                                    />
                                )}
                            </button>
                        );
                    })}
                </div>
            )}

            {/* Regione Comune 1: Attività speciali della giornata (Uscita Natura, Hike, ecc.) */}
            <div className="rounded-2xl border border-sky-200/80 dark:border-sky-900/60 bg-sky-50/50 dark:bg-sky-950/20 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-black text-sky-950 dark:text-sky-100 flex items-center gap-1.5">
                        <Compass size={15} className="text-sky-600 dark:text-sky-400" aria-hidden="true" />
                        <span>Attività di giornata ({formatCompactDateIt(activeDate)})</span>
                    </p>
                    <button
                        type="button"
                        onClick={() => setShowCustomActivityForm((v) => !v)}
                        className="min-h-[36px] px-2.5 rounded-xl bg-white dark:bg-gray-800 border border-sky-200 dark:border-sky-800 text-[11px] font-extrabold text-sky-900 dark:text-sky-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                        <Plus size={13} aria-hidden="true" />
                        <span>Altra attività</span>
                    </button>
                </div>

                {/* Preset di Branca in 1 tocco */}
                <div className="flex flex-wrap gap-1.5">
                    {branchPresets.map((preset) => {
                        const alreadyAdded = dayActivities.some((a) => a.presetId === preset.presetId);
                        return (
                            <button
                                key={preset.presetId}
                                type="button"
                                disabled={alreadyAdded}
                                onClick={() =>
                                    onAddActivity({
                                        id: crypto.randomUUID(),
                                        presetId: preset.presetId,
                                        titolo: preset.titolo,
                                        date: activeDate,
                                        mealEffect: preset.mealEffect,
                                    })
                                }
                                title={preset.descrizione}
                                className={cn(
                                    'min-h-[38px] px-3 rounded-xl text-xs font-bold border transition-colors inline-flex items-center gap-1.5 cursor-pointer',
                                    alreadyAdded
                                        ? 'bg-scout-green text-white border-scout-green opacity-85 cursor-default'
                                        : 'bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-200 border-sky-200 dark:border-gray-700 hover:border-scout-green'
                                )}
                            >
                                {alreadyAdded ? (
                                    <Check size={13} strokeWidth={3} aria-hidden="true" />
                                ) : (
                                    <Plus size={13} aria-hidden="true" />
                                )}
                                <span>{preset.titolo}</span>
                            </button>
                        );
                    })}
                </div>

                {/* Form attività libera non preimpostata */}
                {showCustomActivityForm && (
                    <div className="rounded-xl bg-white dark:bg-gray-800 border border-sky-200 dark:border-gray-700 p-3 flex flex-wrap items-center gap-2">
                        <input
                            type="text"
                            value={customTitle}
                            onChange={(e) => setCustomTitle(e.target.value)}
                            placeholder="Es. Gita al lago, Gioco cittadino, Giornata genitori..."
                            className="flex-1 min-w-[180px] min-h-[40px] px-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs font-semibold text-gray-900 dark:text-white"
                        />
                        <select
                            value={customEffect}
                            onChange={(e) => setCustomEffect(e.target.value as FieldActivityMealEffect)}
                            aria-label="Impatto sui pasti dell'attività"
                            className="min-h-[40px] px-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs font-bold text-gray-900 dark:text-white"
                        >
                            {Object.entries(FIELD_ACTIVITY_EFFECT_LABELS).map(([k, lbl]) => (
                                <option key={k} value={k}>
                                    {lbl}
                                </option>
                            ))}
                        </select>
                        <button
                            type="button"
                            onClick={handleAddCustomActivity}
                            className="min-h-[40px] px-3.5 rounded-xl bg-scout-green text-white text-xs font-extrabold cursor-pointer"
                        >
                            Aggiungi
                        </button>
                    </div>
                )}

                {/* Attività attive per questo giorno */}
                {dayActivities.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                        {dayActivities.map((act) => (
                            <span
                                key={act.id}
                                className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1 rounded-full bg-white dark:bg-gray-800 border border-sky-300 dark:border-sky-700 text-xs font-extrabold text-sky-900 dark:text-sky-200 shadow-2xs"
                            >
                                <span>{act.titolo}</span>
                                <span className="text-[10px] font-semibold text-gray-500 dark:text-gray-400">
                                    · {FIELD_ACTIVITY_EFFECT_LABELS[act.mealEffect].split(' (')[0]}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => onRemoveActivity(act.id)}
                                    aria-label={`Rimuovi ${act.titolo}`}
                                    className="w-6 h-6 rounded-full hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 flex items-center justify-center cursor-pointer"
                                >
                                    <X size={13} />
                                </button>
                            </span>
                        ))}
                    </div>
                )}
            </div>

            {/* Regione Comune 2: Vassoio dei piatti circolari */}
            <div className="rounded-3xl border border-emerald-200/80 dark:border-emerald-900/50 bg-[#FAF8F4] dark:bg-gray-900/60 p-4 space-y-3">
                <p className="text-[11px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-gray-300 text-center sm:text-left">
                    Tocca un piatto per includerlo o escluderlo · Sotto scegli i dettagli o una Specialità Cuoco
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
                        const specialita = lockedSpecialitaBySlotId[slot.id];
                        const isSelectedForDetail = activeDetailSlot?.id === slot.id;

                        return (
                            <div
                                key={`plate_${slot.id}`}
                                className={cn(
                                    'flex flex-col items-center gap-1.5 p-2 rounded-2xl transition-colors border',
                                    isSelectedForDetail
                                        ? 'bg-white/90 dark:bg-gray-800/90 border-scout-green/50 shadow-2xs'
                                        : 'border-transparent'
                                )}
                            >
                                <button
                                    type="button"
                                    onClick={() => {
                                        setFocusedMealId(slot.id);
                                        onChangeSource(
                                            slot.id,
                                            isManaged ? 'nessun_pasto' : 'cucina_noi'
                                        );
                                    }}
                                    aria-pressed={isManaged}
                                    aria-label={`${mealLabels[slot.meal]}: ${badge.short}. Tocca per attivare o disattivare`}
                                    className="group flex flex-col items-center gap-1.5 min-h-[44px] cursor-pointer focus:outline-none"
                                >
                                    <div
                                        className={cn(
                                            'relative w-20 h-20 rounded-full transition-all duration-200 flex items-center justify-center p-1 border-2',
                                            specialita
                                                ? 'bg-white border-amber-500 shadow-md scale-[1.03]'
                                                : isManaged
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
                                                        specialita
                                                            ? 'bg-amber-500 text-white'
                                                            : slot.source === 'sacco_nostro'
                                                            ? 'bg-scout-blue text-white'
                                                            : 'bg-scout-green text-white'
                                                    )}
                                                >
                                                    {specialita ? (
                                                        <Award size={13} aria-hidden="true" />
                                                    ) : (
                                                        <Check size={13} strokeWidth={3} aria-hidden="true" />
                                                    )}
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
                                            specialita
                                                ? 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-700'
                                                : badge.cls
                                        )}
                                    >
                                        {specialita ? 'Specialità' : badge.short}
                                    </span>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => setFocusedMealId(slot.id)}
                                    className="text-[10px] font-bold text-scout-green-dark dark:text-emerald-300 hover:underline min-h-[28px] px-2 cursor-pointer"
                                >
                                    {isSelectedForDetail ? 'Selezionato' : 'Dettagli'}
                                </button>
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* Regione Comune 3: Dettaglio focalizzato sul pasto selezionato (Gestalt Prägnanz) */}
            {activeDetailSlot && (
                <div className="rounded-3xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4 space-y-3.5 shadow-2xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-gray-100 dark:border-gray-700">
                        <div className="flex items-center gap-2">
                            <SlidersHorizontal size={15} className="text-scout-green" aria-hidden="true" />
                            <h3 className="text-sm font-black text-gray-900 dark:text-white">
                                Opzioni per {mealLabels[activeDetailSlot.meal]} · {formatCompactDateIt(activeDetailSlot.date)}
                            </h3>
                        </div>

                        <div className="flex flex-wrap gap-1">
                            {slots.map((s) => (
                                <button
                                    key={`tab_${s.id}`}
                                    type="button"
                                    onClick={() => setFocusedMealId(s.id)}
                                    className={cn(
                                        'min-h-[34px] px-2.5 rounded-lg text-[11px] font-extrabold cursor-pointer transition-colors',
                                        s.id === activeDetailSlot.id
                                            ? 'bg-scout-green text-white'
                                            : 'bg-gray-100 dark:bg-gray-900 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
                                    )}
                                >
                                    {mealLabels[s.meal]}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* 5 sorgenti pasto */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                        {mealSources.map((ms) => (
                            <button
                                key={ms.id}
                                type="button"
                                onClick={() => onChangeSource(activeDetailSlot.id, ms.id)}
                                aria-pressed={activeDetailSlot.source === ms.id}
                                className={cn(
                                    'min-h-[48px] px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer',
                                    activeDetailSlot.source === ms.id
                                        ? 'bg-scout-green text-white border-scout-green'
                                        : 'bg-gray-50/70 dark:bg-gray-900/50 text-gray-800 dark:text-gray-200 border-gray-200 dark:border-gray-700 hover:border-scout-green/50'
                                )}
                            >
                                <p className="text-xs font-extrabold leading-tight">{ms.label}</p>
                                <p
                                    className={cn(
                                        'text-[10px] leading-tight mt-0.5',
                                        activeDetailSlot.source === ms.id ? 'text-white/85' : 'text-gray-500 dark:text-gray-400'
                                    )}
                                >
                                    {ms.desc}
                                </p>
                            </button>
                        ))}
                    </div>

                    {/* Specialità Cuoco + quota esterni per il pasto selezionato */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-gray-100 dark:border-gray-700">
                        {lockedSpecialitaBySlotId[activeDetailSlot.id] ? (
                            <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 px-3 py-2 text-xs">
                                <Award size={16} className="text-amber-600 shrink-0" aria-hidden="true" />
                                <span className="font-extrabold text-amber-950 dark:text-amber-100">
                                    {lockedSpecialitaBySlotId[activeDetailSlot.id].recipeName}
                                    {lockedSpecialitaBySlotId[activeDetailSlot.id].propostoDa
                                        ? ` (${lockedSpecialitaBySlotId[activeDetailSlot.id].propostoDa})`
                                        : ''}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => onClearSpecialitaForSlot(activeDetailSlot.id)}
                                    className="min-h-[32px] px-2 rounded-lg text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/30 font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                    <Trash2 size={12} /> Rimuovi
                                </button>
                            </div>
                        ) : (
                            <button
                                type="button"
                                onClick={() => onOpenSpecialitaForSlot(activeDetailSlot)}
                                className="min-h-[44px] px-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                                <Award size={15} aria-hidden="true" />
                                <span>Assegna ricetta Specialità Cuoco a {mealLabels[activeDetailSlot.meal].toLowerCase()}</span>
                            </button>
                        )}

                        {(activeDetailSlot.source === 'cucina_noi' || activeDetailSlot.source === 'sacco_nostro') && (
                            <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700 dark:text-gray-300">
                                <span>Di cui esterni non in cambusa:</span>
                                <input
                                    type="number"
                                    min={0}
                                    max={personeRiferimento}
                                    value={activeDetailSlot.partialExternalCount ?? 0}
                                    onChange={(e) => {
                                        const ext = Math.max(0, Number(e.target.value) || 0);
                                        onChangePartialExternal(activeDetailSlot.id, ext || null);
                                    }}
                                    className="w-16 min-h-[38px] text-center rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs font-bold"
                                />
                            </label>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
