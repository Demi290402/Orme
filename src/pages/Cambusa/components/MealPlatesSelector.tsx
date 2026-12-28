import { useState } from 'react';
import {
    ArrowLeft,
    ArrowRight,
    Award,
    Backpack,
    Building2,
    CalendarDays,
    Check,
    ChevronDown,
    ChevronUp,
    Compass,
    Copy,
    Flame,
    Home,
    Plus,
    Trash2,
    X,
} from 'lucide-react';
import { BrancaType } from '@/types';
import { formatCompactDateIt, getWeekdayLabelIt } from '@/lib/cambusa/dates';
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

interface MealPlatesSelectorProps {
    branca: BrancaType;
    dates: string[];
    activeDayIdx: number;
    reviewedDayIndices: number[];
    onSelectDay: (idx: number) => void;
    allSlots: MealSlotConfig[];
    personeRiferimento: number;
    mealLabels: Record<MealType, string>;
    activities: PlannedFieldActivity[];
    onAddActivity: (activity: PlannedFieldActivity) => void;
    onRemoveActivity: (activityId: string) => void;
    lockedSpecialitaBySlotId: Record<string, { recipeName: string; propostoDa?: string }>;
    onOpenSpecialitaForSlot: (slot: MealSlotConfig) => void;
    onClearSpecialitaForSlot: (slotId: string) => void;
    onChangeSource: (slotId: string, source: MealSource) => void;
    onChangePartialExternal: (slotId: string, externalCount: number | null) => void;
    onApplyDayPreset: (date: string, preset: 'principali' | 'tutti_5') => void;
    onCopyToCentralDays?: (sourceDate: string, jumpToLastDay: boolean) => void;
}

const MEAL_DISH_IMAGE: Record<MealType, { img: string; saccoImg?: string; alt: string; timeHint: string }> = {
    colazione: {
        img: '/images/cambusa/dish-colazione.jpg',
        alt: 'Colazione scout',
        timeHint: 'Mattina',
    },
    spuntino: {
        img: '/images/cambusa/dish-frutta.jpg',
        alt: 'Spuntino metà mattina',
        timeHint: 'Metà mattina',
    },
    pranzo: {
        img: '/images/cambusa/dish-pasta.jpg',
        saccoImg: '/images/cambusa/dish-panino.jpg',
        alt: 'Pranzo scout',
        timeHint: 'Mezzogiorno',
    },
    merenda: {
        img: '/images/cambusa/dish-frutta.jpg',
        alt: 'Merenda pomeriggio',
        timeHint: 'Pomeriggio',
    },
    cena: {
        img: '/images/cambusa/dish-zuppa.jpg',
        saccoImg: '/images/cambusa/dish-panino.jpg',
        alt: 'Cena calda',
        timeHint: 'Sera',
    },
    extra: {
        img: '/images/cambusa/dish-insalata.jpg',
        alt: 'Pasto extra',
        timeHint: 'Extra',
    },
};

const STATUS_PILL: Record<MealSource, { label: string; cls: string }> = {
    cucina_noi: {
        label: 'Cuciniamo noi',
        cls: 'bg-emerald-600 text-white border-emerald-700',
    },
    sacco_nostro: {
        label: 'Al sacco (cambusa)',
        cls: 'bg-sky-600 text-white border-sky-700',
    },
    portato_casa: {
        label: 'Portato da casa',
        cls: 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-700',
    },
    struttura: {
        label: 'Fornito dal posto',
        cls: 'bg-purple-100 text-purple-900 border-purple-300 dark:bg-purple-950/70 dark:text-purple-200 dark:border-purple-700',
    },
    nessun_pasto: {
        label: 'Non previsto',
        cls: 'bg-gray-100 text-gray-600 border-gray-300 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-600',
    },
};

