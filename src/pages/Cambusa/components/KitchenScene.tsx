import { Check, Flame, Droplets, Snowflake, CookingPot, UtensilsCrossed, PlugZap } from 'lucide-react';
import { KitchenEquipmentId, KitchenProfile } from '@/lib/cambusa/types';
import { KITCHEN_APPLIANCE_GROUPS } from '@/lib/cambusa/activities';
import { cn } from '@/lib/utils';

interface KitchenSceneProps {
    profile: KitchenProfile;
    fuochiCount: number;
    hasFrigo: boolean;
    hasAcquaPotabile: boolean;
    divietoFuochi: boolean;
    attrezziConfermati?: KitchenEquipmentId[];
    onToggleFrigo?: () => void;
    onToggleAcqua?: () => void;
    onToggleDivietoFuochi?: () => void;
    onAdjustFuochi?: (next: number) => void;
    onToggleEquipment?: (eq: KitchenEquipmentId) => void;
    readOnly?: boolean;
}

interface HotspotItem {
    id: string;
    label: string;
    active: boolean;
    leftPct: string;
    topPct: string;
    onClick?: () => void;
}

/**
 * Stanza cucina interattiva illustrata Orme (Leggi della Gestalt: Figura-Sfondo,
 * Regione Comune e Vicinanza): scena interattiva in alto + gruppi chiari di elettrodomestici sotto.
 */
