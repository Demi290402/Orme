import React from 'react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
    SCOUT_PALETTES,
    type ScoutCrestType,
    type ScoutDrapeType,
    type ScoutThemeColor,
} from './scoutTactileTokens';

export type { ScoutCrestType, ScoutDrapeType, ScoutThemeColor };

/**
 * Stemmi SVG illustrati a tema Orme / Scout / Lupetti / Campo.
 * Pensati sia per sporgere sopra il bordo dei bottoni 3D (-top-3.5)
 * sia per risiedere nei medaglioni Hero delle pagine.
 */
export function ScoutCrestSvg({
    type,
    active = true,
    className = 'w-10 h-6',
}: {
    type: ScoutCrestType;
    active?: boolean;
    className?: string;
}) {
    switch (type) {
        case 'campfire':
            return (
                <svg viewBox="0 0 44 26" className={cn('overflow-visible drop-shadow-xs', className)} aria-hidden="true">
                    <rect x="6" y="18" width="22" height="4.5" rx="2" transform="rotate(-11 17 20)" fill="#78350F" stroke="#451A03" strokeWidth="1" />
                    <rect x="6" y="18" width="22" height="4.5" rx="2" transform="rotate(11 17 20)" fill="#92400E" stroke="#451A03" strokeWidth="1" />
                    <g className={active ? 'orme-flame-live' : ''}>
                        <path d="M17 2 C22 7 24 12 22 17 C20 20 14 20 12 17 C10 12 12 7 17 2 Z" fill="#F97316" stroke="#7C2D12" strokeWidth="1" />
                        <path d="M17 7 C19.8 10 20.5 13.5 19.2 16.5 C18 18.2 16 18.2 14.8 16.5 C13.5 13.5 14.2 10 17 7 Z" fill="#FDE047" />
                    </g>
                    {active && (
                        <>
                            <circle cx="29" cy="8" r="1.4" fill="#FDE047" className="orme-star-live-1" />
                            <circle cx="34" cy="12" r="1.1" fill="#FED7AA" className="orme-star-live-2" />
                        </>
                    )}
                </svg>
            );

        case 'compass':
            return (
                <svg viewBox="0 0 46 26" className={cn('overflow-visible drop-shadow-xs', className)} aria-hidden="true">
                    <line x1="32" y1="4" x2="32" y2="22" stroke="#78350F" strokeWidth="2.2" strokeLinecap="round" />
                    <path
                        d="M33 5 L44 9.5 L33 14 Z"
                        fill="#FACC15"
                        stroke="#854D0E"
                        strokeWidth="1"
                        className={active ? 'orme-pennant-live' : ''}
                    />
                    <circle cx="18" cy="15" r="9.5" fill="#F0F9FF" stroke="#0C4A6E" strokeWidth="2" />
                    <circle cx="18" cy="15" r="7" fill="#E0F2FE" stroke="#0284C7" strokeWidth="1" />
                    <g className={active ? 'orme-compass-needle' : ''}>
                        <polygon points="18,8 20.4,15 18,14 15.6,15" fill="#EF4444" />
                        <polygon points="18,22 20.4,15 18,16 15.6,15" fill="#0369A1" />
                    </g>
                    <circle cx="18" cy="15" r="1.5" fill="#0F172A" />
                </svg>
            );

        case 'wolf_ears':
            return (
                <svg viewBox="0 0 46 26" className={cn('overflow-visible drop-shadow-xs', className)} aria-hidden="true">
                    {/* Orecchie amichevoli da Lupetto L/C + fazzolettone giallo/verde */}
                    <path
                        d="M8 22 L11 6 L17.5 14 L23 12.5 L28.5 14 L35 6 L38 22 Z"
                        fill="#78350F"
                        stroke="#451A03"
                        strokeWidth="1.4"
                        strokeLinejoin="round"
                    />
                    <polygon points="11.8,9 13,16 16.5,14.5" fill="#FDE68A" />
                    <polygon points="34.2,9 33,16 29.5,14.5" fill="#FDE68A" />
                    {/* Fazzolettone Branco */}
                    <path d="M10 21 L23 25.5 L36 21 L32 19 L23 22 L14 19 Z" fill="#FACC15" stroke="#15803D" strokeWidth="1.2" />
                    <rect x="21.2" y="21" width="3.6" height="3.6" rx="1" fill="#15803D" />
                </svg>
            );

        case 'tent':
            return (
                <svg viewBox="0 0 48 26" className={cn('overflow-visible drop-shadow-xs', className)} aria-hidden="true">
                    {/* Alberello pino dietro la tenda */}
                    <polygon points="36,4 43,15 29,15" fill="#15803D" stroke="#052E16" strokeWidth="1" />
                    <polygon points="36,9 44,21 28,21" fill="#16A34A" stroke="#052E16" strokeWidth="1" />
                    <rect x="34.8" y="21" width="2.5" height="3" fill="#78350F" />
                    {/* Tenda canadese E/G */}
                    <path d="M4 23 L16 7 L28 23 Z" fill="#22C55E" stroke="#064E3B" strokeWidth="1.5" strokeLinejoin="round" />
                    <path d="M16 7 L16 23 L22 23 Z" fill="#14532D" />
                    <path d="M16 7 L12 23 L16 23 Z" fill="#86EFAC" opacity="0.55" />
                    <line x1="16" y1="4.5" x2="16" y2="8" stroke="#854D0E" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
            );

        case 'rover_fork':
            return (
                <svg viewBox="0 0 46 26" className={cn('overflow-visible drop-shadow-xs', className)} aria-hidden="true">
                    {/* Segnavia CAI / Route bianco-rosso */}
                    <rect x="25" y="10" width="15" height="9" rx="2" fill="#FFFFFF" stroke="#7F1D1D" strokeWidth="1.2" />
                    <rect x="25" y="10" width="5" height="9" rx="1" fill="#DC2626" />
                    <rect x="35" y="10" width="5" height="9" rx="1" fill="#DC2626" />
                    {/* Forcola R/S in legno */}
                    <path
                        d="M15 24 L15 12 M15 12 L9.5 4.5 M15 12 L20.5 4.5"
                        stroke="#92400E"
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        fill="none"
                    />
                    <path
                        d="M15 24 L15 12 M15 12 L9.5 4.5 M15 12 L20.5 4.5"
                        stroke="#F59E0B"
                        strokeWidth="1.1"
                        strokeLinecap="round"
                        fill="none"
                    />
                </svg>
            );

        case 'notebook_lily':
            return (
                <svg viewBox="0 0 46 26" className={cn('overflow-visible drop-shadow-xs', className)} aria-hidden="true">
                    {/* Taccuino cuoio Diario di Bordo Co.Ca. */}
                    <rect x="6" y="5" width="21" height="19" rx="3" fill="#FEF3C7" stroke="#78350F" strokeWidth="1.6" />
                    <rect x="6" y="5" width="5" height="19" rx="1.5" fill="#92400E" />
                    <line x1="14" y1="10" x2="23" y2="10" stroke="#B45309" strokeWidth="1.4" strokeLinecap="round" />
                    <line x1="14" y1="14" x2="22" y2="14" stroke="#B45309" strokeWidth="1.4" strokeLinecap="round" />
                    {/* Giglio scout stilizzato dorato */}
                    <path
                        d="M35 4 C37 8 37.5 12 35 16 C32.5 12 33 8 35 4 Z"
                        fill="#FACC15"
                        stroke="#854D0E"
                        strokeWidth="1"
                    />
                    <path
                        d="M35 13 C38 10 41.5 11 41 14.5 C39 15.5 36.8 15 35 13 Z M35 13 C32 10 28.5 11 29 14.5 C31 15.5 33.2 15 35 13 Z"
                        fill="#FDE047"
                        stroke="#854D0E"
                        strokeWidth="0.9"
                    />
                    <rect x="31.5" y="15.5" width="7" height="2" rx="1" fill="#7C3AED" />
                </svg>
            );

        case 'calendar_pennant':
            return (
                <svg viewBox="0 0 46 26" className={cn('overflow-visible drop-shadow-xs', className)} aria-hidden="true">
                    {/* Sole del mattino al campo */}
                    <circle cx="35" cy="9" r="5" fill="#FDE047" stroke="#CA8A04" strokeWidth="1.1" className={active ? 'orme-star-live-1' : ''} />
                    {/* Palo pionieristica + guidone verde/oro */}
                    <line x1="10" y1="3" x2="10" y2="24" stroke="#78350F" strokeWidth="2.6" strokeLinecap="round" />
                    <g className={active ? 'orme-pennant-live' : ''}>
                        <path d="M11.5 4.5 L30 9.5 L11.5 15 Z" fill="#16A34A" stroke="#064E3B" strokeWidth="1.2" strokeLinejoin="round" />
                        <circle cx="17.5" cy="9.8" r="2" fill="#FDE047" />
                    </g>
                </svg>
            );

        case 'backpack_rope':
            return (
                <svg viewBox="0 0 46 26" className={cn('overflow-visible drop-shadow-xs', className)} aria-hidden="true">
                    {/* Zaino / Sacca di magazzino */}
                    <rect x="7" y="7" width="18" height="16" rx="4" fill="#0284C7" stroke="#0C4A6E" strokeWidth="1.5" />
                    <path d="M7 11 Q16 15 25 11" fill="#38BDF8" stroke="#0C4A6E" strokeWidth="1.2" />
                    <rect x="14.2" y="11.5" width="3.6" height="5" rx="1" fill="#FACC15" stroke="#78350F" strokeWidth="0.9" />
                    {/* Matassa di cordino scout */}
                    <circle cx="34" cy="15" r="6" fill="none" stroke="#B45309" strokeWidth="3.2" />
                    <circle cx="34" cy="15" r="6" fill="none" stroke="#FDE68A" strokeWidth="1.2" strokeDasharray="3 2" />
                </svg>
            );

        case 'trophy_flame':
            return (
                <svg viewBox="0 0 46 26" className={cn('overflow-visible drop-shadow-xs', className)} aria-hidden="true">
                    {/* Coppa / Distintivo merito scout */}
                    <path d="M11 6 H25 V12 C25 16.5 21.5 19 18 19 C14.5 19 11 16.5 11 12 Z" fill="#FACC15" stroke="#854D0E" strokeWidth="1.4" />
                    <rect x="15.5" y="19" width="5" height="3" fill="#B45309" />
                    <rect x="12.5" y="21.5" width="11" height="2.5" rx="1" fill="#78350F" />
                    <path
                        d="M35 4 L36.6 8.2 L41 9.8 L36.6 11.4 L35 15.6 L33.4 11.4 L29 9.8 L33.4 8.2 Z"
                        fill="#FDE047"
                        stroke="#CA8A04"
                        strokeWidth="0.8"
                        className={active ? 'orme-star-live-1' : ''}
                    />
                </svg>
            );

        case 'lantern':
            return (
                <svg viewBox="0 0 46 26" className={cn('overflow-visible drop-shadow-xs', className)} aria-hidden="true">
                    {/* Alone caldo lanterna */}
                    <circle cx="18" cy="14" r="9" fill="rgba(253, 224, 71, 0.30)" className={active ? 'orme-lantern-live' : ''} />
                    {/* Corpo lanterna da campo */}
                    <path d="M13 7 H23 L21.5 5 H14.5 Z" fill="#1E293B" />
                    <rect x="13.5" y="7" width="9" height="12" rx="2" fill="#FEF08A" stroke="#78350F" strokeWidth="1.5" />
                    <path d="M18 10 C19.8 12 20 14.5 18 16.5 C16 14.5 16.2 12 18 10 Z" fill="#F97316" />
                    <rect x="12" y="19" width="12" height="3" rx="1.2" fill="#78350F" />
                    {/* Lucciola */}
                    <circle cx="34" cy="9" r="2" fill="#FDE047" className={active ? 'orme-star-live-2' : ''} />
                </svg>
            );

        case 'footprints':
            return (
                <svg viewBox="0 0 46 26" className={cn('overflow-visible drop-shadow-xs', className)} aria-hidden="true">
                    {/* Orma sinistra scarponcino scout */}
                    <g transform="rotate(-14 14 14)">
                        <ellipse cx="14" cy="13" rx="4.5" ry="6.5" fill="#15803D" stroke="#052E16" strokeWidth="1.2" />
                        <circle cx="14" cy="21.5" r="2.8" fill="#166534" stroke="#052E16" strokeWidth="1" />
                    </g>
                    {/* Orma destra scarponcino scout */}
                    <g transform="rotate(12 29 12)">
                        <ellipse cx="29" cy="11" rx="4.5" ry="6.5" fill="#F59E0B" stroke="#78350F" strokeWidth="1.2" />
                        <circle cx="29" cy="19.5" r="2.8" fill="#D97706" stroke="#78350F" strokeWidth="1" />
                    </g>
                </svg>
            );

        case 'home_hearth':
            return (
                <svg viewBox="0 0 48 26" className={cn('overflow-visible drop-shadow-xs', className)} aria-hidden="true">
                    {active && (
                        <>
                            <circle cx="25" cy="5" r="2.2" fill="#FEF3C7" className="cambusa-chimney-puff-1" />
                            <circle cx="29" cy="3" r="1.7" fill="#FFFBEB" className="cambusa-chimney-puff-2" />
                        </>
                    )}
                    <rect x="22" y="7" width="4.5" height="8" rx="1" fill="#9A3412" stroke="#431407" strokeWidth="1" />
                    <path d="M5 17 L17 7 L29 17 Z" fill="#EA580C" stroke="#431407" strokeWidth="1.4" strokeLinejoin="round" />
                    <rect x="9" y="16.5" width="16" height="7.5" rx="1.5" fill="#FEF3C7" stroke="#78350F" strokeWidth="1.2" />
                    <rect x="15" y="19" width="4" height="5" rx="1" fill="#B45309" />
                    <path d="M33 23 L34.5 12 L38.5 17 L42.5 12 L44 23 Z" fill="#78350F" stroke="#FEF3C7" strokeWidth="1.1" strokeLinejoin="round" />
                </svg>
            );

        case 'wheat_gift':
            return (
                <svg viewBox="0 0 48 26" className={cn('overflow-visible drop-shadow-xs', className)} aria-hidden="true">
                    <path d="M8 22 Q12 13 18 5" stroke="#B45309" strokeWidth="1.8" fill="none" strokeLinecap="round" />
                    <ellipse cx="12" cy="15" rx="3" ry="1.7" transform="rotate(-35 12 15)" fill="#FACC15" stroke="#92400E" strokeWidth="0.9" />
                    <ellipse cx="15" cy="11" rx="3" ry="1.7" transform="rotate(-35 15 11)" fill="#FDE047" stroke="#92400E" strokeWidth="0.9" />
                    <ellipse cx="18" cy="7" rx="2.8" ry="1.6" transform="rotate(-25 18 7)" fill="#FEF08A" stroke="#92400E" strokeWidth="0.9" />
                    <circle cx="29" cy="15.5" r="6.8" fill="none" stroke="#92400E" strokeWidth="5.2" />
                    <circle cx="29" cy="15.5" r="6.8" fill="none" stroke="#F59E0B" strokeWidth="3.6" />
                    <circle cx="29" cy="15.5" r="6.8" fill="none" stroke="#FDE68A" strokeWidth="1.3" strokeDasharray="3 2.5" />
                    <path d="M41 5 L42.2 8 L45.2 9.2 L42.2 10.4 L41 13.4 L39.8 10.4 L36.8 9.2 L39.8 8 Z" fill="#FDE047" className={active ? 'orme-star-live-1' : ''} />
                </svg>
            );

        case 'bus_trail':
            return (
                <svg viewBox="0 0 48 26" className={cn('overflow-visible drop-shadow-xs', className)} aria-hidden="true">
                    <rect x="6" y="8" width="28" height="13" rx="3.5" fill="#FACC15" stroke="#78350F" strokeWidth="1.4" />
                    <rect x="9" y="10.5" width="7" height="5" rx="1" fill="#E0F2FE" stroke="#0369A1" strokeWidth="0.9" />
                    <rect x="18" y="10.5" width="7" height="5" rx="1" fill="#E0F2FE" stroke="#0369A1" strokeWidth="0.9" />
                    <rect x="27" y="10.5" width="5" height="5" rx="1" fill="#BAE6FD" stroke="#0369A1" strokeWidth="0.9" />
                    <circle cx="13" cy="21.5" r="3" fill="#1E293B" stroke="#F8FAFC" strokeWidth="1" />
                    <circle cx="27" cy="21.5" r="3" fill="#1E293B" stroke="#F8FAFC" strokeWidth="1" />
                </svg>
            );
    }
}