function getDayRoleMeta(idx: number, total: number): { label: string; hint: string; badgeCls: string } {
    if (total <= 1) {
        return {
            label: 'Giornata unica',
            hint: 'Scegli per ogni momento se cucinate voi, fate pranzo al sacco o lo portano da casa.',
            badgeCls: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-200',
        };
    }
    if (idx === 0) {
        return {
            label: '1° giorno · Arrivo',
            hint: 'Controlla il pranzo di arrivo (spesso portato da casa nello zainetto) e la prima cena.',
            badgeCls: 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200',
        };
    }
    if (idx === total - 1) {
        return {
            label: 'Ultimo giorno · Partenza',
            hint: 'Controlla l’ultimo pranzo prima del rientro e lascia su «Non serve» i pasti dopo la chiusura.',
            badgeCls: 'bg-sky-100 text-sky-900 dark:bg-sky-950/70 dark:text-sky-200',
        };
    }
    return {
        label: 'Giorno centrale',
        hint: 'Giornata piena di campo: imposta pasti caldi oppure pranzo al sacco se c’è un’uscita o hike.',
        badgeCls: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-200',
    };
}

/**
 * Scheda Giornata Cronologica reinventata da zero (Gestalt: Regione Comune + Prossimità):
 * - Banner giorno in primo piano con avanzamento visivo Giorno 1 -> Ultimo Giorno
 * - Ogni pasto (Colazione -> Cena) ha le proprie scelte dirette a 1 tocco dentro la stessa riga,
 *   senza pannelli separati in fondo alla pagina né doppi tab da scorrere.
 */
