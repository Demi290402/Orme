import { Flame, Droplets, Snowflake, CookingPot, UtensilsCrossed } from 'lucide-react';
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

/**
 * Scena cucina interattiva adattiva per branco, reparto, route o bivacco senza cucina,
 * affiancata da controlli espliciti da almeno 44x44 px sempre azionabili via tastiera.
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
    const isSquadriglia = profile === 'angoli_squadriglia';
    const isNoKitchen = profile === 'senza_cottura';
    const canCook = !isNoKitchen && !divietoFuochi && fuochiCount > 0;

    return (
        <div className="rounded-2xl border border-gray-200 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-900/40 p-4 space-y-3">
            <div className="relative rounded-xl bg-white dark:bg-gray-800 border border-gray-100 dark:border-gray-700/80 p-3 overflow-hidden">
                <svg
                    viewBox="0 0 360 150"
                    className="w-full h-36 sm:h-40 select-none"
                    aria-hidden="true"
                >
                    {/* Sfondo coerente con profilo */}
                    {isSquadriglia || isRouteBurner ? (
                        <path d="M12 130 L348 130" stroke="#94A3B8" strokeWidth="2" strokeDasharray="5 5" />
                    ) : (
                        <rect x="14" y="102" width="332" height="36" rx="8" fill="#E2E8F0" className="dark:opacity-20" />
                    )}

                    {/* Tendalino campo / Angolo squadriglia */}
                    {isSquadriglia && (
                        <path d="M22 36 L145 14 L250 38" fill="none" stroke="#1B5E20" strokeWidth="3.5" strokeLinecap="round" />
                    )}

                    {/* Frigo / Ghiacciaia */}
                    <g
                        onClick={readOnly ? undefined : onToggleFrigo}
                        className={cn(!readOnly && onToggleFrigo ? 'cursor-pointer' : '')}
                    >
                        <rect
                            x="24"
                            y="46"
                            width="56"
                            height="76"
                            rx="10"
                            fill={hasFrigo ? '#E0F2FE' : '#F1F5F9'}
                            stroke={hasFrigo ? '#0369A1' : '#94A3B8'}
                            strokeWidth="2.5"
                            strokeDasharray={hasFrigo ? undefined : '5 4'}
                        />
                        <line x1="24" y1="80" x2="80" y2="80" stroke={hasFrigo ? '#0369A1' : '#94A3B8'} strokeWidth="2" />
                        <text x="52" y="68" textAnchor="middle" fontSize="11" fontWeight="800" fill={hasFrigo ? '#0369A1' : '#64748B'}>
                            {hasFrigo ? 'FRIGO OK' : 'NO FRIGO'}
                        </text>
                        <text x="52" y="104" textAnchor="middle" fontSize="10" fontWeight="700" fill={hasFrigo ? '#075985' : '#64748B'}>
                            {hasFrigo ? '4 °C' : 'Solo secchi'}
                        </text>
                    </g>

                    {/* Zona fuochi / fornellino / tavolo pronto */}
                    {isNoKitchen ? (
                        <g>
                            <rect x="118" y="68" width="124" height="44" rx="10" fill="#FEF3C7" stroke="#D97706" strokeWidth="2.4" />
                            <text x="180" y="94" textAnchor="middle" fontSize="12" fontWeight="800" fill="#92400E">
                                SOLO PRONTI / PANINI
                            </text>
                        </g>
                    ) : (
                        <g
                            onClick={
                                readOnly || !onAdjustFuochi
                                    ? undefined
                                    : () => onAdjustFuochi(fuochiCount >= 4 ? 1 : fuochiCount + 1)
                            }
                            className={cn(!readOnly && onAdjustFuochi ? 'cursor-pointer' : '')}
                        >
                            {/* Fornello o fornelli da route */}
                            <rect
                                x="122"
                                y="88"
                                width="116"
                                height="30"
                                rx="8"
                                fill={isRouteBurner ? '#334155' : '#1E293B'}
                                stroke={canCook ? '#0F172A' : '#EF4444'}
                                strokeWidth="2"
                            />
                            {/* Pentola */}
                            <rect x="148" y="48" width="64" height="36" rx="8" fill="#64748B" stroke="#334155" strokeWidth="2.2" />
                            <rect x="142" y="55" width="8" height="10" rx="2" fill="#475569" />
                            <rect x="210" y="55" width="8" height="10" rx="2" fill="#475569" />
                            {/* Fiamme */}
                            {canCook ? (
                                <g>
                                    {Array.from({ length: Math.min(4, fuochiCount) }).map((_, i) => {
                                        const fx = 142 + i * 24;
                                        return (
                                            <path
                                                key={i}
                                                d={`M${fx} 88 Q${fx - 5} 78 ${fx} 72 Q${fx + 5} 78 ${fx} 88 Z`}
                                                fill="#F97316"
                                            />
                                        );
                                    })}
                                    <path d="M168 42 Q164 31 169 22" stroke="#0369A1" strokeWidth="2.6" strokeLinecap="round" fill="none" className="cambusa-steam-1" />
                                    <path d="M190 40 Q195 29 190 20" stroke="#0369A1" strokeWidth="2.6" strokeLinecap="round" fill="none" className="cambusa-steam-2" />
                                </g>
                            ) : (
                                <text x="180" y="107" textAnchor="middle" fontSize="10" fontWeight="800" fill="#FCA5A5">
                                    DIVIETO / SPENTO
                                </text>
                            )}
                            <text x="180" y="70" textAnchor="middle" fontSize="11" fontWeight="800" fill="#F8FAFC">
                                {isRouteBurner ? 'FORNELLINO' : `${fuochiCount} FUOCHI`}
                            </text>
                        </g>
                    )}

                    {/* Punto acqua / borraccia */}
                    <g
                        onClick={readOnly ? undefined : onToggleAcqua}
                        className={cn(!readOnly && onToggleAcqua ? 'cursor-pointer' : '')}
                    >
                        <rect
                            x="276"
                            y="52"
                            width="60"
                            height="68"
                            rx="10"
                            fill={hasAcquaPotabile ? '#ECFDF5' : '#FEF2F2'}
                            stroke={hasAcquaPotabile ? '#15803D' : '#DC2626'}
                            strokeWidth="2.4"
                        />
                        <path
                            d="M306 66 C306 66 294 82 294 90 A12 12 0 0 0 318 90 C318 82 306 66 306 66 Z"
                            fill={hasAcquaPotabile ? '#0284C7' : '#DC2626'}
                            opacity={hasAcquaPotabile ? '0.85' : '0.45'}
                        />
                        <text
                            x="306"
                            y="112"
                            textAnchor="middle"
                            fontSize="9.5"
                            fontWeight="800"
                            fill={hasAcquaPotabile ? '#166534' : '#991B1B'}
                        >
                            {hasAcquaPotabile ? 'ACQUA OK' : 'NO ACQUA'}
                        </text>
                    </g>
                </svg>
            </div>

            {/* Alternativa accessibile con bottoni grandi (>=44x44px) sincronizzati */}
            {!readOnly && (
                <div className="flex flex-wrap gap-2">
                    <button
                        type="button"
                        onClick={onToggleFrigo}
                        aria-pressed={hasFrigo}
                        className={cn(
                            'min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold border inline-flex items-center gap-2 transition-colors cursor-pointer',
                            hasFrigo
                                ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-300 dark:border-sky-700 text-sky-900 dark:text-sky-200'
                                : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200'
                        )}
                    >
                        <Snowflake size={15} aria-hidden="true" />
                        <span>{hasFrigo ? 'Frigo disponibile' : 'Frigo assente o da confermare'}</span>
                    </button>

                    <button
                        type="button"
                        onClick={onToggleAcqua}
                        aria-pressed={hasAcquaPotabile}
                        className={cn(
                            'min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold border inline-flex items-center gap-2 transition-colors cursor-pointer',
                            hasAcquaPotabile
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
                                : 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-700 text-red-900 dark:text-red-200'
                        )}
                    >
                        <Droplets size={15} aria-hidden="true" />
                        <span>{hasAcquaPotabile ? 'Acqua potabile sicura' : 'Senza acqua potabile'}</span>
                    </button>

                    {!isNoKitchen && onToggleDivietoFuochi && (
                        <button
                            type="button"
                            onClick={onToggleDivietoFuochi}
                            aria-pressed={divietoFuochi}
                            className={cn(
                                'min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold border inline-flex items-center gap-2 transition-colors cursor-pointer',
                                divietoFuochi
                                    ? 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-700 text-red-900 dark:text-red-200'
                                    : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200'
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
                        <div className="inline-flex items-center gap-1 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl px-2 min-h-[44px]">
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