/**
 * Decorazione drappeggiata sull'angolo superiore destro di bottoni, tab e card Hero.
 */
export function ScoutCornerDrapeSvg({
    type = 'pine',
    color = 'emerald',
    active = false,
    className = 'w-12 h-8',
}: {
    type?: ScoutDrapeType;
    color?: ScoutThemeColor;
    active?: boolean;
    className?: string;
}) {
    const pal = SCOUT_PALETTES[color];
    const stroke = active ? pal.drapeActiveStroke : pal.drapeIdleStroke;
    const fill = active ? pal.drapeActiveFill : pal.drapeIdleFill;

    if (type === 'rope') {
        return (
            <svg viewBox="0 0 54 34" className={className} aria-hidden="true">
                <path
                    d="M18 0 Q36 14 54 22"
                    stroke={stroke}
                    strokeWidth="2.8"
                    strokeLinecap="round"
                    strokeDasharray="4 2"
                    fill="none"
                    opacity={active ? 0.88 : 0.42}
                />
                <circle cx="39" cy="12" r="3.8" fill="none" stroke={stroke} strokeWidth="2" opacity={active ? 0.92 : 0.46} />
            </svg>
        );
    }

    if (type === 'footprints') {
        return (
            <svg viewBox="0 0 54 34" className={className} aria-hidden="true">
                <path d="M22 0 L54 0 L54 24 Q38 16 22 0 Z" fill={fill} />
                <ellipse cx="38" cy="8" rx="2.6" ry="3.8" transform="rotate(24 38 8)" fill={stroke} opacity={active ? 0.78 : 0.36} />
                <ellipse cx="46" cy="15" rx="2.4" ry="3.5" transform="rotate(24 46 15)" fill={stroke} opacity={active ? 0.78 : 0.36} />
            </svg>
        );
    }

    if (type === 'contours') {
        return (
            <svg viewBox="0 0 54 34" className={className} aria-hidden="true">
                <path d="M24 0 Q34 15 54 18" stroke={stroke} strokeWidth="1.6" fill="none" opacity={active ? 0.75 : 0.36} />
                <path d="M34 0 Q41 10 54 11" stroke={stroke} strokeWidth="1.5" fill="none" opacity={active ? 0.85 : 0.42} />
                <path d="M14 0 Q27 22 54 26" stroke={stroke} strokeWidth="1.3" strokeDasharray="3 2" fill="none" opacity={active ? 0.6 : 0.28} />
            </svg>
        );
    }

    if (type === 'stars') {
        return (
            <svg viewBox="0 0 54 34" className={className} aria-hidden="true">
                <path
                    d="M42 5 L43.2 8.2 L46.4 9.4 L43.2 10.6 L42 13.8 L40.8 10.6 L37.6 9.4 L40.8 8.2 Z"
                    fill={stroke}
                    opacity={active ? 0.92 : 0.45}
                    className={active ? 'orme-star-live-2' : ''}
                />
                <circle cx="32" cy="7" r="1.7" fill={stroke} opacity={active ? 0.82 : 0.38} />
                <circle cx="47" cy="18" r="1.3" fill={stroke} opacity={active ? 0.75 : 0.32} />
            </svg>
        );
    }

    if (type === 'checkered') {
        return (
            <svg viewBox="0 0 54 34" className={className} aria-hidden="true">
                <path d="M20 0 L54 0 L54 26 Q38 18 20 0 Z" fill={fill} />
                <path d="M32 0 L54 18 M42 0 L54 10 M28 6 L48 0" stroke={stroke} strokeWidth="1.5" opacity={active ? 0.72 : 0.38} />
            </svg>
        );
    }

    // Default: 'pine' (fronde di pino del campo scout)
    return (
        <svg viewBox="0 0 54 34" className={className} aria-hidden="true">
            <path d="M16 0 C26 1 38 4 54 15 L54 0 Z" fill={fill} />
            <path
                d="M26 2 Q38 6 51 18 M34 2 Q42 8 46 16 M41 2 Q47 6 51 11"
                stroke={stroke}
                strokeWidth="2"
                strokeLinecap="round"
                fill="none"
                opacity={active ? 0.82 : 0.42}
            />
        </svg>
    );
}