export function MealPlatesSelector({
    branca,
    dates,
    activeDayIdx,
    reviewedDayIndices,
    onSelectDay,
    allSlots,
    personeRiferimento,
    mealLabels,
    activities,
    onAddActivity,
    onRemoveActivity,
    lockedSpecialitaBySlotId,
    onOpenSpecialitaForSlot,
    onClearSpecialitaForSlot,
    onChangeSource,
    onChangePartialExternal,
    onApplyDayPreset,
    onCopyToCentralDays,
}: MealPlatesSelectorProps) {
    const safeIdx = Math.min(activeDayIdx, Math.max(0, dates.length - 1));
    const activeDate = dates[safeIdx] || allSlots[0]?.date || '';
    const daySlots = allSlots.filter((s) => s.date === activeDate);
    const dayActivities = getActivitiesForDate(activities, activeDate);
    const branchPresets = getPresetActivitiesForBranca(branca);
    const reviewedSet = new Set(reviewedDayIndices);

    const [expandedOptionsSlotId, setExpandedOptionsSlotId] = useState<string | null>(null);
    const [showCustomActivityForm, setShowCustomActivityForm] = useState(false);
    const [customTitle, setCustomTitle] = useState('');
    const [customEffect, setCustomEffect] = useState<FieldActivityMealEffect>('pranzo_sacco_leggero');
    const [copiedFeedback, setCopiedFeedback] = useState(false);

    const activeCambusaCount = daySlots.filter(
        (s) => s.source === 'cucina_noi' || s.source === 'sacco_nostro'
    ).length;

    const dayRole = getDayRoleMeta(safeIdx, dates.length);
    const isCentralDayInLongCamp = dates.length >= 4 && safeIdx > 0 && safeIdx < dates.length - 1;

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

    const handleCopyCentral = (jumpToLast: boolean) => {
        if (!onCopyToCentralDays || !activeDate) return;
        onCopyToCentralDays(activeDate, jumpToLast);
        setCopiedFeedback(true);
        window.setTimeout(() => setCopiedFeedback(false), 2400);
    };

    return (
        <div className="space-y-4">
            {/* 1. Striscia panoramica di TUTTI i giorni (evidenzia i giorni già controllati vs da vedere) */}
            {dates.length > 1 && (
                <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-extrabold text-gray-600 dark:text-gray-300 px-0.5">
                        <span>
                            Percorso giorni ({Math.min(dates.length, reviewedSet.size)} di {dates.length} controllati)
                        </span>
                        <span>Giorno {safeIdx + 1} attivo</span>
                    </div>
                    <div
                        role="tablist"
                        aria-label="Giorni del campo"
                        className="flex gap-2 overflow-x-auto pb-1.5"
                    >
                        {dates.map((d, idx) => {
                            const isCurrent = idx === safeIdx;
                            const isReviewed = reviewedSet.has(idx);
                            const slotsForD = allSlots.filter((s) => s.date === d);
                            const cambusaForD = slotsForD.filter(
                                (s) => s.source === 'cucina_noi' || s.source === 'sacco_nostro'
                            ).length;
                            const saccoForD = slotsForD.filter((s) => s.source === 'sacco_nostro').length;
                            const hasAct = getActivitiesForDate(activities, d).length > 0;

                            return (
                                <button
                                    key={d}
                                    type="button"
                                    role="tab"
                                    aria-selected={isCurrent}
                                    onClick={() => onSelectDay(idx)}
                                    className={cn(
                                        'min-h-[56px] px-3.5 py-2 rounded-2xl text-left border-2 transition-all cursor-pointer shrink-0 flex flex-col justify-center gap-0.5',
                                        isCurrent
                                            ? 'bg-scout-green text-white border-scout-green shadow-md scale-[1.01]'
                                            : isReviewed
                                            ? 'bg-emerald-50/80 dark:bg-emerald-950/35 text-gray-900 dark:text-white border-emerald-300 dark:border-emerald-800 hover:border-scout-green'
                                            : 'bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-200 border-amber-300/90 dark:border-amber-700/80 hover:border-scout-green'
                                    )}
                                >
                                    <div className="flex items-center gap-1.5">
                                        <span className="text-xs font-black whitespace-nowrap">
                                            G{idx + 1} · {getWeekdayLabelIt(d)} {formatCompactDateIt(d)}
                                        </span>
                                        {isCurrent ? (
                                            <span className="px-1.5 py-0.2 rounded bg-white/20 text-[10px] font-black">
                                                Ora
                                            </span>
                                        ) : isReviewed ? (
                                            <Check
                                                size={13}
                                                strokeWidth={3}
                                                className="text-scout-green dark:text-emerald-400 shrink-0"
                                                aria-label="Giorno controllato"
                                            />
                                        ) : (
                                            <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" title="Da controllare" />
                                        )}
                                    </div>
                                    <span
                                        className={cn(
                                            'text-[10px] font-bold whitespace-nowrap',
                                            isCurrent ? 'text-white/90' : 'text-gray-500 dark:text-gray-400'
                                        )}
                                    >
                                        {cambusaForD} in cambusa
                                        {saccoForD > 0 ? ` (${saccoForD} sacco)` : ''}
                                        {hasAct ? ' · uscita' : ''}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* 2. Hero Card del Giorno Attivo */}
            <div className="rounded-3xl border-2 border-scout-green/40 dark:border-emerald-700/60 bg-gradient-to-br from-emerald-50/90 via-[#FAF8F4] to-white dark:from-emerald-950/40 dark:via-gray-900 dark:to-gray-800 p-4 sm:p-5 space-y-3 shadow-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-scout-green text-white text-xs font-black tracking-wide">
                                <CalendarDays size={13} aria-hidden="true" />
                                <span>
                                    GIORNO {safeIdx + 1} DI {dates.length}
                                </span>
                            </span>
                            <span className={cn('px-2.5 py-1 rounded-xl text-[11px] font-extrabold', dayRole.badgeCls)}>
                                {dayRole.label}
                            </span>
                            <span className="px-2.5 py-1 rounded-xl bg-white/90 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-[11px] font-extrabold text-gray-800 dark:text-gray-200">
                                {activeCambusaCount} {activeCambusaCount === 1 ? 'pasto' : 'pasti'} in cambusa
                            </span>
                        </div>
                        <h3 className="text-lg sm:text-xl font-black text-gray-900 dark:text-white">
                            {getWeekdayLabelIt(activeDate)} {formatCompactDateIt(activeDate)}
                        </h3>
                        <p className="text-xs text-gray-600 dark:text-gray-300">{dayRole.hint}</p>
                    </div>

                    {/* Frecce giorno rapido + scorciatoie solo per OGGI */}
                    <div className="flex flex-wrap items-center gap-1.5">
                        {dates.length > 1 && (
                            <div className="inline-flex items-center gap-1 mr-1">
                                <button
                                    type="button"
                                    disabled={safeIdx === 0}
                                    onClick={() => onSelectDay(Math.max(0, safeIdx - 1))}
                                    aria-label="Giorno precedente"
                                    className="min-w-[40px] min-h-[40px] rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 flex items-center justify-center disabled:opacity-35 cursor-pointer"
                                >
                                    <ArrowLeft size={16} />
                                </button>
                                <button
                                    type="button"
                                    disabled={safeIdx >= dates.length - 1}
                                    onClick={() => onSelectDay(Math.min(dates.length - 1, safeIdx + 1))}
                                    aria-label="Giorno successivo"
                                    className="min-w-[40px] min-h-[40px] rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 flex items-center justify-center disabled:opacity-35 cursor-pointer"
                                >
                                    <ArrowRight size={16} />
                                </button>
                            </div>
                        )}
                        <button
                            type="button"
                            onClick={() => onApplyDayPreset(activeDate, 'principali')}
                            className="min-h-[38px] px-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 hover:border-scout-green text-[11px] font-extrabold text-gray-800 dark:text-gray-200 cursor-pointer"
                        >
                            Oggi: Colaz + Pranzo + Cena
                        </button>
                        <button
                            type="button"
                            onClick={() => onApplyDayPreset(activeDate, 'tutti_5')}
                            className="min-h-[38px] px-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 hover:border-scout-green text-[11px] font-extrabold text-gray-800 dark:text-gray-200 cursor-pointer"
                        >
                            Oggi: Tutti e 5
                        </button>
                    </div>
                </div>

                {/* Attività speciale del giorno (Uscita Natura / Hike) integrata nella scheda giorno */}
                <div className="rounded-2xl bg-white/90 dark:bg-gray-900/70 border border-sky-200/90 dark:border-sky-800/60 p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-sky-950 dark:text-sky-100 inline-flex items-center gap-1.5">
                            <Compass size={14} className="text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
                            <span>Uscita o attività speciale in questo giorno?</span>
                        </span>
                        <button
                            type="button"
                            onClick={() => setShowCustomActivityForm((v) => !v)}
                            className="min-h-[32px] px-2.5 rounded-lg bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-[11px] font-extrabold text-sky-900 dark:text-sky-200 inline-flex items-center gap-1 cursor-pointer"
                        >
                            <Plus size={12} aria-hidden="true" />
                            <span>Altra attività</span>
                        </button>
                    </div>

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
                                        'min-h-[36px] px-3 rounded-xl text-xs font-bold border transition-colors inline-flex items-center gap-1.5 cursor-pointer',
                                        alreadyAdded
                                            ? 'bg-sky-600 text-white border-sky-600 cursor-default'
                                            : 'bg-gray-50 dark:bg-gray-800 text-gray-800 dark:text-gray-200 border-gray-200 dark:border-gray-700 hover:border-sky-500'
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

                    {showCustomActivityForm && (
                        <div className="pt-1 flex flex-wrap items-center gap-2">
                            <input
                                type="text"
                                value={customTitle}
                                onChange={(e) => setCustomTitle(e.target.value)}
                                placeholder="Es. Gita al lago, Grande Gioco, Giornata genitori..."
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

                    {dayActivities.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                            {dayActivities.map((act) => (
                                <span
                                    key={act.id}
                                    className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full bg-sky-50 dark:bg-sky-950/60 border border-sky-300 dark:border-sky-700 text-xs font-extrabold text-sky-950 dark:text-sky-200"
                                >
                                    <span>{act.titolo}</span>
                                    <span className="text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                                        → {FIELD_ACTIVITY_EFFECT_LABELS[act.mealEffect].split(' (')[0]}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => onRemoveActivity(act.id)}
                                        aria-label={`Rimuovi ${act.titolo}`}
                                        className="w-6 h-6 rounded-full hover:bg-red-100 dark:hover:bg-red-950/60 text-red-600 flex items-center justify-center cursor-pointer"
                                    >
                                        <X size={13} />
                                    </button>
                                </span>
                            ))}
                        </div>
                    )}
                </div>

                {/* Aiuto rapido per campi lunghi (VdB / Campo Estivo >= 4 giorni) */}
                {isCentralDayInLongCamp && onCopyToCentralDays && (
                    <div className="rounded-2xl bg-emerald-100/70 dark:bg-emerald-950/50 border border-emerald-300/80 dark:border-emerald-800 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-emerald-950 dark:text-emerald-100">
                            {copiedFeedback
                                ? `✓ Pasti copiati sui giorni centrali (G2–G${dates.length - 1})!`
                                : `Gli altri giorni centrali (G2–G${dates.length - 1}) hanno gli stessi orari?`}
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                            <button
                                type="button"
                                onClick={() => handleCopyCentral(false)}
                                className="min-h-[36px] px-3 rounded-xl bg-white dark:bg-gray-800 border border-emerald-300 dark:border-emerald-700 font-extrabold text-emerald-900 dark:text-emerald-200 inline-flex items-center gap-1.5 cursor-pointer"
                            >
                                <Copy size={13} aria-hidden="true" />
                                <span>Copia su G2–G{dates.length - 1}</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => handleCopyCentral(true)}
                                className="min-h-[36px] px-3 rounded-xl bg-scout-green text-white font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                                <span>Copia e vai all&apos;ultimo giorno</span>
                                <ArrowRight size={13} aria-hidden="true" />
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {/* 3. Timeline dei 5 Momenti della Giornata (scelta diretta a 1 tocco per ogni pasto!) */}
            <div className="space-y-3" aria-label={`Pasti di ${formatCompactDateIt(activeDate)}`}>
                {daySlots.map((slot) => {
                    const isManaged = slot.source === 'cucina_noi' || slot.source === 'sacco_nostro';
                    const imgCfg = MEAL_DISH_IMAGE[slot.meal] || MEAL_DISH_IMAGE.extra;
                    const dishSrc =
                        slot.source === 'sacco_nostro' && imgCfg.saccoImg ? imgCfg.saccoImg : imgCfg.img;
                    const pill = STATUS_PILL[slot.source];
                    const specialita = lockedSpecialitaBySlotId[slot.id];
                    const isExpanded =
                        expandedOptionsSlotId === slot.id ||
                        Boolean(specialita) ||
                        Boolean(slot.partialExternalCount && slot.partialExternalCount > 0);

                    return (
                        <article
                            key={slot.id}
                            className={cn(
                                'rounded-2xl border p-3.5 sm:p-4 transition-all space-y-3',
                                slot.source === 'cucina_noi'
                                    ? 'bg-white dark:bg-gray-800 border-emerald-300 dark:border-emerald-700/80 shadow-2xs'
                                    : slot.source === 'sacco_nostro'
                                    ? 'bg-white dark:bg-gray-800 border-sky-300 dark:border-sky-700/80 shadow-2xs'
                                    : 'bg-gray-50/80 dark:bg-gray-900/50 border-gray-200 dark:border-gray-700/80'
                            )}
                        >
                            {/* Intestazione pasto */}
                            <div className="flex items-center justify-between gap-2.5">
                                <div className="flex items-center gap-3 min-w-0">
                                    <div
                                        className={cn(
                                            'relative w-12 h-12 rounded-full p-0.5 border-2 shrink-0 transition-all',
                                            specialita
                                                ? 'border-amber-500 bg-white'
                                                : slot.source === 'cucina_noi'
                                                ? 'border-scout-green bg-white'
                                                : slot.source === 'sacco_nostro'
                                                ? 'border-sky-500 bg-white'
                                                : 'border-dashed border-gray-300 dark:border-gray-600 opacity-50 grayscale'
                                        )}
                                    >
                                        <img
                                            src={dishSrc}
                                            alt={imgCfg.alt}
                                            className="w-full h-full object-cover rounded-full"
                                        />
                                        {isManaged && (
                                            <span
                                                className={cn(
                                                    'absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full flex items-center justify-center text-white border border-white',
                                                    specialita
                                                        ? 'bg-amber-500'
                                                        : slot.source === 'sacco_nostro'
                                                        ? 'bg-sky-600'
                                                        : 'bg-scout-green'
                                                )}
                                            >
                                                {specialita ? (
                                                    <Award size={11} aria-hidden="true" />
                                                ) : (
                                                    <Check size={11} strokeWidth={3} aria-hidden="true" />
                                                )}
                                            </span>
                                        )}
                                    </div>

                                    <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <h4 className="text-base font-black text-gray-900 dark:text-white leading-tight">
                                                {mealLabels[slot.meal]}
                                            </h4>
                                            <span
                                                className={cn(
                                                    'px-2 py-0.5 rounded-full text-[11px] font-extrabold border',
                                                    pill.cls
                                                )}
                                            >
                                                {pill.label}
                                            </span>
                                        </div>
                                        <p className="text-[11px] text-gray-500 dark:text-gray-400">
                                            {imgCfg.timeHint}
                                            {isManaged ? ' · Incluso nella lista della spesa' : ' · Escluso dalla spesa'}
                                        </p>
                                    </div>
                                </div>

                                <button
                                    type="button"
                                    onClick={() =>
                                        setExpandedOptionsSlotId(
                                            expandedOptionsSlotId === slot.id ? null : slot.id
                                        )
                                    }
                                    className={cn(
                                        'min-h-[38px] px-2.5 rounded-xl border text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer shrink-0',
                                        specialita
                                            ? 'bg-amber-100 text-amber-950 border-amber-300 dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-700'
                                            : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border-gray-200 dark:border-gray-700 hover:border-amber-400'
                                    )}
                                >
                                    <Award size={13} className="text-amber-600 dark:text-amber-400" aria-hidden="true" />
                                    <span className="hidden sm:inline">Specialità / Extra</span>
                                    {expandedOptionsSlotId === slot.id ? (
                                        <ChevronUp size={13} />
                                    ) : (
                                        <ChevronDown size={13} />
                                    )}
                                </button>
                            </div>

                            {/* Scelte dirette a 1 tocco (Gestalt: 2 scelte Cambusa sopra + 3 scelte Fuori Spesa sotto, o 5 colonne su desktop!) */}
                            <div className="space-y-1.5">
                                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                                    {/* Scelta 1: Cuciniamo noi */}
                                    <button
                                        type="button"
                                        onClick={() => onChangeSource(slot.id, 'cucina_noi')}
                                        aria-pressed={slot.source === 'cucina_noi'}
                                        className={cn(
                                            'min-h-[44px] px-3 py-2 rounded-xl border text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer sm:col-span-1',
                                            slot.source === 'cucina_noi'
                                                ? 'bg-scout-green text-white border-scout-green shadow-xs'
                                                : 'bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-100 border-gray-200 dark:border-gray-700 hover:border-scout-green'
                                        )}
                                    >
                                        <Flame size={14} className="shrink-0" aria-hidden="true" />
                                        <span>Cuciniamo</span>
                                    </button>

                                    {/* Scelta 2: Al sacco preparato da noi */}
                                    <button
                                        type="button"
                                        onClick={() => onChangeSource(slot.id, 'sacco_nostro')}
                                        aria-pressed={slot.source === 'sacco_nostro'}
                                        className={cn(
                                            'min-h-[44px] px-3 py-2 rounded-xl border text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer sm:col-span-1',
                                            slot.source === 'sacco_nostro'
                                                ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                                                : 'bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-100 border-gray-200 dark:border-gray-700 hover:border-sky-500'
                                        )}
                                    >
                                        <Backpack size={14} className="shrink-0" aria-hidden="true" />
                                        <span>Al sacco</span>
                                    </button>

                                    {/* Scelte 3-5: Fuori dalla lista spesa (3 colonne affiancate su mobile, allineate su desktop) */}
                                    <div className="col-span-2 sm:col-span-3 grid grid-cols-3 gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() => onChangeSource(slot.id, 'portato_casa')}
                                            aria-pressed={slot.source === 'portato_casa'}
                                            className={cn(
                                                'min-h-[42px] px-2 py-1.5 rounded-xl border text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 transition-all cursor-pointer',
                                                slot.source === 'portato_casa'
                                                    ? 'bg-amber-500 text-gray-950 border-amber-600 font-extrabold shadow-2xs'
                                                    : 'bg-white/80 dark:bg-gray-900/70 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:border-amber-400'
                                            )}
                                        >
                                            <Home size={13} className="shrink-0" aria-hidden="true" />
                                            <span>Da casa</span>
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => onChangeSource(slot.id, 'struttura')}
                                            aria-pressed={slot.source === 'struttura'}
                                            className={cn(
                                                'min-h-[42px] px-2 py-1.5 rounded-xl border text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 transition-all cursor-pointer',
                                                slot.source === 'struttura'
                                                    ? 'bg-purple-600 text-white border-purple-700 font-extrabold shadow-2xs'
                                                    : 'bg-white/80 dark:bg-gray-900/70 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:border-purple-400'
                                            )}
                                        >
                                            <Building2 size={13} className="shrink-0" aria-hidden="true" />
                                            <span>Dal posto</span>
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => onChangeSource(slot.id, 'nessun_pasto')}
                                            aria-pressed={slot.source === 'nessun_pasto'}
                                            className={cn(
                                                'min-h-[42px] px-2 py-1.5 rounded-xl border text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 transition-all cursor-pointer',
                                                slot.source === 'nessun_pasto'
                                                    ? 'bg-gray-700 text-white border-gray-800 dark:bg-gray-600 dark:border-gray-500 font-extrabold'
                                                    : 'bg-white/80 dark:bg-gray-900/70 text-gray-600 dark:text-gray-400 border-gray-200 dark:border-gray-700 hover:border-gray-400'
                                            )}
                                        >
                                            <X size={13} className="shrink-0" aria-hidden="true" />
                                            <span>Non serve</span>
                                        </button>
                                    </div>
                                </div>
                            </div>

                            {/* Opzioni avanzate contestuali (Specialità Cuoco o quota parziale esterni) */}
                            {isExpanded && (
                                <div className="pt-2.5 border-t border-gray-100 dark:border-gray-700 flex flex-wrap items-center justify-between gap-2.5">
                                    {specialita ? (
                                        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 px-3 py-1.5 text-xs">
                                            <Award size={15} className="text-amber-600 shrink-0" aria-hidden="true" />
                                            <span className="font-extrabold text-amber-950 dark:text-amber-100">
                                                Specialità: {specialita.recipeName}
                                                {specialita.propostoDa ? ` (${specialita.propostoDa})` : ''}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => onClearSpecialitaForSlot(slot.id)}
                                                className="min-h-[28px] px-2 rounded-lg text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/30 font-bold inline-flex items-center gap-1 cursor-pointer"
                                            >
                                                <Trash2 size={12} /> Rimuovi
                                            </button>
                                        </div>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={() => onOpenSpecialitaForSlot(slot)}
                                            className="min-h-[38px] px-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:bg-amber-100 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                                        >
                                            <Award size={14} aria-hidden="true" />
                                            <span>
                                                Fissa ricetta Specialità Cuoco a {mealLabels[slot.meal].toLowerCase()}
                                            </span>
                                        </button>
                                    )}

                                    {isManaged && (
                                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700 dark:text-gray-300">
                                            <span>Esterni esclusi dalla spesa:</span>
                                            <input
                                                type="number"
                                                min={0}
                                                max={personeRiferimento}
                                                value={slot.partialExternalCount ?? 0}
                                                onChange={(e) => {
                                                    const ext = Math.max(0, Number(e.target.value) || 0);
                                                    onChangePartialExternal(slot.id, ext || null);
                                                }}
                                                className="w-16 min-h-[36px] text-center rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs font-bold"
                                            />
                                        </label>
                                    )}
                                </div>
                            )}
                        </article>
                    );
                })}
            </div>
        </div>
    );
}
