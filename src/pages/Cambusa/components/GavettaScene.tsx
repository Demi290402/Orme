import { BrancaType } from '@/types';
import { BRANCA_COLORS } from '@/lib/constants';
import { cn } from '@/lib/utils';

export type GavettaMood = 'idle' | 'open' | 'cooking' | 'packed' | 'closed';

interface GavettaSceneProps {
    branca?: BrancaType;
    mood?: GavettaMood;
    fillRatio?: number;
    className?: string;
    compact?: boolean;
}

function getBranchStyle(branca: BrancaType): { bg: string; fg: string; label: string } {
    const base = BRANCA_COLORS[branca] || BRANCA_COLORS.Gruppo;
    if (branca === 'L/C') return { bg: base, fg: '#1F2937', label: 'Branco' };
    if (branca === 'E/G') return { bg: '#2E7D32', fg: '#FFFFFF', label: 'Reparto' };
    if (branca === 'R/S') return { bg: '#C62828', fg: '#FFFFFF', label: 'Noviziato · Clan' };
    if (branca === 'CoCa') return { bg: '#7B1FA2', fg: '#FFFFFF', label: 'Co.Ca.' };
    return { bg: '#0369A1', fg: '#FFFFFF', label: 'Gruppo' };
}

/**
 * Illustrazione SVG originale Orme: gavetta scout smaltata con manico pieghevole,
 * orme del sentiero, fascia di branca accessibile e coperchio animato.
 */
export function GavettaScene({
    branca = 'L/C',
    mood = 'open',
    fillRatio = 0.65,
    className,
    compact = false,
}: GavettaSceneProps) {
    const branch = getBranchStyle(branca);
    const clampedFill = Math.max(0.08, Math.min(1, fillRatio));
    const fillHeight = Math.round(34 * clampedFill);
    const lidTransform =
        mood === 'closed'
            ? 'translate(0px, 16px) rotate(0deg)'
            : mood === 'packed'
            ? 'translate(0px, 11px) rotate(-4deg)'
            : mood === 'cooking'
            ? 'translate(-12px, -6px) rotate(-18deg)'
            : 'translate(-18px, -10px) rotate(-24deg)';

    return (
        <div
            className={cn(
                'relative inline-flex flex-col items-center justify-center select-none',
                compact ? 'w-24 h-20' : 'w-44 h-36 sm:w-52 sm:h-40',
                className
            )}
            aria-hidden="true"
        >
            <svg viewBox="0 0 220 160" className="w-full h-full overflow-visible">
                {/* Orme del sentiero sullo sfondo */}
                <g fill="#2E7D32" opacity="0.18">
                    <ellipse cx="26" cy="136" rx="7" ry="11" transform="rotate(-18 26 136)" />
                    <circle cx="29" cy="121" r="2.6" />
                    <ellipse cx="52" cy="144" rx="7" ry="11" transform="rotate(8 52 144)" />
                    <circle cx="55" cy="129" r="2.6" />
                    <ellipse cx="176" cy="138" rx="7" ry="11" transform="rotate(20 176 138)" />
                    <circle cx="173" cy="123" r="2.6" />
                </g>

                {/* Ombra sotto la gavetta */}
                <ellipse cx="110" cy="138" rx="58" ry="10" fill="currentColor" className="text-gray-900/10 dark:text-black/35" />

                {/* Manico metallico pieghevole */}
                <path
                    d="M162 94 L196 90 Q204 89 204 97 L203 106 Q202 112 194 112 L160 112"
                    fill="none"
                    stroke="#94A3B8"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />
                <path
                    d="M162 94 L196 90 Q204 89 204 97"
                    fill="none"
                    stroke="#E2E8F0"
                    strokeWidth="2"
                    strokeLinecap="round"
                />

                {/* Vapore (visibile in cooking o open caldo) */}
                {(mood === 'cooking' || mood === 'open') && (
                    <g stroke="#0369A1" strokeWidth="3" strokeLinecap="round" fill="none">
                        <path d="M90 68 Q85 56 91 45" className="cambusa-steam-1" />
                        <path d="M112 64 Q118 51 112 39" className="cambusa-steam-2" />
                        <path d="M132 69 Q127 57 133 47" className="cambusa-steam-3" />
                    </g>
                )}

                {/* Livello contenuto interno visibile a coperchio sollevato */}
                <rect x="64" y={120 - fillHeight} width="92" height={fillHeight} rx="6" fill="#F59E0B" opacity="0.28" />

                {/* Corpo gavetta smaltata */}
                <path
                    d="M56 84 L164 84 L158 128 Q156 137 146 137 L74 137 Q64 137 62 128 Z"
                    fill="#1B5E20"
                    stroke="#0F3F14"
                    strokeWidth="2.5"
                />
                <path
                    d="M62 88 L158 88 L155 104 L65 104 Z"
                    fill="#2E7D32"
                    opacity="0.7"
                />
                {/* Bordo acciaio della gavetta */}
                <rect x="52" y="79" width="116" height="8" rx="4" fill="#E2E8F0" stroke="#94A3B8" strokeWidth="1.8" />

                {/* Targhetta colore branca sul corpo gavetta */}
                <rect x="78" y="101" width="64" height="22" rx="8" fill={branch.bg} stroke="#FFFFFF" strokeWidth="1.5" />
                <text
                    x="110"
                    y="116"
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight="800"
                    fill={branch.fg}
                    style={{ fontFamily: 'Roboto, sans-serif' }}
                >
                    {branca}
                </text>

                {/* Coperchio gavetta animato */}
                <g className="cambusa-lid-transition" style={{ transform: lidTransform }}>
                    <path
                        d="M53 64 Q110 50 167 64 L167 74 Q110 77 53 74 Z"
                        fill="#2E7D32"
                        stroke="#0F3F14"
                        strokeWidth="2.2"
                    />
                    <rect x="97" y="51" width="26" height="7" rx="3.5" fill="#CBD5E1" stroke="#64748B" strokeWidth="1.6" />
                </g>
            </svg>
            {!compact && (
                <span className="mt-1 inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold bg-gray-100 dark:bg-gray-700/80 text-gray-700 dark:text-gray-200">
                    <span
                        className="w-2.5 h-2.5 rounded-full inline-block border border-black/15"
                        style={{ backgroundColor: branch.bg }}
                    />
                    {branch.label}
                </span>
            )}
        </div>
    );
}
