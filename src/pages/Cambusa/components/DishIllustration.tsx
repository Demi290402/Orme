import { RecipeDefinition } from '@/lib/cambusa/types';
import { cn } from '@/lib/utils';

interface DishIllustrationProps {
    type: RecipeDefinition['svgMotif'];
    className?: string;
    size?: 'sm' | 'md' | 'lg';
}

const MOTIF_TO_IMAGE: Record<RecipeDefinition['svgMotif'], string> = {
    colazione: '/images/cambusa/dish-colazione.jpg',
    pasta: '/images/cambusa/dish-pasta.jpg',
    legumi: '/images/cambusa/dish-zuppa.jpg',
    zuppa: '/images/cambusa/dish-zuppa.jpg',
    panino: '/images/cambusa/dish-panino.jpg',
    insalata: '/images/cambusa/dish-insalata.jpg',
    frutta: '/images/cambusa/dish-frutta.jpg',
    dolce: '/images/cambusa/dish-colazione.jpg',
};

/**
 * Medaglione illustrato Orme per ogni categoria di piatto della Cambusa.
 * Usa asset locali precached per funzionare istantaneamente anche offline.
 */
export function DishIllustration({ type, className, size = 'md' }: DishIllustrationProps) {
    const src = MOTIF_TO_IMAGE[type] || MOTIF_TO_IMAGE.pasta;
    const sizeCls =
        size === 'lg'
            ? 'w-20 h-20 sm:w-24 sm:h-24'
            : size === 'sm'
            ? 'w-11 h-11'
            : 'w-14 h-14 sm:w-16 sm:h-16';

    return (
        <div
            className={cn(
                'rounded-2xl overflow-hidden bg-[#FAF8F4] border border-amber-200/80 dark:border-gray-600 shadow-xs shrink-0 select-none',
                sizeCls,
                className
            )}
            aria-hidden="true"
        >
            <img
                src={src}
                alt=""
                loading="lazy"
                decoding="async"
                className="w-full h-full object-cover scale-105"
            />
        </div>
    );
}
