import { useMemo, useState } from 'react';
import { Award, Check, ChefHat, Loader2, Search, Sparkles, Wand2, X } from 'lucide-react';
import {
    CambusaPlan,
    MealCourseRole,
    MealSlotConfig,
    RecipeDefinition,
    ShoppingSummary,
} from '@/lib/cambusa/types';
import { formatEuroCents } from '@/lib/cambusa/ingredients';
import {
    COURSE_ROLE_META,
    COURSE_ROLE_ORDER,
    getCompatibleAlternativesForRole,
} from '@/lib/cambusa/planner';
import {
    calculateShoppingDiff,
    calculateShoppingSummary,
    GroupPriceMemoryItem,
} from '@/lib/cambusa/shopping';
import {
    AiCourseSuggestionResult,
    requestCambusaCourseSuggestion,
} from '@/lib/cambusa/aiAdvisor';
import { DishIllustration } from './DishIllustration';
import { cn } from '@/lib/utils';

interface PortataPickerModalProps {
    plan: CambusaPlan;
    summary: ShoppingSummary;
    slot: MealSlotConfig;
    slotLabel: string;
    unitId: string;
    initialRole: MealCourseRole;
    mode: 'add' | 'replace';
    courseIdx?: number;
    currentRecipeId?: string;
    customRecipes: RecipeDefinition[];
    priceMemory: GroupPriceMemoryItem[];
    allowRemoteAi?: boolean;
    onPreviewNextAssignments: (
        role: MealCourseRole,
        recipe: RecipeDefinition
    ) => CambusaPlan['configurazione']['menuAssignments'];
    onConfirmRecipe: (role: MealCourseRole, recipe: RecipeDefinition) => Promise<void>;
    onOpenSpecialitaOrCustom: (mode: 'gruppo' | 'specialita') => void;
    onClose: () => void;
}

/**
 * Modale unificata per aggiungere o cambiare una singola portata (Primo, Secondo,
 * Contorno, Frutta e verdura, Dolce):
 * 1) Consigli preimpostati Orme compatibili con cucina e allergeni
 * 2) Generazione consiglio AI (Akela Cucina) con richiesta libera opzionale
 * 3) Ricetta personalizzata o Specialità Cuoco
 */
