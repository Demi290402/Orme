import { formatEuroCents } from '@/lib/cambusa/ingredients';
import { cn } from '@/lib/utils';

interface BudgetBagSliderProps {
    budgetCentesimi: number | null;
    budgetModalita: 'totale' | 'per_persona';
    budgetInput: string;
    personeRiferimento: number;
    giorniCount: number;
    pastiGestitiCount: number;
    onBudgetInputChange: (nextInput: string, parsedCents: number | null) => void;
    onBudgetModalitaChange: (mode: 'totale' | 'per_persona') => void;
}

/**
 * Selettore budget vivo con la mascotte Cambusa Orme:
 * reagisce in tempo reale allo slider calcolando quota a persona, al giorno e per pasto.
 */
export function BudgetBagSlider({
    budgetCentesimi,
    budgetModalita,
    budgetInput,
    personeRiferimento,
    giorniCount,
    pastiGestitiCount,
    onBudgetInputChange,
    onBudgetModalitaChange,
}: BudgetBagSliderProps) {
    const safePeople = Math.max(1, personeRiferimento);
    const safeDays = Math.max(1, giorniCount);
    const safeMeals = Math.max(1, pastiGestitiCount);

    const sliderMaxEuro = budgetModalita === 'per_persona' ? 60 : Math.max(300, safePeople * 30);
    const sliderStepEuro = budgetModalita === 'per_persona' ? 1 : 10;
    const currentEuro = budgetCentesimi !== null ? Math.round(budgetCentesimi / 100) : 0;

    const totalBudgetCents =
        budgetCentesimi === null
            ? null
            : budgetModalita === 'per_persona'
            ? budgetCentesimi * safePeople
            : budgetCentesimi;

    const perPersonCents = totalBudgetCents !== null ? Math.round(totalBudgetCents / safePeople) : null;
    const perDayCents = totalBudgetCents !== null ? Math.round(totalBudgetCents / safeDays) : null;
    const perMealPersonCents =
        totalBudgetCents !== null ? Math.round(totalBudgetCents / (safePeople * safeMeals)) : null;

    const fillRatio =
        budgetCentesimi === null || budgetCentesimi === 0
            ? 0.25
            : Math.min(1, Math.max(0.2, currentEuro / sliderMaxEuro));

    const toneLabel =
        totalBudgetCents === null
            ? 'Budget aperto: cerchiamo il miglior equilibrio tra gusto e spesa'
            : perMealPersonCents !== null && perMealPersonCents <= 220
            ? 'Zaino leggero ed essenziale: privilegiamo ingredienti economici'
            : perMealPersonCents !== null && perMealPersonCents <= 420
            ? 'Equilibrio perfetto per un campo scout sano e variato'
            : 'Budget generoso: spazio anche a proposte fresche e sfiziose';

    const handleSlider = (euroVal: number) => {
        if (euroVal <= 0) {
            onBudgetInputChange('', null);
            return;
        }
        onBudgetInputChange(String(euroVal), euroVal * 100);
    };

    return (
        <div className="rounded-3xl border border-emerald-200 dark:border-emerald-900/60 bg-[#FAF8F4] dark:bg-gray-900/50 p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                {/* Mascotte sacca reagente */}
                <div className="flex items-center gap-3 shrink-0 mx-auto sm:mx-0">
                    <div
                        className="relative w-24 h-24 rounded-3xl bg-white border border-amber-200/80 shadow-sm p-1.5 flex items-center justify-center transition-transform duration-300"
                        style={{
                            transform: `scale(${0.92 + fillRatio * 0.14})`,
                        }}
                    >
                        <img
                            src="/images/cambusa/mascot-sacca.jpg"
                            alt="Mascotte sacca della cambusa"
                            className="w-full h-full object-contain rounded-2xl cambusa-bag-bob"
                        />
                    </div>
                </div>

                <div className="flex-1 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <h3 className="text-sm font-black text-gray-900 dark:text-white">
                                Quanto vuoi dedicare alla spesa?
                            </h3>
                            <p className="text-xs text-gray-600 dark:text-gray-300">{toneLabel}</p>
                        </div>

                        <div className="inline-flex rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-1">
                            {(
                                [
                                    { id: 'totale', label: 'Totale uscita' },
                                    { id: 'per_persona', label: 'A persona' },
                                ] as const
                            ).map((mode) => (
                                <button
                                    key={mode.id}
                                    type="button"
                                    onClick={() => onBudgetModalitaChange(mode.id)}
                                    aria-pressed={budgetModalita === mode.id}
                                    className={cn(
                                        'min-h-[36px] px-3 rounded-lg text-xs font-extrabold cursor-pointer transition-colors',
                                        budgetModalita === mode.id
                                            ? 'bg-scout-green text-white'
                                            : 'text-gray-700 dark:text-gray-200'
                                    )}
                                >
                                    {mode.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Slider tattile */}
                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-3">
                            <input
                                type="range"
                                min={0}
                                max={sliderMaxEuro}
                                step={sliderStepEuro}
                                value={Math.min(sliderMaxEuro, currentEuro)}
                                onChange={(e) => handleSlider(Number(e.target.value))}
                                aria-label="Cursore budget spesa in euro"
                                className="flex-1 h-2.5 accent-scout-green cursor-pointer"
                            />
                            <div className="flex items-center gap-1 shrink-0">
                                <input
                                    type="text"
                                    inputMode="decimal"
                                    aria-label="Budget previsto in euro"
                                    value={budgetInput}
                                    onChange={(e) => {
                                        const val = e.target.value;
                                        const parsed = Number(val.replace(',', '.'));
                                        onBudgetInputChange(
                                            val,
                                            !val.trim() || !Number.isFinite(parsed) || parsed <= 0
                                                ? null
                                                : Math.round(parsed * 100)
                                        );
                                    }}
                                    placeholder="Libero"
                                    className="w-24 min-h-[44px] px-2.5 text-center rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm font-black text-gray-900 dark:text-white"
                                />
                                <span className="text-xs font-black text-gray-700 dark:text-gray-200">€</span>
                            </div>
                        </div>
                        <div className="flex justify-between text-[11px] font-semibold text-gray-500 dark:text-gray-400">
                            <span>Libero</span>
                            <span>{Math.round(sliderMaxEuro / 2)} €</span>
                            <span>{sliderMaxEuro} €+</span>
                        </div>
                    </div>
                </div>
            </div>

            {/* Ripartizione per periodo / testa */}
            {totalBudgetCents !== null && (
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-amber-200/60 dark:border-gray-700">
                    <div className="rounded-2xl bg-white dark:bg-gray-800 px-3 py-2 border border-gray-200/70 dark:border-gray-700">
                        <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                            Totale stimato
                        </p>
                        <p className="text-sm font-black text-scout-green-dark dark:text-emerald-300">
                            {formatEuroCents(totalBudgetCents)}
                        </p>
                    </div>
                    <div className="rounded-2xl bg-white dark:bg-gray-800 px-3 py-2 border border-gray-200/70 dark:border-gray-700">
                        <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                            Quota a testa
                        </p>
                        <p className="text-sm font-black text-gray-900 dark:text-white">
                            {perPersonCents !== null ? formatEuroCents(perPersonCents) : '—'}
                        </p>
                    </div>
                    <div className="rounded-2xl bg-white dark:bg-gray-800 px-3 py-2 border border-gray-200/70 dark:border-gray-700">
                        <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                            Media al giorno
                        </p>
                        <p className="text-sm font-black text-gray-900 dark:text-white">
                            {perDayCents !== null ? formatEuroCents(perDayCents) : '—'}
                        </p>
                    </div>
                </div>
            )}
        </div>
    );
}
