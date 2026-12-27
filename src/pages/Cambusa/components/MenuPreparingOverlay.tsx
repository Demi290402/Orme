import { useEffect, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

interface MenuPreparingOverlayProps {
    open: boolean;
}

const PREP_STEPS = [
    'Controlliamo cucina, fuochi e attrezzature...',
    'Proteggiamo allergie ed esigenze riservate...',
    'Bilanciamo varietà, tempi e budget scout...',
    'Prepariamo i reparti della lista spesa...',
];

/**
 * Overlay animato mostrato mentre la cambusa genera il menu e la spesa
 * (ispirato ai frame 00:24–00:28, adattato con mascotte Orme).
 */
export function MenuPreparingOverlay({ open }: MenuPreparingOverlayProps) {
    if (!open) return null;
    return <MenuPreparingOverlayInner />;
}

function MenuPreparingOverlayInner() {
    const [activeStep, setActiveStep] = useState(0);

    useEffect(() => {
        const timer = window.setInterval(() => {
            setActiveStep((prev) => (prev < PREP_STEPS.length - 1 ? prev + 1 : prev));
        }, 420);
        return () => window.clearInterval(timer);
    }, []);

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label="Preparazione del menu in corso"
            className="fixed inset-0 z-50 bg-gray-950/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
            <div className="w-full max-w-md rounded-3xl bg-[#FAF8F4] dark:bg-gray-800 border border-emerald-200 dark:border-emerald-800 p-6 shadow-2xl space-y-5 text-center cambusa-pop-in">
                <div className="w-28 h-28 mx-auto rounded-3xl bg-white border border-amber-200 shadow-sm p-2 flex items-center justify-center">
                    <img
                        src="/images/cambusa/mascot-sacca.jpg"
                        alt=""
                        className="w-full h-full object-contain rounded-2xl cambusa-bag-bob"
                    />
                </div>

                <div className="space-y-1">
                    <h2 className="text-xl font-black text-gray-900 dark:text-white">
                        Lascia tutto a noi
                    </h2>
                    <p className="text-xs font-semibold text-gray-600 dark:text-gray-300">
                        Stiamo componendo menu, porzioni e lista della spesa per la tua uscita...
                    </p>
                </div>

                <ul className="space-y-2 text-left">
                    {PREP_STEPS.map((label, idx) => {
                        const done = idx < activeStep;
                        const current = idx === activeStep;
                        return (
                            <li
                                key={label}
                                className={cn(
                                    'flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl text-xs font-bold transition-colors border',
                                    done
                                        ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-scout-green-dark dark:text-emerald-300'
                                        : current
                                        ? 'bg-white dark:bg-gray-900 border-scout-green text-gray-900 dark:text-white shadow-2xs'
                                        : 'bg-white/60 dark:bg-gray-900/40 border-gray-200/70 dark:border-gray-700 text-gray-400'
                                )}
                            >
                                <span
                                    className={cn(
                                        'w-6 h-6 rounded-full flex items-center justify-center shrink-0',
                                        done
                                            ? 'bg-scout-green text-white'
                                            : current
                                            ? 'bg-emerald-100 text-scout-green'
                                            : 'bg-gray-200 dark:bg-gray-700 text-gray-400'
                                    )}
                                >
                                    {done ? (
                                        <Check size={13} strokeWidth={3} aria-hidden="true" />
                                    ) : current ? (
                                        <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                                    ) : (
                                        idx + 1
                                    )}
                                </span>
                                <span>{label}</span>
                            </li>
                        );
                    })}
                </ul>
            </div>
        </div>
    );
}
