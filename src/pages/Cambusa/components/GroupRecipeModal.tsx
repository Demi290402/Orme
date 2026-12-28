import { useState, useMemo, useRef, FormEvent, KeyboardEvent } from 'react';
import { X, Plus, Trash2, ChefHat, Award, Sparkles, Check, Pencil } from 'lucide-react';
import { getIngredientById } from '@/lib/cambusa/ingredients';
import {
    RecipeInputUnit,
    resolveFreeTextIngredient,
    suggestCatalogIngredients,
} from '@/lib/cambusa/ingredientMatcher';
import { SPECIALITA_CUOCO_TEMPLATES, SpecialitaCuocoTemplate } from '@/lib/cambusa/activities';
import {
    CookingMethod,
    Department,
    IngredientCatalogItem,
    KitchenEquipmentId,
    MealType,
    RecipeCategory,
    RecipeDefinition,
    RecipeIngredient,
} from '@/lib/cambusa/types';
import { cn } from '@/lib/utils';

export interface AssignableMealSlotOption {
    slotId: string;
    date: string;
    meal: MealType;
    label: string;
}

interface GroupRecipeModalProps {
    mode?: 'gruppo' | 'specialita';
    initialRecipe?: RecipeDefinition;
    availableSlots?: AssignableMealSlotOption[];
    defaultSlotId?: string;
    onClose: () => void;
    onSave: (recipe: RecipeDefinition, assignedSlotId?: string) => Promise<void> | void;
}

const MEAL_OPTIONS: Array<{ id: MealType; label: string }> = [
    { id: 'colazione', label: 'Colazione' },
    { id: 'spuntino', label: 'Spuntino' },
    { id: 'pranzo', label: 'Pranzo' },
    { id: 'merenda', label: 'Merenda' },
    { id: 'cena', label: 'Cena' },
];

const CATEGORY_OPTIONS: Array<{ id: RecipeCategory; label: string }> = [
    { id: 'colazione', label: 'Colazione' },
    { id: 'spuntino', label: 'Spuntino / Merenda' },
    { id: 'pranzo_al_sacco', label: 'Pranzo al sacco' },
    { id: 'primo', label: 'Primo' },
    { id: 'secondo', label: 'Secondo' },
    { id: 'piatto_unico', label: 'Piatto unico' },
    { id: 'contorno', label: 'Contorno' },
    { id: 'frutta', label: 'Frutta' },
    { id: 'dolce', label: 'Dolce' },
];

const COOKING_OPTIONS: Array<{ id: CookingMethod; label: string }> = [
    { id: 'nessuna', label: 'Nessuna cottura' },
    { id: 'fornellino', label: 'Fornellino singolo' },
    { id: 'un_fuoco', label: 'Un fuoco / padella' },
    { id: 'due_fuochi', label: 'Due fuochi' },
    { id: 'forno', label: 'Forno' },
];

const EXTRA_APPLIANCE_OPTIONS: Array<{ id: KitchenEquipmentId; label: string }> = [
    { id: 'piastra_griglia', label: 'Piastra / Griglia' },
    { id: 'friggitrice', label: 'Friggitrice' },
    { id: 'microonde', label: 'Microonde' },
    { id: 'frullatore', label: 'Frullatore / Mixer' },
    { id: 'congelatore', label: 'Freezer' },
];

const FOOD_DEPARTMENTS: Department[] = [
    'Dispensa',
    'Ortofrutta',
    'Banco fresco',
    'Frigo e latticini',
    'Pane e forno',
    'Bevande',
];

function normalizeIngredientsToSinglePortion(
    list: RecipeIngredient[],
    basePortions: number
): RecipeIngredient[] {
    const divisor = Math.max(1, Number(basePortions) || 1);
    return list.map((ing) => {
        if (ing.unita === 'qb' || ing.quantitaPerResa === null) {
            return { ...ing, quantitaPerResa: null, unita: 'qb' };
        }
        let qty = ing.quantitaPerResa;
        let unit = ing.unita;
        if (unit === 'kg') {
            qty *= 1000;
            unit = 'g';
        } else if (unit === 'l') {
            qty *= 1000;
            unit = 'ml';
        }
        const perPerson = Math.round((qty / divisor) * 100) / 100;
        return {
            ...ing,
            quantitaPerResa: Math.max(0.01, perPerson),
            unita: unit || 'g',
        };
    });
}