/**
 * Scheda / Tab / Bottone di Scelta Tattile 3D (con stato selezionato vs incavo tematico riconoscibile).
 * Usato per Tab principali (Menu/Spesa/Al campo, Elenco/Mappa, Anno/Mese/Giorno),
 * selettori Branca, Stepper, Tile negozi, Stili cambusa e Hub "Il mio gruppo".
 */
export interface Scout3DChoiceButtonProps {
    active: boolean;
    color?: ScoutThemeColor;
    title: React.ReactNode;
    subtitle?: React.ReactNode;
    crest?: ScoutCrestType;
    drape?: ScoutDrapeType;
    icon?: React.ReactNode;
    badgeCount?: number;
    showCheckBadge?: boolean;
    chevronFlow?: boolean;
    size?: 'sm' | 'md' | 'lg';
    align?: 'left' | 'center';
    to?: string;
    onClick?: () => void;
    disabled?: boolean;
    role?: string;
    ariaCurrent?: React.AriaAttributes['aria-current'];
    ariaSelected?: boolean;
    titleAttr?: string;
    className?: string;
}

export function Scout3DChoiceButton({
    active,
    color = 'emerald',
    title,
    subtitle,
    crest,
    drape = 'pine',
    icon,
    badgeCount,
    showCheckBadge = false,
    chevronFlow = false,
    size = 'md',
    align = 'left',
    to,
    onClick,
    disabled = false,
    role,
    ariaCurrent,
    ariaSelected,
    titleAttr,
    className,
}: Scout3DChoiceButtonProps) {
    const pal = SCOUT_PALETTES[color];
    const sizeCls =
        size === 'sm'
            ? 'min-h-[44px] px-3 py-2 rounded-xl'
            : size === 'lg'
            ? 'min-h-[64px] px-3.5 pt-3.5 pb-3 rounded-2xl'
            : 'min-h-[50px] px-3.5 py-2.5 rounded-2xl';

    const innerRadiusCls = size === 'sm' ? 'rounded-[10px]' : 'rounded-[14px]';

    const inner = (
        <>
            <span aria-hidden="true" className={cn('pointer-events-none absolute inset-0 overflow-hidden', innerRadiusCls)}>
                {active && (
                    <span
                        className="absolute inset-x-0 top-0 h-[48%]"
                        style={{
                            background: 'linear-gradient(180deg, rgba(255,255,255,0.28) 0%, rgba(255,255,255,0.06) 100%)',
                            borderBottomLeftRadius: '60% 28%',
                            borderBottomRightRadius: '60% 28%',
                        }}
                    />
                )}

                {chevronFlow && (
                    <svg
                        viewBox="0 0 220 64"
                        preserveAspectRatio="none"
                        className={cn(
                            'absolute inset-0 w-[calc(100%+32px)] h-full',
                            active ? 'opacity-20 orme-chevron-flow' : 'opacity-8'
                        )}
                    >
                        {[-28, 0, 28, 56, 84, 112, 140, 168, 196].map((x) => (
                            <polygon
                                key={x}
                                points={`${x},0 ${x + 14},0 ${x + 28},32 ${x + 14},64 ${x},64 ${x + 14},32`}
                                fill={active ? '#FFFFFF' : pal.drapeIdleStroke}
                            />
                        ))}
                    </svg>
                )}

                <span className="absolute top-0 right-0">
                    <ScoutCornerDrapeSvg type={drape} color={color} active={active} />
                </span>
            </span>

            {crest && (
                <span className="pointer-events-none absolute -top-3.5 left-2.5 z-10">
                    <ScoutCrestSvg type={crest} active={active} className="w-9 h-5.5" />
                </span>
            )}

            {active && showCheckBadge && (
                <span
                    className={cn(
                        'pointer-events-none absolute -top-2 right-2 z-10 w-5 h-5 rounded-full flex items-center justify-center shadow-xs border border-white',
                        pal.activeBadgeCls
                    )}
                >
                    <Check size={12} strokeWidth={3.2} aria-hidden="true" />
                </span>
            )}

            {badgeCount !== undefined && badgeCount > 0 && (
                <span className="pointer-events-none absolute -top-2 right-2 z-10 min-w-[20px] h-5 px-1.5 rounded-full bg-amber-500 text-gray-950 border border-white text-[10px] font-black flex items-center justify-center shadow-xs">
                    {badgeCount}
                </span>
            )}

            <div
                className={cn(
                    'relative z-10 flex items-center gap-2 min-w-0 w-full',
                    align === 'center' ? 'justify-center text-center' : 'justify-start text-left',
                    crest ? 'pt-1' : ''
                )}
            >
                {icon && (
                    <span
                        className={cn(
                            'shrink-0 flex items-center justify-center',
                            active ? 'text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.3)]' : pal.idleTitleCls
                        )}
                    >
                        {icon}
                    </span>
                )}
                <div className="min-w-0 flex-1">
                    <p
                        className={cn(
                            'text-xs sm:text-[13px] font-black leading-tight tracking-tight truncate',
                            active ? 'text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.32)]' : pal.idleTitleCls
                        )}
                    >
                        {title}
                    </p>
                    {subtitle && (
                        <p
                            className={cn(
                                'text-[10px] sm:text-[11px] font-bold leading-tight mt-0.5 truncate',
                                active ? 'text-white/90' : pal.idleSubCls
                            )}
                        >
                            {subtitle}
                        </p>
                    )}
                </div>
            </div>
        </>
    );

    const sharedCls = cn(
        'orme-3d-btn relative overflow-visible border-2 cursor-pointer select-none flex flex-col justify-center',
        sizeCls,
        active ? 'orme-3d-btn-active text-white' : pal.idleFrameCls,
        className
    );

    if (to && !disabled) {
        return (
            <Link
                to={to}
                onClick={onClick}
                role={role}
                aria-current={ariaCurrent}
                title={titleAttr}
                style={active ? pal.activeBodyStyle : undefined}
                className={sharedCls}
            >
                {inner}
            </Link>
        );
    }

    return (
        <button
            type="button"
            disabled={disabled}
            onClick={onClick}
            role={role}
            aria-pressed={role === 'tab' || role === 'menuitem' ? undefined : active}
            aria-selected={ariaSelected}
            aria-current={ariaCurrent}
            title={titleAttr}
            style={active ? pal.activeBodyStyle : undefined}
            className={sharedCls}
        >
            {inner}
        </button>
    );
}

