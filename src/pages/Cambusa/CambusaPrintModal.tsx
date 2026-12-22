import { useState } from 'react';
import { X, Copy, Printer, Share2, Check } from 'lucide-react';
import { CambusaPlan, RecipeDefinition, ShoppingSummary } from '@/lib/cambusa/types';
import { getCookingUnits } from '@/lib/cambusa/attendance';
import { buildMinimizedShareText, ShareScope, triggerCambusaPrint } from '@/lib/cambusa/exportPrint';
import { cn } from '@/lib/utils';

interface CambusaPrintModalProps {
    plan: CambusaPlan;
    summary: ShoppingSummary;
    customRecipes: RecipeDefinition[];
    callerPermesso: 'creatore' | 'gestore' | 'solo_spesa';
    initialScope?: ShareScope;
    initialUnitId?: string;
    onClose: () => void;
    onSelectPrintContent?: (scope: ShareScope, unitId?: string) => void;
}

export function CambusaPrintModal({
    plan,
    summary,
    customRecipes,
    callerPermesso,
    initialScope,
    initialUnitId,
    onClose,
    onSelectPrintContent,
}: CambusaPrintModalProps) {
    const isOnlyShop = callerPermesso === 'solo_spesa';
    const units = getCookingUnits(plan.branca, plan.configurazione);
    const defaultScope: ShareScope = isOnlyShop
        ? 'lista_spesa'
        : initialScope ||
          (plan.branca === 'R/S' ? 'distinta_rs' : plan.branca === 'E/G' && units.length > 0 ? 'squadriglia_eg' : 'lista_spesa');

    const [scope, setScope] = useState<ShareScope>(defaultScope);
    const [unitId, setUnitId] = useState<string>(initialUnitId || units[0]?.unitId || '');
    const [copied, setCopied] = useState(false);

    const output = buildMinimizedShareText({
        plan,
        summary,
        scope,
        unitId: scope === 'squadriglia_eg' ? unitId : undefined,
        customRecipes,
    });

    const scopes: Array<{ id: ShareScope; label: string }> = isOnlyShop
        ? [{ id: 'lista_spesa', label: 'Lista della spesa' }]
        : [
              { id: 'lista_spesa', label: 'Lista spesa per reparti' },
              { id: 'menu_riepilogo', label: 'Riepilogo menu' },
              ...(plan.branca === 'L/C' ? [{ id: 'cucina_lc' as ShareScope, label: 'Scheda cucina L/C' }] : []),
              ...(plan.branca === 'E/G' && units.length > 0
                  ? [{ id: 'squadriglia_eg' as ShareScope, label: 'Distinta singola squadriglia' }]
                  : []),
              ...(plan.branca === 'R/S' ? [{ id: 'distinta_rs' as ShareScope, label: 'Distinta pesi route' }] : []),
          ];

    const handleCopy = async () => {
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(`${output.title}\n\n${output.text}`);
            } else {
                const ta = document.createElement('textarea');
                ta.value = `${output.title}\n\n${output.text}`;
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                document.body.removeChild(ta);
            }
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch {
            // ignore clipboard failure
        }
    };

    const handleShare = async () => {
        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
            try {
                await navigator.share({
                    title: output.title,
                    text: output.text,
                });
                return;
            } catch {
                // fallback to copy
            }
        }
        await handleCopy();
    };

    return (
        <div
            className="fixed inset-0 z-[100] bg-black/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 no-print"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cambusa-print-modal-title"
        >
            <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-3xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <h2 id="cambusa-print-modal-title" className="text-xl font-black text-gray-900 dark:text-white">
                            Stampa e condivisione controllata
                        </h2>
                        <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5">
                            Testo e foglio A4 privi di nomi di ragazzi, diagnosi o note sanitarie personali.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="min-w-[44px] min-h-[44px] rounded-xl border border-gray-200 dark:border-gray-700 flex items-center justify-center hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer"
                        aria-label="Chiudi finestra stampa"
                    >
                        <X size={18} />
                    </button>
                </div>

                <div className="flex flex-wrap gap-2">
                    {scopes.map((sc) => (
                        <button
                            key={sc.id}
                            type="button"
                            onClick={() => {
                                setScope(sc.id);
                                onSelectPrintContent?.(sc.id, sc.id === 'squadriglia_eg' ? unitId : undefined);
                            }}
                            aria-pressed={scope === sc.id}
                            className={cn(
                                'min-h-[44px] px-3.5 rounded-xl text-xs font-bold border cursor-pointer',
                                scope === sc.id
                                    ? 'bg-scout-green text-white border-scout-green'
                                    : 'bg-gray-50 dark:bg-gray-900 text-gray-800 dark:text-gray-200 border-gray-200 dark:border-gray-700'
                            )}
                        >
                            {sc.label}
                        </button>
                    ))}
                </div>

                {scope === 'squadriglia_eg' && units.length > 0 && (
                    <label className="block space-y-1">
                        <span className="text-xs font-bold text-gray-700 dark:text-gray-200">
                            Seleziona una sola squadriglia (vista isolata)
                        </span>
                        <select
                            value={unitId}
                            onChange={(e) => {
                                setUnitId(e.target.value);
                                onSelectPrintContent?.('squadriglia_eg', e.target.value);
                            }}
                            className="w-full min-h-[44px] px-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm font-bold"
                        >
                            {units.map((u) => (
                                <option key={u.unitId} value={u.unitId}>
                                    {u.unitName} ({u.baseCount} persone)
                                </option>
                            ))}
                        </select>
                    </label>
                )}

                {output.limitedNotice && (
                    <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3.5 py-2.5 text-xs font-bold text-amber-900 dark:text-amber-200">
                        {output.limitedNotice}
                    </div>
                )}

                <pre className="rounded-2xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 p-4 text-xs font-mono text-gray-800 dark:text-gray-200 whitespace-pre-wrap max-h-72 overflow-y-auto">
                    {output.text}
                </pre>

                <div className="flex flex-wrap justify-end gap-2 pt-2">
                    <button
                        type="button"
                        onClick={() => void handleCopy()}
                        className="min-h-[44px] px-4 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                        {copied ? <Check size={15} className="text-scout-green" /> : <Copy size={15} />}
                        <span>{copied ? 'Copiato!' : 'Copia testo'}</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => void handleShare()}
                        className="min-h-[44px] px-4 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                        <Share2 size={15} />
                        <span>Condividi</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            onSelectPrintContent?.(scope, scope === 'squadriglia_eg' ? unitId : undefined);
                            setTimeout(() => triggerCambusaPrint(), 80);
                        }}
                        className="min-h-[44px] px-5 rounded-xl bg-scout-green hover:bg-scout-green-dark text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                        <Printer size={15} />
                        <span>Stampa A4</span>
                    </button>
                </div>
            </div>
        </div>
    );
}