function formatPerPersonDose(ing: RecipeIngredient): string {
    if (ing.unita === 'qb' || ing.quantitaPerResa === null) {
        return 'q.b.';
    }
    const val = ing.quantitaPerResa.toLocaleString('it-IT', { maximumFractionDigits: 2 });
    return `${val} ${ing.unita || 'g'} / persona`;
}

export function GroupRecipeModal({
    mode = 'gruppo',
    initialRecipe,
    availableSlots = [],
    defaultSlotId,
    onClose,
    onSave,
}: GroupRecipeModalProps) {
    const isSpecialita = mode === 'specialita' || Boolean(initialRecipe?.isSpecialitaCuoco);

    const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null);
    const [assignedSlotId, setAssignedSlotId] = useState<string>(
        defaultSlotId || availableSlots[0]?.slotId || ''
    );
    const [nome, setNome] = useState(initialRecipe?.nome || '');
    const [propostoDa, setPropostoDa] = useState(initialRecipe?.propostoDa || '');
    const [categoria, setCategoria] = useState<RecipeCategory>(
        initialRecipe?.categoria || (isSpecialita ? 'colazione' : 'primo')
    );
    const [momentiAdatti, setMomentiAdatti] = useState<MealType[]>(
        initialRecipe?.momentiAdatti || (isSpecialita ? ['colazione', 'merenda'] : ['pranzo', 'cena'])
    );
    const [tempoTotaleMin, setTempoTotaleMin] = useState<number>(
        initialRecipe ? Math.max(5, initialRecipe.tempoPrepMin + initialRecipe.tempoCotturaMin) : 30
    );
    const [cottura, setCottura] = useState<CookingMethod>(initialRecipe?.cottura || 'un_fuoco');
    const [extraAppliances, setExtraAppliances] = useState<KitchenEquipmentId[]>(
        initialRecipe?.attrezziRichiesti?.filter((eq) =>
            EXTRA_APPLIANCE_OPTIONS.some((opt) => opt.id === eq)
        ) || []
    );
    const [trasportabile, setTrasportabile] = useState(initialRecipe?.trasportabile ?? false);
    const [conservazione, setConservazione] = useState<'ambiente' | 'fresco_breve' | 'frigo'>(
        initialRecipe?.conservazione || 'ambiente'
    );
    const [richiedeAcquaPotabile, setRichiedeAcquaPotabile] = useState(
        initialRecipe?.richiedeAcquaPotabile ?? false
    );

    const [ingredienti, setIngredienti] = useState<RecipeIngredient[]>(() =>
        initialRecipe?.ingredienti && initialRecipe.ingredienti.length > 0
            ? normalizeIngredientsToSinglePortion(
                  initialRecipe.ingredienti,
                  initialRecipe.resaBasePorzioni || 1
              )
            : []
    );

    // Riga di inserimento rapido "scrivi testo + dose + Invio -> aggiunge alla lista sotto"
    const [draftName, setDraftName] = useState('');
    const [draftQty, setDraftQty] = useState('');
    const [draftUnit, setDraftUnit] = useState<RecipeInputUnit>('g');
    const [draftError, setDraftError] = useState<string | null>(null);

    const nameInputRef = useRef<HTMLInputElement | null>(null);
    const qtyInputRef = useRef<HTMLInputElement | null>(null);

    const [passaggiText, setPassaggiText] = useState(
        initialRecipe?.passaggi?.join('\n') || 'Prepara gli ingredienti.\nCuoci e servi caldo.'
    );
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const suggestions = useMemo(() => suggestCatalogIngredients(draftName, 4), [draftName]);

    const applyTemplate = (tpl: SpecialitaCuocoTemplate) => {
        setActiveTemplateId(tpl.id);
        setNome(tpl.nomeDefault);
        setCategoria(tpl.categoria);
        setMomentiAdatti(tpl.momentiAdatti);
        setCottura(tpl.cottura);
        setConservazione(tpl.conservazione);
        setTempoTotaleMin(Math.max(5, tpl.tempoPrepMin + tpl.tempoCotturaMin));
        setExtraAppliances(
            tpl.attrezziRichiesti.filter((eq) => EXTRA_APPLIANCE_OPTIONS.some((opt) => opt.id === eq))
        );
        setIngredienti(
            normalizeIngredientsToSinglePortion(tpl.ingredienti, tpl.resaBasePorzioni || 10)
        );
        setPassaggiText(tpl.passaggi.join('\n'));
        setDraftName('');
        setDraftQty('');
        setDraftError(null);
    };

    const toggleMeal = (m: MealType) => {
        setMomentiAdatti((prev) =>
            prev.includes(m) ? (prev.length > 1 ? prev.filter((x) => x !== m) : prev) : [...prev, m]
        );
    };

    const toggleExtraAppliance = (eq: KitchenEquipmentId) => {
        setExtraAppliances((prev) =>
            prev.includes(eq) ? prev.filter((x) => x !== eq) : [...prev, eq]
        );
    };

    const parseDraftQuantity = (): number | null => {
        if (draftUnit === 'qb') return null;
        const normalized = draftQty.trim().replace(',', '.');
        if (!normalized) return null;
        const parsed = Number(normalized);
        if (!Number.isFinite(parsed) || parsed <= 0) return null;
        return parsed;
    };

    const commitDraftIngredient = (focusBack = true): RecipeIngredient | null => {
        const cleanName = draftName.trim();
        if (!cleanName) {
            setDraftError('Scrivi il nome dell’ingrediente.');
            nameInputRef.current?.focus();
            return null;
        }
        const parsedQty = parseDraftQuantity();
        if (draftUnit !== 'qb' && parsedQty === null) {
            setDraftError('Inserisci la dose per 1 persona (oppure scegli «q.b.»).');
            qtyInputRef.current?.focus();
            return null;
        }

        const resolved = resolveFreeTextIngredient({
            rawText: cleanName,
            qty: parsedQty,
            unit: draftUnit,
        });

        setIngredienti((prev) => [...prev, resolved.ingredient]);
        setDraftName('');
        setDraftQty('');
        setDraftError(null);
        setError(null);

        if (focusBack) {
            window.requestAnimationFrame(() => {
                nameInputRef.current?.focus();
            });
        }
        return resolved.ingredient;
    };

    const handleDraftKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            commitDraftIngredient(true);
        }
    };

    const handlePickSuggestion = (cat: IngredientCatalogItem) => {
        setDraftName(cat.nome);
        if (draftUnit !== 'qb') {
            setDraftUnit(cat.unitaBase);
        }
        setDraftError(null);
        window.requestAnimationFrame(() => {
            if (draftUnit === 'qb') {
                nameInputRef.current?.focus();
            } else {
                qtyInputRef.current?.focus();
            }
        });
    };

    const handleEditExistingRow = (idx: number) => {
        const target = ingredienti[idx];
        if (!target) return;
        const cat = getIngredientById(target.ingredientId);
        setDraftName(target.nomeLibero || cat?.nome || target.ingredientId);
        const unit: RecipeInputUnit =
            target.unita === 'qb'
                ? 'qb'
                : target.unita === 'ml' || target.unita === 'l'
                ? 'ml'
                : target.unita === 'pz'
                ? 'pz'
                : 'g';
        setDraftUnit(unit);
        setDraftQty(
            unit === 'qb' || target.quantitaPerResa === null
                ? ''
                : String(target.quantitaPerResa).replace('.', ',')
        );
        setIngredienti((prev) => prev.filter((_, i) => i !== idx));
        setDraftError(null);
        window.requestAnimationFrame(() => {
            qtyInputRef.current?.focus();
        });
    };

    const handleChangeCustomDepartment = (idx: number, dept: Department) => {
        setIngredienti((prev) =>
            prev.map((row, i) => (i === idx ? { ...row, repartoLibero: dept } : row))
        );
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        if (!nome.trim()) {
            setError('Inserisci il nome della ricetta.');
            return;
        }

        // Se l'utente ha compilato la riga ingrediente ma non ha premuto "+ Aggiungi", la aggiungiamo noi
        let finalIngredients = [...ingredienti];
        if (draftName.trim()) {
            const parsedQty = parseDraftQuantity();
            if (draftUnit === 'qb' || parsedQty !== null) {
                const autoAdded = resolveFreeTextIngredient({
                    rawText: draftName.trim(),
                    qty: parsedQty,
                    unit: draftUnit,
                });
                finalIngredients = [...finalIngredients, autoAdded.ingredient];
                setIngredienti(finalIngredients);
                setDraftName('');
                setDraftQty('');
                setDraftError(null);
            } else {
                setError(
                    `Completa o cancella la dose per "${draftName.trim()}" prima di salvare (oppure seleziona q.b.).`
                );
                qtyInputRef.current?.focus();
                return;
            }
        }

        const validIngredients = finalIngredients.filter(
            (i) =>
                Boolean(i.ingredientId) &&
                (i.unita === 'qb' || (i.quantitaPerResa !== null && i.quantitaPerResa > 0))
        );
        if (validIngredients.length === 0) {
            setError('Aggiungi almeno un ingrediente (dose per 1 persona oppure q.b.).');
            nameInputRef.current?.focus();
            return;
        }

        setError(null);
        setSaving(true);
        try {
            const baseEquipment: KitchenEquipmentId[] =
                cottura === 'nessuna'
                    ? []
                    : cottura === 'fornellino'
                    ? ['fornello', 'pentola_grande']
                    : cottura === 'forno'
                    ? ['forno']
                    : ['fornello', 'padella'];
            const equipment = Array.from(new Set([...baseEquipment, ...extraAppliances]));

            const targetSlotObj = availableSlots.find((s) => s.slotId === assignedSlotId);
            const finalMeals =
                targetSlotObj && !momentiAdatti.includes(targetSlotObj.meal)
                    ? [...momentiAdatti, targetSlotObj.meal]
                    : momentiAdatti;

            const safeTotalMin = Math.max(5, Math.min(240, Math.round(Number(tempoTotaleMin) || 15)));
            const tempoPrepMin =
                cottura === 'nessuna' ? safeTotalMin : Math.max(3, Math.round(safeTotalMin * 0.4));
            const tempoCotturaMin =
                cottura === 'nessuna' ? 0 : Math.max(1, safeTotalMin - tempoPrepMin);

            const recipe: RecipeDefinition = {
                id: initialRecipe?.id || crypto.randomUUID(),
                version: (initialRecipe?.version || 0) + 1,
                nome: nome.trim(),
                descrizioneBreve:
                    initialRecipe?.descrizioneBreve ||
                    (isSpecialita
                        ? 'Ricetta proposta per specialità di cucina'
                        : 'Ricetta condivisa del gruppo scout'),
                categoria,
                momentiAdatti: finalMeals,
                // Tutte le dosi sono espresse sempre per singola porzione (1 persona)
                resaBasePorzioni: 1,
                ingredienti: validIngredients,
                passaggi: passaggiText
                    .split('\n')
                    .map((s) => s.trim())
                    .filter(Boolean),
                tempoPrepMin,
                tempoCotturaMin,
                maxPorzioniPerLotto: 45,
                cottura,
                unaPentola: cottura === 'fornellino' || cottura === 'un_fuoco',
                attrezziRichiesti: equipment,
                acquaPreparazioneMlPerPorzione: richiedeAcquaPotabile ? 250 : 0,
                trasportabile,
                conservazione,
                richiedeAcquaPotabile,
                svgMotif:
                    categoria === 'colazione'
                        ? 'colazione'
                        : categoria === 'spuntino' || categoria === 'dolce'
                        ? 'dolce'
                        : categoria === 'pranzo_al_sacco'
                        ? 'panino'
                        : categoria === 'contorno'
                        ? 'insalata'
                        : categoria === 'frutta'
                        ? 'frutta'
                        : 'pasta',
                isGroupRecipe: true,
                isSpecialitaCuoco: isSpecialita || undefined,
                propostoDa: isSpecialita && propostoDa.trim() ? propostoDa.trim() : undefined,
            };

            await onSave(recipe, assignedSlotId || undefined);
            onClose();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Impossibile salvare la ricetta.');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div
            className="fixed inset-0 z-[100] bg-black/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="group-recipe-modal-title"
        >
            <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-3xl shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-5">
                {/* Intestazione */}
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <div
                            className={cn(
                                'inline-flex items-center gap-1.5 text-xs font-extrabold',
                                isSpecialita
                                    ? 'text-amber-700 dark:text-amber-300'
                                    : 'text-scout-green-dark dark:text-emerald-300'
                            )}
                        >
                            {isSpecialita ? (
                                <Award size={15} aria-hidden="true" />
                            ) : (
                                <ChefHat size={15} aria-hidden="true" />
                            )}
                            <span>{isSpecialita ? 'Prova di Specialità Cuoco' : 'Ricetta del gruppo'}</span>
                        </div>
                        <h2
                            id="group-recipe-modal-title"
                            className="text-xl font-black text-gray-900 dark:text-white mt-0.5"
                        >
                            {isSpecialita
                                ? 'Inserisci ricetta proposta dai ragazzi'
                                : initialRecipe
                                ? 'Modifica ricetta del gruppo'
                                : 'Nuova ricetta del gruppo'}
                        </h2>
                        <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5">
                            Inserisci le dosi per <strong>1 singola persona</strong>: Orme moltiplicherà in automatico per tutti i presenti del pasto.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="min-w-[44px] min-h-[44px] rounded-xl border border-gray-200 dark:border-gray-700 flex items-center justify-center hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer shrink-0"
                        aria-label="Chiudi finestra ricetta"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* Modelli rapidi Specialità Cuoco */}
                {isSpecialita && (
                    <div className="rounded-2xl bg-[#FAF8F4] dark:bg-gray-900/60 border border-amber-200/80 dark:border-amber-800/50 p-3.5 space-y-2.5">
                        <p className="text-xs font-extrabold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                            <Sparkles size={14} aria-hidden="true" />
                            <span>Scegli una base rapida o personalizza tutto sotto:</span>
                        </p>
                        <div className="flex flex-wrap gap-2">
                            {SPECIALITA_CUOCO_TEMPLATES.map((tpl) => {
                                const selected = activeTemplateId === tpl.id;
                                return (
                                    <button
                                        key={tpl.id}
                                        type="button"
                                        onClick={() => applyTemplate(tpl)}
                                        className={cn(
                                            'min-h-[40px] px-3 rounded-xl text-xs font-extrabold border transition-colors inline-flex items-center gap-1.5 cursor-pointer',
                                            selected
                                                ? 'bg-amber-600 text-white border-amber-600'
                                                : 'bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 border-amber-200 dark:border-gray-700 hover:border-amber-400'
                                        )}
                                    >
                                        {selected && <Check size={13} strokeWidth={3} aria-hidden="true" />}
                                        <span>{tpl.label}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}

                {error && (
                    <div
                        role="alert"
                        className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 px-3.5 py-2.5 text-xs font-bold text-red-700 dark:text-red-300"
                    >
                        {error}
                    </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                    {/* BLOCCO 1: Identità e momento */}
                    <section className="rounded-2xl border border-gray-200 dark:border-gray-700 bg-[#FAF8F4]/70 dark:bg-gray-900/40 p-4 space-y-3.5">
                        {isSpecialita && availableSlots.length > 0 && (
                            <label className="block space-y-1">
                                <span className="text-xs font-bold text-gray-700 dark:text-gray-200">
                                    Pasto del menu dedicato a questa specialità
                                </span>
                                <select
                                    value={assignedSlotId}
                                    onChange={(e) => setAssignedSlotId(e.target.value)}
                                    className="w-full min-h-[44px] px-3 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/40 dark:bg-gray-900 text-sm font-bold text-gray-900 dark:text-white"
                                >
                                    {availableSlots.map((slot) => (
                                        <option key={slot.slotId} value={slot.slotId}>
                                            {slot.label}
                                        </option>
                                    ))}
                                </select>
                            </label>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <label className="block space-y-1 sm:col-span-2">
                                <span className="text-xs font-bold text-gray-700 dark:text-gray-200">
                                    Nome ricetta *
                                </span>
                                <input
                                    type="text"
                                    required
                                    value={nome}
                                    onChange={(e) => setNome(e.target.value)}
                                    placeholder={
                                        isSpecialita
                                            ? 'Es. Pancake per la colazione'
                                            : 'Es. Pasta e salsiccia del Reparto'
                                    }
                                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white"
                                />
                            </label>

                            <label className="block space-y-1">
                                <span className="text-xs font-bold text-gray-700 dark:text-gray-200">
                                    Categoria
                                </span>
                                <select
                                    value={categoria}
                                    onChange={(e) => setCategoria(e.target.value as RecipeCategory)}
                                    className="w-full min-h-[44px] px-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white"
                                >
                                    {CATEGORY_OPTIONS.map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.label}
                                        </option>
                                    ))}
                                </select>
                            </label>
                        </div>

                        {isSpecialita && (
                            <label className="block space-y-1">
                                <span className="text-xs font-bold text-gray-700 dark:text-gray-200">
                                    Etichetta proposta (opzionale — solo nome di caccia o squadriglia, mai cognomi)
                                </span>
                                <input
                                    type="text"
                                    value={propostoDa}
                                    onChange={(e) => setPropostoDa(e.target.value)}
                                    placeholder="Es. Sestiglia Rossi / Sq. Aquile"
                                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white"
                                />
                            </label>
                        )}

                        <div className="space-y-1.5">
                            <span className="text-xs font-bold text-gray-700 dark:text-gray-200">
                                Momenti adatti
                            </span>
                            <div className="flex flex-wrap gap-2">
                                {MEAL_OPTIONS.map((m) => (
                                    <button
                                        key={m.id}
                                        type="button"
                                        onClick={() => toggleMeal(m.id)}
                                        aria-pressed={momentiAdatti.includes(m.id)}
                                        className={cn(
                                            'min-h-[42px] px-3.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer',
                                            momentiAdatti.includes(m.id)
                                                ? 'bg-scout-green text-white border-scout-green'
                                                : 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200'
                                        )}
                                    >
                                        {m.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </section>

                    {/* BLOCCO 2: Cottura, conservazione e logistica */}
                    <section className="rounded-2xl border border-gray-200 dark:border-gray-700 bg-[#FAF8F4]/70 dark:bg-gray-900/40 p-4 space-y-3.5">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <label className="block space-y-1">
                                <span className="text-xs font-bold text-gray-700 dark:text-gray-200">
                                    Cottura
                                </span>
                                <select
                                    value={cottura}
                                    onChange={(e) => setCottura(e.target.value as CookingMethod)}
                                    className="w-full min-h-[44px] px-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white"
                                >
                                    {COOKING_OPTIONS.map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.label}
                                        </option>
                                    ))}
                                </select>
                            </label>

                            <label className="block space-y-1">
                                <span className="text-xs font-bold text-gray-700 dark:text-gray-200">
                                    Conservazione
                                </span>
                                <select
                                    value={conservazione}
                                    onChange={(e) =>
                                        setConservazione(
                                            e.target.value as 'ambiente' | 'fresco_breve' | 'frigo'
                                        )
                                    }
                                    className="w-full min-h-[44px] px-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white"
                                >
                                    <option value="ambiente">A temperatura ambiente</option>
                                    <option value="fresco_breve">Fresco breve (in giornata)</option>
                                    <option value="frigo">Richiede frigo / catena del freddo</option>
                                </select>
                            </label>

                            <label className="block space-y-1">
                                <span className="text-xs font-bold text-gray-700 dark:text-gray-200">
                                    Tempo totale (min)
                                </span>
                                <input
                                    type="number"
                                    min={1}
                                    max={240}
                                    value={tempoTotaleMin}
                                    onChange={(e) =>
                                        setTempoTotaleMin(Math.max(1, Number(e.target.value) || 5))
                                    }
                                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white"
                                />
                            </label>
                        </div>

                        <div className="space-y-1.5">
                            <span className="text-xs font-bold text-gray-700 dark:text-gray-200">
                                Altri elettrodomestici richiesti (opzionale)
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                                {EXTRA_APPLIANCE_OPTIONS.map((opt) => (
                                    <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() => toggleExtraAppliance(opt.id)}
                                        aria-pressed={extraAppliances.includes(opt.id)}
                                        className={cn(
                                            'min-h-[38px] px-3 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer',
                                            extraAppliances.includes(opt.id)
                                                ? 'bg-sky-600 text-white border-sky-600'
                                                : 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200'
                                        )}
                                    >
                                        {opt.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="flex flex-wrap gap-3 pt-0.5">
                            <label className="inline-flex items-center gap-2 min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs font-bold text-gray-800 dark:text-gray-200 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={trasportabile}
                                    onChange={(e) => setTrasportabile(e.target.checked)}
                                    className="w-4 h-4 accent-scout-green"
                                />
                                Adatta al sacco / zaino
                            </label>
                            <label className="inline-flex items-center gap-2 min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs font-bold text-gray-800 dark:text-gray-200 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={richiedeAcquaPotabile}
                                    onChange={(e) => setRichiedeAcquaPotabile(e.target.checked)}
                                    className="w-4 h-4 accent-scout-green"
                                />
                                Richiede acqua potabile
                            </label>
                        </div>
                    </section>

                    {/* BLOCCO 3: Ingredienti (dose per 1 persona, inseriti uno alla volta in campo testo) */}
                    <section className="rounded-2xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/20 p-4 space-y-3">
                        <div>
                            <h3 className="text-xs sm:text-sm font-black text-gray-900 dark:text-white">
                                Ingredienti (dose per 1 singola porzione) *
                            </h3>
                            <p className="text-[11px] text-gray-600 dark:text-gray-300 mt-0.5">
                                Scrivi un ingrediente alla volta (es. <strong>Pasta · 80 · g</strong> oppure <strong>Sale · q.b.</strong>) e premi <strong>Invio</strong> o <strong>Aggiungi</strong>.
                            </p>
                        </div>

                        {/* Riga inserimento singolo ingrediente */}
                        <div className="space-y-2">
                            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                                <input
                                    ref={nameInputRef}
                                    type="text"
                                    value={draftName}
                                    onChange={(e) => {
                                        setDraftName(e.target.value);
                                        if (draftError) setDraftError(null);
                                    }}
                                    onKeyDown={handleDraftKeyDown}
                                    placeholder="Nome ingrediente (es. Pasta, Salsiccia, Sale...)"
                                    aria-label="Nome nuovo ingrediente"
                                    className="flex-1 min-w-[180px] min-h-[44px] px-3.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white"
                                />

                                <input
                                    ref={qtyInputRef}
                                    type="text"
                                    inputMode="decimal"
                                    disabled={draftUnit === 'qb'}
                                    value={draftUnit === 'qb' ? '' : draftQty}
                                    onChange={(e) => {
                                        setDraftQty(e.target.value);
                                        if (draftError) setDraftError(null);
                                    }}
                                    onKeyDown={handleDraftKeyDown}
                                    placeholder={draftUnit === 'qb' ? 'q.b.' : 'Dose 1 p.'}
                                    aria-label="Dose ingrediente per 1 persona"
                                    className={cn(
                                        'w-24 min-h-[44px] px-3 rounded-xl border text-sm text-center font-bold',
                                        draftUnit === 'qb'
                                            ? 'border-gray-200 dark:border-gray-700 bg-gray-100 dark:bg-gray-800 text-gray-400 cursor-not-allowed'
                                            : 'border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-900 dark:text-white'
                                    )}
                                />

                                <select
                                    value={draftUnit}
                                    onChange={(e) => {
                                        const nextU = e.target.value as RecipeInputUnit;
                                        setDraftUnit(nextU);
                                        setDraftError(null);
                                    }}
                                    aria-label="Unità ingrediente"
                                    className="w-20 min-h-[44px] px-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm font-bold text-gray-900 dark:text-white"
                                >
                                    <option value="g">g</option>
                                    <option value="ml">ml</option>
                                    <option value="pz">pz</option>
                                    <option value="qb">q.b.</option>
                                </select>

                                <button
                                    type="button"
                                    onClick={() => commitDraftIngredient(true)}
                                    className="min-h-[44px] px-3.5 rounded-xl bg-scout-green hover:bg-scout-green-dark text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                                >
                                    <Plus size={15} aria-hidden="true" />
                                    <span>Aggiungi</span>
                                </button>
                            </div>

                            {/* Suggerimenti leggeri non bloccanti mentre si scrive */}
                            {suggestions.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-[11px] font-bold text-gray-500 dark:text-gray-400">
                                        Suggeriti rapidi:
                                    </span>
                                    {suggestions.map((sug) => (
                                        <button
                                            key={sug.id}
                                            type="button"
                                            onClick={() => handlePickSuggestion(sug)}
                                            className="min-h-[30px] px-2.5 rounded-lg bg-white dark:bg-gray-900 border border-emerald-200 dark:border-emerald-800 hover:border-scout-green text-[11px] font-bold text-gray-800 dark:text-gray-200 cursor-pointer"
                                        >
                                            {sug.nome} ({sug.unitaBase})
                                        </button>
                                    ))}
                                </div>
                            )}

                            {draftError && (
                                <p className="text-xs font-bold text-red-600 dark:text-red-400">
                                    {draftError}
                                </p>
                            )}
                        </div>

                        {/* Lista ingredienti aggiunti */}
                        {ingredienti.length === 0 ? (
                            <div className="rounded-xl border border-dashed border-gray-300 dark:border-gray-700 bg-white/70 dark:bg-gray-900/40 px-4 py-3 text-xs text-gray-500 dark:text-gray-400 text-center">
                                Nessun ingrediente ancora inserito. Scrivi il primo qui sopra e premi <strong>Invio</strong>.
                            </div>
                        ) : (
                            <ul className="space-y-1.5" aria-label="Ingredienti inseriti">
                                {ingredienti.map((ing, idx) => {
                                    const cat = getIngredientById(ing.ingredientId);
                                    const label = ing.nomeLibero || cat?.nome || ing.ingredientId;
                                    const isCustom = !cat;
                                    const dept = ing.repartoLibero || cat?.reparto || 'Dispensa';
                                    return (
                                        <li
                                            key={`${ing.ingredientId}_${idx}`}
                                            className="rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 px-3 py-2 flex flex-wrap items-center justify-between gap-2"
                                        >
                                            <div className="min-w-0 flex flex-wrap items-center gap-2">
                                                <span className="text-xs sm:text-sm font-extrabold text-gray-900 dark:text-white">
                                                    {label}
                                                </span>
                                                {isCustom ? (
                                                    <select
                                                        value={dept}
                                                        onChange={(e) =>
                                                            handleChangeCustomDepartment(
                                                                idx,
                                                                e.target.value as Department
                                                            )
                                                        }
                                                        aria-label={`Reparto per ${label}`}
                                                        className="min-h-[28px] px-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-[11px] font-bold text-gray-700 dark:text-gray-300"
                                                    >
                                                        {FOOD_DEPARTMENTS.map((d) => (
                                                            <option key={d} value={d}>
                                                                {d}
                                                            </option>
                                                        ))}
                                                    </select>
                                                ) : (
                                                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-scout-green-dark dark:text-emerald-300 text-[10px] font-bold">
                                                        {dept}
                                                    </span>
                                                )}
                                                {ing.note && (
                                                    <span className="text-[11px] text-gray-500">
                                                        ({ing.note})
                                                    </span>
                                                )}
                                            </div>

                                            <div className="flex items-center gap-1.5 ml-auto">
                                                <span className="px-2.5 py-1 rounded-lg bg-gray-100 dark:bg-gray-800 text-xs font-black text-gray-900 dark:text-gray-100 tabular-nums">
                                                    {formatPerPersonDose(ing)}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => handleEditExistingRow(idx)}
                                                    className="min-w-[36px] min-h-[36px] rounded-lg text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 flex items-center justify-center cursor-pointer"
                                                    aria-label={`Modifica ${label}`}
                                                    title="Modifica ingrediente"
                                                >
                                                    <Pencil size={14} />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setIngredienti((prev) =>
                                                            prev.filter((_, i) => i !== idx)
                                                        )
                                                    }
                                                    className="min-w-[36px] min-h-[36px] rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center justify-center cursor-pointer"
                                                    aria-label={`Rimuovi ${label}`}
                                                    title="Rimuovi ingrediente"
                                                >
                                                    <Trash2 size={15} />
                                                </button>
                                            </div>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </section>

                    {/* BLOCCO 4: Passaggi al campo */}
                    <label className="block space-y-1">
                        <span className="text-xs font-bold text-gray-700 dark:text-gray-200">
                            Passaggi al campo (uno per riga)
                        </span>
                        <textarea
                            rows={3}
                            value={passaggiText}
                            onChange={(e) => setPassaggiText(e.target.value)}
                            className="w-full p-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white"
                        />
                    </label>

                    <div className="flex justify-end gap-2 pt-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="min-h-[44px] px-4 rounded-xl border border-gray-200 dark:border-gray-700 text-sm font-bold text-gray-700 dark:text-gray-200 cursor-pointer"
                        >
                            Annulla
                        </button>
                        <button
                            type="submit"
                            disabled={saving}
                            className={cn(
                                'min-h-[44px] px-5 rounded-xl disabled:opacity-60 text-white text-sm font-bold cursor-pointer',
                                isSpecialita
                                    ? 'bg-amber-600 hover:bg-amber-700'
                                    : 'bg-scout-green hover:bg-scout-green-dark'
                            )}
                        >
                            {saving
                                ? 'Salvataggio...'
                                : isSpecialita
                                ? 'Fissa nel menu (Specialità)'
                                : 'Salva ricetta'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