/**
 * Pulsante d'Azione Primaria o Secondaria Tattile 3D (sempre scolpito con arco glossy o cornice tattile).
 * Ideale per CTA ("Cerca luoghi", "Nuova cambusa", "Prossimo giorno", "Vai alla Spesa",
 * "Nuovo Verbale", "Nuovo Evento", "Nuovo Attrezzo", "Accedi", ecc.).
 */
export interface Scout3DCtaButtonProps {
    color?: ScoutThemeColor;
    variant?: 'solid' | 'surface';
    crest?: ScoutCrestType;
    drape?: ScoutDrapeType;
    chevronFlow?: boolean;
    icon?: React.ReactNode;
    trailingIcon?: React.ReactNode;
    size?: 'sm' | 'md' | 'lg';
    to?: string;
    type?: 'button' | 'submit';
    disabled?: boolean;
    onClick?: (e: React.MouseEvent<HTMLElement>) => void;
    children: React.ReactNode;
    className?: string;
    ariaLabel?: string;
    title?: string;
    ariaExpanded?: boolean;
    ariaHaspopup?: React.AriaAttributes['aria-haspopup'];
    buttonRef?: React.Ref<HTMLButtonElement>;
}

export function Scout3DCtaButton({
    color = 'emerald',
    variant = 'solid',
    crest,
    drape = 'pine',
    chevronFlow = false,
    icon,
    trailingIcon,
    size = 'md',
    to,
    type = 'button',
    disabled = false,
    onClick,
    children,
    className,
    ariaLabel,
    title,
    ariaExpanded,
    ariaHaspopup,
    buttonRef,
}: Scout3DCtaButtonProps) {
    const pal = SCOUT_PALETTES[color];
    const isSolid = variant === 'solid';

    const sizeCls =
        size === 'sm'
            ? 'min-h-[42px] px-3.5 py-2 rounded-xl text-xs'
            : size === 'lg'
            ? 'min-h-[54px] px-5 py-3 rounded-2xl text-sm sm:text-base'
            : 'min-h-[46px] px-4 py-2.5 rounded-2xl text-xs sm:text-sm';

    const innerRadiusCls = size === 'sm' ? 'rounded-[10px]' : 'rounded-[14px]';

    const content = (
        <>
            <span aria-hidden="true" className={cn('pointer-events-none absolute inset-0 overflow-hidden', innerRadiusCls)}>
                {isSolid && (
                    <span
                        className="absolute inset-x-0 top-0 h-[48%]"
                        style={{
                            background: 'linear-gradient(180deg, rgba(255,255,255,0.27) 0%, rgba(255,255,255,0.06) 100%)',
                            borderBottomLeftRadius: '60% 28%',
                            borderBottomRightRadius: '60% 28%',
                        }}
                    />
                )}

                {chevronFlow && (
                    <svg
                        viewBox="0 0 240 64"
                        preserveAspectRatio="none"
                        className={cn(
                            'absolute inset-0 w-[calc(100%+32px)] h-full',
                            isSolid ? 'opacity-18 orme-chevron-flow' : 'opacity-10'
                        )}
                    >
                        {[-28, 0, 28, 56, 84, 112, 140, 168, 196, 224].map((x) => (
                            <polygon
                                key={x}
                                points={`${x},0 ${x + 14},0 ${x + 28},32 ${x + 14},64 ${x},64 ${x + 14},32`}
                                fill={isSolid ? '#FFFFFF' : pal.drapeIdleStroke}
                            />
                        ))}
                    </svg>
                )}

                <span className="absolute top-0 right-0">
                    <ScoutCornerDrapeSvg type={drape} color={color} active={isSolid} />
                </span>
            </span>

            {crest && (
                <span className="pointer-events-none absolute -top-3.5 left-2.5 z-10">
                    <ScoutCrestSvg type={crest} active={true} className="w-9 h-5.5" />
                </span>
            )}

            <span
                className={cn(
                    'relative z-10 inline-flex items-center justify-center gap-2 font-black tracking-tight min-w-0 max-w-full',
                    isSolid ? 'text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.32)]' : pal.idleTitleCls,
                    crest ? 'pt-0.5' : ''
                )}
            >
                {icon && <span className="shrink-0 flex items-center">{icon}</span>}
                <span className="min-w-0 truncate">{children}</span>
                {trailingIcon && <span className="shrink-0 flex items-center">{trailingIcon}</span>}
            </span>
        </>
    );

    const sharedCls = cn(
        'orme-3d-btn relative overflow-visible border-2 inline-flex items-center justify-center cursor-pointer select-none',
        sizeCls,
        !isSolid && pal.idleFrameCls,
        className
    );

    if (to && !disabled) {
        return (
            <Link
                to={to}
                onClick={onClick}
                aria-label={ariaLabel}
                title={title}
                style={isSolid ? pal.activeBodyStyle : undefined}
                className={sharedCls}
            >
                {content}
            </Link>
        );
    }

    return (
        <button
            ref={buttonRef}
            type={type}
            disabled={disabled}
            onClick={onClick}
            aria-label={ariaLabel}
            aria-expanded={ariaExpanded}
            aria-haspopup={ariaHaspopup}
            title={title}
            style={isSolid ? pal.activeBodyStyle : undefined}
            className={sharedCls}
        >
            {content}
        </button>
    );
}

