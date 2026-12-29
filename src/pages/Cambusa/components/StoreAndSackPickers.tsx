import { Plus, ShoppingBag, Store, Trash2 } from 'lucide-react';
import { formatCompactDateIt } from '@/lib/cambusa/dates';
import { ShoppingWindow, StoreDef } from '@/lib/cambusa/types';
import {
    Scout3DChoiceButton,
    Scout3DCtaButton,
    ScoutCrestType,
    ScoutDrapeType,
    ScoutThemeColor,
} from '@/components/ui/ScoutTactile';

export type CookingStyleFocus = 'pratico' | 'risparmio' | 'una_pentola' | 'tradizione';

interface CookingStylePickerProps {
    selectedFocus: CookingStyleFocus;
    onSelectFocus: (focus: CookingStyleFocus) => void;
}

const STYLE_CARDS: Array<{
    id: CookingStyleFocus;
    label: string;
    subtitle: string;
    color: ScoutThemeColor;
    crest: ScoutCrestType;
    drape: ScoutDrapeType;
}> = [
    {
        id: 'pratico',
        label: 'Pratico e veloce',
        subtitle: 'Poca fatica tra le attività',
        color: 'sky',
        crest: 'compass',
        drape: 'rope',
    },
    {
        id: 'risparmio',
        label: 'Budget leggero',
        subtitle: 'Ricette semplici ed economiche',
        color: 'emerald',
        crest: 'backpack_rope',
        drape: 'pine',
    },
    {
        id: 'una_pentola',
        label: 'Poche pentole',
        subtitle: 'Campo e lavaggio veloce',
        color: 'amber',
        crest: 'campfire',
        drape: 'footprints',
    },
    {
        id: 'tradizione',
        label: 'Tradizione scout',
        subtitle: 'Varietà e piatti da campo',
        color: 'purple',
        crest: 'trophy_flame',
        drape: 'stars',
    },
];

/**
 * Griglia 3D tattile di card atmosfera/stile cucina a tema Orme / Scout.
 */
export function CookingStylePicker({ selectedFocus, onSelectFocus }: CookingStylePickerProps) {
    return (
        <div className="space-y-2">
            <span className="text-xs font-extrabold text-gray-800 dark:text-gray-200 block">
                Stile della cambusa
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-2.5 gap-y-4 pt-2.5">
                {STYLE_CARDS.map((card) => (
                    <Scout3DChoiceButton
                        key={card.id}
                        active={selectedFocus === card.id}
                        color={card.color}
                        crest={card.crest}
                        drape={card.drape}
                        size="lg"
                        showCheckBadge={true}
                        title={card.label}
                        subtitle={card.subtitle}
                        onClick={() => onSelectFocus(card.id)}
                    />
                ))}
            </div>
        </div>
    );
}

const STORE_PRESETS: Array<{
    id: string;
    nome: string;
    subtitle: string;
    color: ScoutThemeColor;
    crest: ScoutCrestType;
    drape: ScoutDrapeType;
    tipologia: StoreDef['tipologia'];
}> = [
    {
        id: 'store_supermercato',
        nome: 'Supermercato',
        subtitle: 'Spesa completa reparti',
        color: 'sky',
        crest: 'backpack_rope',
        drape: 'rope',
        tipologia: 'supermercato',
    },
    {
        id: 'store_discount',
        nome: 'Alimentari locale',
        subtitle: ' Paese o spaccio vicino',
        color: 'amber',
        crest: 'wheat_gift',
        drape: 'checkered',
        tipologia: 'altro',
    },
    {
        id: 'store_mercato',
        nome: 'Mercato / Bottega',
        subtitle: 'Freschi, pane e frutta',
        color: 'emerald',
        crest: 'footprints',
        drape: 'pine',
        tipologia: 'mercato',
    },
    {
        id: 'store_decido_dopo',
        nome: 'Decido dopo',
        subtitle: 'Lista unica generica',
        color: 'slate',
        crest: 'compass',
        drape: 'contours',
        tipologia: 'decido_dopo',
    },
];

interface StoreTilePickerProps {
    selectedStores: StoreDef[];
    onToggleStore: (preset: { id: string; nome: string; tipologia: StoreDef['tipologia'] }) => void;
}

/**
 * Griglia 3D tattile di tile negozi con stemmi Scout e spunta attiva.
 */
export function StoreTilePicker({ selectedStores, onToggleStore }: StoreTilePickerProps) {
    const activeIds = new Set(selectedStores.map((s) => s.id));

    return (
        <div className="space-y-2.5">
            <h3 className="text-sm font-black text-gray-900 dark:text-white flex items-center gap-1.5">
                <Store size={16} className="text-scout-green" aria-hidden="true" />
                <span>Dove pensi di comprare?</span>
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-2.5 gap-y-4 pt-2.5">
                {STORE_PRESETS.map((preset) => (
                    <Scout3DChoiceButton
                        key={preset.id}
                        active={activeIds.has(preset.id)}
                        color={preset.color}
                        crest={preset.crest}
                        drape={preset.drape}
                        size="lg"
                        showCheckBadge={true}
                        title={preset.nome}
                        subtitle={preset.subtitle}
                        onClick={() => onToggleStore(preset)}
                    />
                ))}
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
 * Schede 3D "sacchetto spesa" per le finestre di acquisto e rifornimenti.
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
                <h3 className="text-sm font-black text-gray-900 dark:text-white flex items-center gap-1.5">
                    <ShoppingBag size={16} className="text-scout-green" aria-hidden="true" />
                    <span>Momenti di spesa</span>
                </h3>
                <Scout3DCtaButton
                    color="emerald"
                    variant="surface"
                    size="sm"
                    icon={<Plus size={14} aria-hidden="true" />}
                    onClick={onAddWindow}
                >
                    Aggiungi rifornimento
                </Scout3DCtaButton>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {finestre.map((w, idx) => (
                    <div
                        key={w.id}
                        className="orme-3d-panel rounded-2xl border-2 border-amber-200/90 dark:border-gray-700 p-3.5 bg-[#FAF8F4] dark:bg-gray-900/60 space-y-2.5"
                    >
                        <div className="flex items-center gap-2.5">
                            <div className="w-10 h-10 rounded-2xl bg-white dark:bg-gray-800 border-2 border-amber-300 dark:border-amber-700 flex items-center justify-center shrink-0 shadow-2xs">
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