export function PortataPickerModal({
    plan,
    summary,
    slot,
    slotLabel,
    unitId,
    initialRole,
    mode,
    currentRecipeId,
    customRecipes,
    priceMemory,
    allowRemoteAi = true,
    onPreviewNextAssignments,
    onConfirmRecipe,
    onOpenSpecialitaOrCustom,
    onClose,
}: PortataPickerModalProps) {
    const [selectedRole, setSelectedRole] = useState<MealCourseRole>(initialRole);
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedCandidate, setSelectedCandidate] = useState<RecipeDefinition | null>(null);
    const [aiHint, setAiHint] = useState('');
    const [aiLoading, setAiLoading] = useState(false);
    const [aiResult, setAiResult] = useState<AiCourseSuggestionResult | null>(null);
    const [aiError, setAiError] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);

    const presetCandidates = useMemo(() => {
        const list = getCompatibleAlternativesForRole(
            plan,
            slot.id,
            unitId,
            selectedRole,
            customRecipes,
            mode === 'replace' ? currentRecipeId : undefined
        );
        const q = searchQuery.trim().toLowerCase();
        const filtered = q
            ? list.filter(
                  (c) =>
                      c.recipe.nome.toLowerCase().includes(q) ||
                      c.recipe.descrizioneBreve.toLowerCase().includes(q)
              )
            : list;
        return filtered.slice(0, q ? 14 : 6);
    }, [plan, slot.id, unitId, selectedRole, customRecipes, mode, currentRecipeId, searchQuery]);

    const diffPreview = useMemo(() => {
        if (!selectedCandidate) return null;
        const nextAssignments = onPreviewNextAssignments(selectedRole, selectedCandidate);
        const simulatedPlan: CambusaPlan = {
            ...plan,
            configurazione: { ...plan.configurazione, menuAssignments: nextAssignments },
        };
        const afterSummary = calculateShoppingSummary(
            simulatedPlan,
            [...customRecipes, selectedCandidate],
            priceMemory
        );
        const diff = calculateShoppingDiff(summary, afterSummary);
        return {
            recipe: selectedCandidate,
            afterTotal: afterSummary.totalePrevistoCentesimi,
            diff,
        };
    }, [selectedCandidate, selectedRole, onPreviewNextAssignments, plan, customRecipes, priceMemory, summary]);

    const handleAskAi = async () => {
        setAiLoading(true);
        setAiError(null);
        try {
            const res = await requestCambusaCourseSuggestion({
                plan,
                slot,
                unitId,
                courseRole: selectedRole,
                userHint: aiHint,
                customRecipes,
                allowRemoteAi,
            });
            if (!res) {
                setAiError('Nessuna proposta compatibile con tutti i vincoli di cucina e allergeni per questa portata.');
                return;
            }
            setAiResult(res);
            setSelectedCandidate(res.recipe);
        } catch {
            setAiError('Impossibile generare il consiglio al momento. Scegli un consiglio preimpostato sotto.');
        } finally {
            setAiLoading(false);
        }
    };

    const handleConfirm = async () => {
        if (!selectedCandidate) return;
        setSubmitting(true);
        try {
            await onConfirmRecipe(selectedRole, selectedCandidate);
            onClose();
        } finally {
            setSubmitting(false);
        }
    };

    const roleMeta = COURSE_ROLE_META[selectedRole];

    return (
        <div
            className="fixed inset-0 z-[100] bg-black/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="portata-picker-title"
        >
            <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-3xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <p className="text-[11px] font-extrabold uppercase tracking-wide text-scout-green-dark dark:text-emerald-300">
                            {slotLabel}
                        </p>
                        <h2 id="portata-picker-title" className="text-lg sm:text-xl font-black text-gray-900 dark:text-white">
                            {mode === 'add' ? `Aggiungi ${roleMeta.label.toLowerCase()}` : `Cambia ${roleMeta.label.toLowerCase()}`}
                        </h2>
                        <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5">
                            Scegli la portata, segui un consiglio preimpostato oppure genera un consiglio con l&apos;AI.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Chiudi selettore portata"
                        className="min-w-[44px] min-h-[44px] rounded-xl border border-gray-200 dark:border-gray-700 flex items-center justify-center hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer shrink-0"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* Selezione portata (Gestalt: vicinanza + similarità) */}
                <div className="flex flex-wrap gap-1.5">
                    {COURSE_ROLE_ORDER.map((role) => {
                        const meta = COURSE_ROLE_META[role];
                        const active = selectedRole === role;
                        return (
                            <button
                                key={role}
                                type="button"
                                onClick={() => {
                                    setSelectedRole(role);
                                    setSelectedCandidate(null);
                                    setAiResult(null);
                                    setAiError(null);
                                }}
                                aria-pressed={active}
                                className={cn(
                                    'min-h-[40px] px-3 rounded-xl text-xs font-extrabold border transition-colors cursor-pointer',
                                    active
                                        ? 'bg-scout-green text-white border-scout-green shadow-2xs'
                                        : 'bg-gray-50 dark:bg-gray-900 text-gray-800 dark:text-gray-200 border-gray-200 dark:border-gray-700 hover:border-scout-green/60'
                                )}
                            >
                                {meta.shortLabel}
                            </button>
                        );
                    })}
                </div>

                {/* Regione 1: Genera consiglio con AI */}
                <div className="rounded-2xl border border-sky-200 dark:border-sky-800/80 bg-sky-50/60 dark:bg-sky-950/30 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-black text-sky-950 dark:text-sky-100 flex items-center gap-1.5">
                            <Wand2 size={15} className="text-sky-600 dark:text-sky-400" aria-hidden="true" />
                            <span>Genera un consiglio con l&apos;AI per {roleMeta.label.toLowerCase()}</span>
                        </p>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                        <input
                            type="text"
                            value={aiHint}
                            onChange={(e) => setAiHint(e.target.value)}
                            placeholder={`Es. "veloce senza forno", "con zucchine", "economico"... (opzionale)`}
                            className="flex-1 min-h-[44px] px-3 rounded-xl border border-sky-200 dark:border-sky-700 bg-white dark:bg-gray-900 text-xs sm:text-sm text-gray-900 dark:text-white"
                        />
                        <button
                            type="button"
                            disabled={aiLoading}
                            onClick={() => void handleAskAi()}
                            className="min-h-[44px] px-4 rounded-xl bg-sky-700 hover:bg-sky-800 disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                        >
                            {aiLoading ? (
                                <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                            ) : (
                                <Sparkles size={15} aria-hidden="true" />
                            )}
                            <span>{aiLoading ? 'Elaboro...' : 'Genera consiglio AI'}</span>
                        </button>
                    </div>

                    {aiError && (
                        <p className="text-xs font-bold text-amber-800 dark:text-amber-200">{aiError}</p>
                    )}

                    {aiResult && (
                        <button
                            type="button"
                            onClick={() => setSelectedCandidate(aiResult.recipe)}
                            className={cn(
                                'w-full text-left rounded-2xl border p-3 bg-white dark:bg-gray-900 flex items-start gap-3 transition-colors cursor-pointer',
                                selectedCandidate?.id === aiResult.recipe.id
                                    ? 'border-scout-green ring-2 ring-scout-green/30'
                                    : 'border-sky-200 dark:border-sky-800'
                            )}
                        >
                            <DishIllustration type={aiResult.recipe.svgMotif} size="sm" />
                            <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="px-2 py-0.5 rounded-md bg-sky-100 text-sky-900 dark:bg-sky-900/70 dark:text-sky-100 text-[10px] font-black">
                                        {aiResult.source === 'ai' ? 'Akela AI' : 'Consiglio Smart Orme'}
                                    </span>
                                    <span className="text-[11px] font-bold text-gray-500">
                                        {aiResult.recipe.tempoPrepMin + aiResult.recipe.tempoCotturaMin} min
                                    </span>
                                </div>
                                <p className="text-sm font-black text-gray-900 dark:text-white">
                                    {aiResult.recipe.nome}
                                </p>
                                <p className="text-[11px] text-gray-600 dark:text-gray-300">
                                    {aiResult.note}
                                </p>
                            </div>
                        </button>
                    )}
                </div>

                {/* Regione 2: Consigli preimpostati Orme */}
                <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-extrabold text-gray-800 dark:text-gray-200">
                            Consigli preimpostati per {roleMeta.label.toLowerCase()}
                        </p>
                        <div className="flex gap-1.5">
                            <button
                                type="button"
                                onClick={() => onOpenSpecialitaOrCustom('specialita')}
                                className="min-h-[36px] px-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                            >
                                <Award size={13} aria-hidden="true" />
                                <span>Specialità Cuoco</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => onOpenSpecialitaOrCustom('gruppo')}
                                className="min-h-[36px] px-2.5 rounded-xl border border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                                <ChefHat size={13} aria-hidden="true" />
                                <span>Ricetta libera</span>
                            </button>
                        </div>
                    </div>

                    <div className="relative">
                        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden="true" />
                        <input
                            type="search"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder={`Cerca tra le proposte di ${roleMeta.shortLabel.toLowerCase()}...`}
                            className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs sm:text-sm"
                        />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {presetCandidates.map((cand) => {
                            const active = selectedCandidate?.id === cand.recipe.id;
                            return (
                                <button
                                    key={cand.recipe.id}
                                    type="button"
                                    onClick={() => setSelectedCandidate(cand.recipe)}
                                    className={cn(
                                        'text-left p-2.5 rounded-2xl border flex items-center gap-2.5 transition-colors cursor-pointer min-h-[64px]',
                                        active
                                            ? 'border-scout-green bg-emerald-50/70 dark:bg-emerald-950/40 ring-1 ring-scout-green'
                                            : 'border-gray-200 dark:border-gray-700 bg-gray-50/60 dark:bg-gray-900/40 hover:border-scout-green/60'
                                    )}
                                >
                                    <DishIllustration type={cand.recipe.svgMotif} size="sm" />
                                    <div className="min-w-0 flex-1">
                                        <p className="text-xs sm:text-sm font-extrabold text-gray-900 dark:text-white truncate">
                                            {cand.recipe.nome}
                                        </p>
                                        <p className="text-[11px] text-gray-600 dark:text-gray-300 truncate">
                                            {cand.recipe.tempoPrepMin + cand.recipe.tempoCotturaMin} min · {cand.reasonText}
                                        </p>
                                    </div>
                                </button>
                            );
                        })}
                        {presetCandidates.length === 0 && (
                            <p className="text-xs text-gray-500 col-span-2 py-2">
                                Nessuna ricetta preimpostata trovata per questa combinazione di cucina/vincoli. Usa «Genera consiglio AI» o «Ricetta libera».
                            </p>
                        )}
                    </div>
                </div>

                {/* Anteprima impatto spesa e conferma */}
                {diffPreview && (
                    <div className="rounded-2xl bg-[#FAF8F4] dark:bg-gray-900/80 border border-emerald-200 dark:border-emerald-800 p-4 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-black text-gray-900 dark:text-white">
                                {mode === 'add' ? 'Aggiungi' : 'Scegli'}: «{diffPreview.recipe.nome}»
                            </p>
                            <span className="text-xs font-black text-scout-green-dark dark:text-emerald-300">
                                Spesa prevista: {formatEuroCents(diffPreview.afterTotal)} (
                                {diffPreview.diff.deltaTotaleCentesimi >= 0 ? '+' : ''}
                                {formatEuroCents(diffPreview.diff.deltaTotaleCentesimi)})
                            </span>
                        </div>
                        {diffPreview.diff.changedLines.length > 0 && (
                            <ul className="text-[11px] text-gray-700 dark:text-gray-300 space-y-0.5">
                                {diffPreview.diff.changedLines.slice(0, 5).map((line) => (
                                    <li key={line.chiaveRiga}>
                                        • {line.nome}:{' '}
                                        {line.deltaConfezioni >= 0 ? `+${line.deltaConfezioni}` : line.deltaConfezioni} conf.
                                    </li>
                                ))}
                            </ul>
                        )}
                        <div className="flex justify-end gap-2 pt-1">
                            <button
                                type="button"
                                onClick={onClose}
                                className="min-h-[44px] px-4 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold cursor-pointer"
                            >
                                Annulla
                            </button>
                            <button
                                type="button"
                                disabled={submitting}
                                onClick={() => void handleConfirm()}
                                className="min-h-[44px] px-5 rounded-xl bg-scout-green hover:bg-scout-green-dark disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                                <Check size={15} />
                                <span>{submitting ? 'Salvataggio...' : mode === 'add' ? 'Aggiungi portata' : 'Conferma portata'}</span>
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
