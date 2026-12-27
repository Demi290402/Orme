import { Check, Flame, Droplets, Snowflake, CookingPot, UtensilsCrossed } from 'lucide-react';
import { KitchenProfile } from '@/lib/cambusa/types';
import { cn } from '@/lib/utils';

interface KitchenSceneProps {
    profile: KitchenProfile;
    fuochiCount: number;
    hasFrigo: boolean;
    hasAcquaPotabile: boolean;
    divietoFuochi: boolean;
    onToggleFrigo?: () => void;
    onToggleAcqua?: () => void;
    onToggleDivietoFuochi?: () => void;
    onAdjustFuochi?: (next: number) => void;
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
 * Stanza cucina interattiva illustrata Orme:
 * tocca direttamente gli elementi nella scena (Frigo/Ghiacciaia, Fuochi/Fornello, Acqua)
 * oppure usa i pulsanti grandi da almeno 44x44 px subito sotto.
 */
export function KitchenScene({
    profile,
    fuochiCount,
    hasFrigo,
    hasAcquaPotabile,
    divietoFuochi,
    onToggleFrigo,
    onToggleAcqua,
    onToggleDivietoFuochi,
    onAdjustFuochi,
    readOnly = false,
}: KitchenSceneProps) {
    const isRouteBurner = profile === 'fornellino';
    const isCampo = profile === 'cucina_campo' || profile === 'angoli_squadriglia';
    const isNoKitchen = profile === 'senza_cottura';
    const canCook = !isNoKitchen && !divietoFuochi && fuochiCount > 0;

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
                  topPct: '52%',
                  onClick: onToggleFrigo,
              },
              {
                  id: 'stove',
                  label: canCook ? `${fuochiCount} fuochi` : 'Spento',
                  active: canCook,
                  leftPct: '50%',
                  topPct: '55%',
                  onClick: onToggleDivietoFuochi,
              },
              {
                  id: 'water',
                  label: hasAcquaPotabile ? 'Acqua OK' : 'No acqua',
                  active: hasAcquaPotabile,
                  leftPct: '72%',
                  topPct: '52%',
                  onClick: onToggleAcqua,
              },
          ];

    return (
        <div className="rounded-3xl border border-gray-200 dark:border-gray-700 bg-[#FAF8F4] dark:bg-gray-900/50 p-3 sm:p-4 space-y-3">
            {/* Scena stanza illustrata con hotspot interattivi */}
            <div className="relative w-full aspect-video rounded-2xl overflow-hidden bg-[#FAF8F4] border border-amber-200/70 dark:border-gray-700 shadow-inner">
                <img
                    src={sceneImg}
                    alt="Scena cucina attrezzata"
                    className="w-full h-full object-cover select-none"
                />

                {/* Overlay scuro leggero quando fuoco disattivato */}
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

            <p className="text-[11px] font-semibold text-gray-600 dark:text-gray-300 text-center">
                Tocca direttamente gli elementi nella scena oppure usa i pulsanti qui sotto per confermare ciò che hai al campo.
            </p>

            {/* Controlli sincronizzati >=44px */}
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
    );
}