export function KitchenScene({
    profile,
    fuochiCount,
    hasFrigo,
    hasAcquaPotabile,
    divietoFuochi,
    attrezziConfermati = [],
    onToggleFrigo,
    onToggleAcqua,
    onToggleDivietoFuochi,
    onAdjustFuochi,
    onToggleEquipment,
    readOnly = false,
}: KitchenSceneProps) {
    const isRouteBurner = profile === 'fornellino';
    const isCampo = profile === 'cucina_campo' || profile === 'angoli_squadriglia';
    const isNoKitchen = profile === 'senza_cottura';
    const canCook = !isNoKitchen && !divietoFuochi && fuochiCount > 0;
    const hasForno = attrezziConfermati.includes('forno');

    const sceneImg = isRouteBurner
        ? '/images/cambusa/kitchen-route.jpg'
        : isCampo
        ? '/images/cambusa/kitchen-campo.jpg'
        : isNoKitchen
        ? '/images/cambusa/table-esigenze.jpg'
        : '/images/cambusa/kitchen-casa.jpg';

    const hotspots: HotspotItem[] = isRouteBurner
        ? [
              {
                  id: 'stove',
                  label: canCook ? `Fornellino (${fuochiCount})` : 'Fuochi spenti',
                  active: canCook,
                  leftPct: '50%',
                  topPct: '54%',
                  onClick: onToggleDivietoFuochi,
              },
              {
                  id: 'water',
                  label: hasAcquaPotabile ? 'Acqua OK' : 'No acqua',
                  active: hasAcquaPotabile,
                  leftPct: '78%',
                  topPct: '52%',
                  onClick: onToggleAcqua,
              },
          ]
        : isCampo
        ? [
              {
                  id: 'fridge',
                  label: hasFrigo ? 'Ghiacciaia' : 'No frigo',
                  active: hasFrigo,
                  leftPct: '26%',
                  topPct: '72%',
                  onClick: onToggleFrigo,
              },
              {
                  id: 'stove',
                  label: canCook ? `${fuochiCount} fuochi` : 'No fuochi',
                  active: canCook,
                  leftPct: '48%',
                  topPct: '49%',
                  onClick: onToggleDivietoFuochi,
              },
              {
                  id: 'water',
                  label: hasAcquaPotabile ? 'Acqua OK' : 'No acqua',
                  active: hasAcquaPotabile,
                  leftPct: '69%',
                  topPct: '43%',
                  onClick: onToggleAcqua,
              },
          ]
        : isNoKitchen
        ? [
              {
                  id: 'fridge',
                  label: hasFrigo ? 'Frigo' : 'No frigo',
                  active: hasFrigo,
                  leftPct: '32%',
                  topPct: '55%',
                  onClick: onToggleFrigo,
              },
              {
                  id: 'water',
                  label: hasAcquaPotabile ? 'Acqua OK' : 'No acqua',
                  active: hasAcquaPotabile,
                  leftPct: '68%',
                  topPct: '55%',
                  onClick: onToggleAcqua,
              },
          ]
        : [
              {
                  id: 'fridge',
                  label: hasFrigo ? 'Frigo OK' : 'No frigo',
                  active: hasFrigo,
                  leftPct: '22%',
                  topPct: '46%',
                  onClick: onToggleFrigo,
              },
              {
                  id: 'stove',
                  label: canCook ? `${fuochiCount} fuochi` : 'Spento',
                  active: canCook,
                  leftPct: '50%',
                  topPct: '42%',
                  onClick: onToggleDivietoFuochi,
              },
              {
                  id: 'oven',
                  label: hasForno ? 'Forno OK' : 'No forno',
                  active: hasForno,
                  leftPct: '50%',
                  topPct: '74%',
                  onClick: onToggleEquipment ? () => onToggleEquipment('forno') : undefined,
              },
              {
                  id: 'water',
                  label: hasAcquaPotabile ? 'Acqua OK' : 'No acqua',
                  active: hasAcquaPotabile,
                  leftPct: '77%',
                  topPct: '48%',
                  onClick: onToggleAcqua,
              },
          ];

    const selectedApplianceCount = KITCHEN_APPLIANCE_GROUPS.flatMap((g) => g.items).filter((item) =>
        attrezziConfermati.includes(item.id)
    ).length;

    return (
        <div className="space-y-4">
            {/* Regione Comune 1: Scena interattiva ed essenziali (Frigo, Fuochi, Acqua) */}
            <div className="rounded-3xl border border-gray-200 dark:border-gray-700 bg-[#FAF8F4] dark:bg-gray-900/50 p-3 sm:p-4 space-y-3">
                <div className="relative w-full aspect-video rounded-2xl overflow-hidden bg-[#FAF8F4] border border-amber-200/70 dark:border-gray-700 shadow-inner">
                    <img
                        src={sceneImg}
                        alt="Scena cucina attrezzata"
                        className="w-full h-full object-cover select-none"
                    />

                    {!canCook && !isNoKitchen && (
                        <div className="absolute inset-0 bg-gray-900/15 pointer-events-none" />
                    )}

                    {!readOnly &&
                        hotspots.map((spot) => (
                            <button
                                key={spot.id}
                                type="button"
                                onClick={spot.onClick}
                                aria-pressed={spot.active}
                                style={{ left: spot.leftPct, top: spot.topPct }}
                                className={cn(
                                    'absolute -translate-x-1/2 -translate-y-1/2 min-h-[44px] px-2.5 py-1.5 rounded-full shadow-lg border-2 flex items-center gap-1.5 text-[11px] font-black transition-transform active:scale-95 cursor-pointer backdrop-blur-xs',
                                    spot.active
                                        ? 'bg-scout-green/95 text-white border-white hover:scale-105'
                                        : 'bg-white/95 text-gray-800 border-amber-500 border-dashed hover:scale-105'
                                )}
                            >
                                {spot.active && (
                                    <span className="w-5 h-5 rounded-full bg-white text-scout-green flex items-center justify-center shrink-0">
                                        <Check size={12} strokeWidth={3} />
                                    </span>
                                )}
                                <span className="whitespace-nowrap">{spot.label}</span>
                            </button>
                        ))}
                </div>

                {!readOnly && (
                    <div className="flex flex-wrap justify-center gap-2">
                        <button
                            type="button"
                            onClick={onToggleFrigo}
                            aria-pressed={hasFrigo}
                            className={cn(
                                'min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold border inline-flex items-center gap-2 transition-colors cursor-pointer',
                                hasFrigo
                                    ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                                    : 'bg-white dark:bg-gray-800 border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-100'
                            )}
                        >
                            <Snowflake size={15} aria-hidden="true" />
                            <span>{hasFrigo ? 'Frigo disponibile' : 'Senza frigo'}</span>
                        </button>

                        <button
                            type="button"
                            onClick={onToggleAcqua}
                            aria-pressed={hasAcquaPotabile}
                            className={cn(
                                'min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold border inline-flex items-center gap-2 transition-colors cursor-pointer',
                                hasAcquaPotabile
                                    ? 'bg-scout-green text-white border-scout-green shadow-xs'
                                    : 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-700 text-red-900 dark:text-red-200'
                            )}
                        >
                            <Droplets size={15} aria-hidden="true" />
                            <span>{hasAcquaPotabile ? 'Acqua potabile' : 'Senza acqua potabile'}</span>
                        </button>

                        {!isNoKitchen && onToggleDivietoFuochi && (
                            <button
                                type="button"
                                onClick={onToggleDivietoFuochi}
                                aria-pressed={divietoFuochi}
                                className={cn(
                                    'min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold border inline-flex items-center gap-2 transition-colors cursor-pointer',
                                    divietoFuochi
                                        ? 'bg-red-600 text-white border-red-600 shadow-xs'
                                        : 'bg-white dark:bg-gray-800 border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-100'
                                )}
                            >
                                {divietoFuochi ? (
                                    <UtensilsCrossed size={15} aria-hidden="true" />
                                ) : (
                                    <Flame size={15} aria-hidden="true" />
                                )}
                                <span>{divietoFuochi ? 'Divieto fuochi attivo' : 'Fuochi liberi'}</span>
                            </button>
                        )}

                        {!isNoKitchen && onAdjustFuochi && (
                            <div className="inline-flex items-center gap-1 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-xl px-2 min-h-[44px]">
                                <CookingPot size={15} className="text-scout-green mx-1" aria-hidden="true" />
                                <button
                                    type="button"
                                    onClick={() => onAdjustFuochi(Math.max(1, fuochiCount - 1))}
                                    className="min-w-[36px] min-h-[36px] rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 font-black text-sm cursor-pointer"
                                    aria-label="Riduci numero fuochi"
                                >
                                    −
                                </button>
                                <span className="px-2 text-xs font-bold text-gray-900 dark:text-white">
                                    {fuochiCount} {fuochiCount === 1 ? 'fuoco' : 'fuochi'}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => onAdjustFuochi(Math.min(6, fuochiCount + 1))}
                                    className="min-w-[36px] min-h-[36px] rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 font-black text-sm cursor-pointer"
                                    aria-label="Aumenta numero fuochi"
                                >
                                    +
                                </button>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Regione Comune 2: Elettrodomestici e dotazioni raggruppati per uso (Gestalt) */}
            {!readOnly && onToggleEquipment && (
                <div className="rounded-3xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/80 p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <h3 className="text-sm font-black text-gray-900 dark:text-white flex items-center gap-1.5">
                                <PlugZap size={16} className="text-scout-green" aria-hidden="true" />
                                <span>Elettrodomestici e attrezzature disponibili</span>
                            </h3>
                            <p className="text-[11px] text-gray-600 dark:text-gray-300">
                                Tocca ciò che hai davvero in casa o al campo: Orme proporrà solo ricette compatibili.
                            </p>
                        </div>
                        <span className="px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-scout-green-dark dark:text-emerald-300 text-[11px] font-extrabold">
                            {selectedApplianceCount} confermati
                        </span>
                    </div>

                    <div className="space-y-3.5">
                        {KITCHEN_APPLIANCE_GROUPS.map((group) => (
                            <div key={group.id} className="space-y-2">
                                <div className="flex flex-wrap items-baseline justify-between gap-1">
                                    <p className="text-xs font-extrabold text-gray-800 dark:text-gray-200">
                                        {group.title}
                                    </p>
                                    <span className="text-[10px] text-gray-500 dark:text-gray-400">
                                        {group.subtitle}
                                    </span>
                                </div>
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                    {group.items.map((item) => {
                                        const active = attrezziConfermati.includes(item.id);
                                        return (
                                            <button
                                                key={item.id}
                                                type="button"
                                                onClick={() => onToggleEquipment(item.id)}
                                                aria-pressed={active}
                                                className={cn(
                                                    'relative rounded-2xl border p-2.5 text-left transition-all cursor-pointer min-h-[60px] flex flex-col justify-between gap-0.5',
                                                    active
                                                        ? 'bg-emerald-50/80 dark:bg-emerald-950/40 border-scout-green shadow-2xs'
                                                        : 'bg-gray-50/70 dark:bg-gray-900/40 border-gray-200 dark:border-gray-700 hover:border-scout-green/60'
                                                )}
                                            >
                                                <div className="flex items-center justify-between gap-1">
                                                    <span className="text-xs font-extrabold text-gray-900 dark:text-white leading-tight">
                                                        {item.label}
                                                    </span>
                                                    <span
                                                        className={cn(
                                                            'w-5 h-5 rounded-full flex items-center justify-center shrink-0 border',
                                                            active
                                                                ? 'bg-scout-green border-scout-green text-white'
                                                                : 'border-gray-300 dark:border-gray-600 text-transparent'
                                                        )}
                                                    >
                                                        <Check size={11} strokeWidth={3} aria-hidden="true" />
                                                    </span>
                                                </div>
                                                <span className="text-[10px] text-gray-500 dark:text-gray-400 leading-tight">
                                                    {item.hint}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
