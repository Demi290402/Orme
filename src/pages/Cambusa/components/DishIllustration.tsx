import { RecipeDefinition } from '@/lib/cambusa/types';
import { cn } from '@/lib/utils';

interface DishIllustrationProps {
    type: RecipeDefinition['svgMotif'];
    className?: string;
}

/**
 * Motivo vettoriale leggero originale per ogni tipo di piatto Cambusa.
 */
export function DishIllustration({ type, className }: DishIllustrationProps) {
    return (
        <svg
            viewBox="0 0 64 64"
            className={cn('w-12 h-12 shrink-0 select-none', className)}
            aria-hidden="true"
        >
            <circle cx="32" cy="32" r="29" className="fill-gray-100 dark:fill-gray-700/70" />
            {type === 'colazione' && (
                <g>
                    <rect x="17" y="24" width="22" height="22" rx="6" fill="#0369A1" />
                    <path d="M39 28 H44 A4 4 0 0 1 44 39 H39" fill="none" stroke="#0369A1" strokeWidth="3.2" />
                    <path d="M23 19 Q21 14 25 11" fill="none" stroke="#F59E0B" strokeWidth="2.4" strokeLinecap="round" />
                    <path d="M31 18 Q29 13 33 10" fill="none" stroke="#F59E0B" strokeWidth="2.4" strokeLinecap="round" />
                </g>
            )}
            {type === 'pasta' && (
                <g>
                    <path d="M12 34 H52 A20 18 0 0 1 12 34 Z" fill="#2E7D32" />
                    <path d="M18 33 Q24 21 32 30 Q39 20 46 33" fill="none" stroke="#FBBF24" strokeWidth="4" strokeLinecap="round" />
                    <circle cx="32" cy="27" r="4" fill="#DC2626" />
                </g>
            )}
            {type === 'legumi' && (
                <g>
                    <path d="M14 34 H50 A18 16 0 0 1 14 34 Z" fill="#8B4513" />
                    <circle cx="24" cy="29" r="3.5" fill="#D97706" />
                    <circle cx="33" cy="28" r="3.5" fill="#F59E0B" />
                    <circle cx="40" cy="30" r="3.5" fill="#B45309" />
                    <circle cx="28" cy="23" r="2.8" fill="#16A34A" />
                </g>
            )}
            {type === 'panino' && (
                <g>
                    <path d="M15 30 Q32 16 49 30 Z" fill="#D97706" />
                    <rect x="14" y="31" width="36" height="5" rx="2.5" fill="#16A34A" />
                    <rect x="16" y="36" width="32" height="5" rx="2.5" fill="#DC2626" />
                    <rect x="15" y="41" width="34" height="6" rx="3" fill="#B45309" />
                </g>
            )}
            {type === 'frutta' && (
                <g>
                    <circle cx="27" cy="35" r="11" fill="#DC2626" />
                    <path d="M27 24 Q31 16 37 18 Q34 24 27 24 Z" fill="#16A34A" />
                    <circle cx="40" cy="37" r="9" fill="#F59E0B" />
                </g>
            )}
            {type === 'insalata' && (
                <g>
                    <path d="M14 35 H50 A18 16 0 0 1 14 35 Z" fill="#0369A1" />
                    <circle cx="24" cy="29" r="6" fill="#22C55E" />
                    <circle cx="34" cy="27" r="7" fill="#16A34A" />
                    <circle cx="41" cy="31" r="5" fill="#4ADE80" />
                    <circle cx="31" cy="24" r="3" fill="#EF4444" />
                </g>
            )}
            {type === 'zuppa' && (
                <g>
                    <path d="M13 33 H51 A19 16 0 0 1 13 33 Z" fill="#1E293B" />
                    <ellipse cx="32" cy="33" rx="16" ry="4" fill="#F97316" />
                    <path d="M25 22 Q23 16 27 13" fill="none" stroke="#94A3B8" strokeWidth="2.4" strokeLinecap="round" />
                    <path d="M36 21 Q34 15 38 12" fill="none" stroke="#94A3B8" strokeWidth="2.4" strokeLinecap="round" />
                </g>
            )}
            {type === 'dolce' && (
                <g>
                    <rect x="17" y="29" width="30" height="17" rx="4" fill="#8B4513" />
                    <path d="M17 31 Q24 36 32 31 Q40 36 47 31 L47 26 H17 Z" fill="#FDE68A" />
                    <circle cx="32" cy="22" r="4" fill="#EF4444" />
                </g>
            )}
        </svg>
    );
}