/**
 * Intestazione Pagina 3D Illustrata Scout (ScoutPageHero).
 * Dona ad ogni strumento di Orme la stessa identità calda, tattile e immersiva.
 */
export interface ScoutPageHeroProps {
    badge?: string;
    title: React.ReactNode;
    subtitle?: React.ReactNode;
    color?: ScoutThemeColor;
    crest: ScoutCrestType;
    drape?: ScoutDrapeType;
    actions?: React.ReactNode;
    children?: React.ReactNode;
    className?: string;
}

export function ScoutPageHero({
    badge,
    title,
    subtitle,
    color = 'emerald',
    crest,
    drape = 'pine',
    actions,
    children,
    className,
}: ScoutPageHeroProps) {
    const pal = SCOUT_PALETTES[color];

    return (
        <section
            className={cn(
                'orme-3d-panel relative overflow-hidden rounded-3xl border-2 p-4 sm:p-6 space-y-4',
                pal.heroFrameCls,
                className
            )}
        >
            {/* Decorazione d'angolo grande sullo sfondo */}
            <span aria-hidden="true" className="pointer-events-none absolute top-0 right-0">
                <ScoutCornerDrapeSvg type={drape} color={color} active={false} className="w-24 h-16 opacity-90" />
            </span>

            <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex items-start sm:items-center gap-3.5 sm:gap-4 min-w-0">
                    {/* Medaglione 3D con stemma Scout animato */}
                    <div
                        className={cn(
                            'w-14 h-14 sm:w-16 sm:h-16 rounded-2xl border-2 flex items-center justify-center shrink-0 relative overflow-visible',
                            pal.heroEmblemBgCls
                        )}
                    >
                        <span
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-x-0.5 top-0.5 h-[44%] rounded-t-xl bg-white/25"
                        />
                        <ScoutCrestSvg type={crest} active={true} className="w-11 h-7 relative z-10" />
                    </div>

                    <div className="space-y-1 min-w-0">
                        {badge && (
                            <span
                                className={cn(
                                    'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-black tracking-wide uppercase',
                                    pal.heroBadgeCls
                                )}
                            >
                                {badge}
                            </span>
                        )}
                        <h1 className="text-xl sm:text-2xl lg:text-3xl font-black text-gray-900 dark:text-white tracking-tight leading-tight">
                            {title}
                        </h1>
                        {subtitle && (
                            <p className="text-xs sm:text-sm text-gray-700 dark:text-gray-300 font-medium max-w-2xl leading-relaxed">
                                {subtitle}
                            </p>
                        )}
                    </div>
                </div>

                {actions && (
                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                        {actions}
                    </div>
                )}
            </div>

            {children && <div className="relative z-10 pt-2">{children}</div>}
        </section>
    );
}
