import { useState, FormEvent } from 'react';
import { X, Plus, Trash2, ChefHat, Award, Sparkles, Check } from 'lucide-react';
import { INGREDIENT_CATALOG } from '@/lib/cambusa/ingredients';
import { SPECIALITA_CUOCO_TEMPLATES, SpecialitaCuocoTemplate } from '@/lib/cambusa/activities';
import {
    CookingMethod,
    KitchenEquipmentId,
    MealType,
    RecipeCategory,
    RecipeDefinition,
    RecipeIngredient,
    UnitType,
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
];

const COOKING_OPTIONS: Array<{ id: CookingMethod; label: string }> = [
    { id: 'nessuna', label: 'Nessuna cottura' },
    { id: 'fornellino', label: 'Fornellino singolo' },
    { id: 'un_fuoco', label: 'Un fuoco / padella' },
    { id: 'due_fuochi', label: 'Due fuochi' },
    { id: 'forno', label: 'Forno' },
];

const EXTRA_APPLIANCE_OPTIONS: Array<{ id: KitchenEquipmentId; label: string }> = [
    { id: 'forno', label: 'Forno' },
    { id: 'piastra_griglia', label: 'Piastra / Griglia' },
    { id: 'friggitrice', label: 'Friggitrice' },
    { id: 'microonde', label: 'Microonde' },
    { id: 'frullatore', label: 'Frullatore / Mixer' },
    { id: 'congelatore', label: 'Freezer' },
];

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
    const [descrizioneBreve, setDescrizioneBreve] = useState(initialRecipe?.descrizioneBreve || '');
    const [categoria, setCategoria] = useState<RecipeCategory>(
        initialRecipe?.categoria || (isSpecialita ? 'colazione' : 'primo')
    );
    const [momentiAdatti, setMomentiAdatti] = useState<MealType[]>(
        initialRecipe?.momentiAdatti || (isSpecialita ? ['colazione', 'merenda'] : ['pranzo', 'cena'])
    );
    const [resaBasePorzioni, setResaBasePorzioni] = useState(initialRecipe?.resaBasePorzioni || 10);
    const [tempoPrepMin, setTempoPrepMin] = useState(initialRecipe?.tempoPrepMin || 15);
    const [tempoCotturaMin, setTempoCotturaMin] = useState(initialRecipe?.tempoCotturaMin || 15);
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
    const [ingredienti, setIngredienti] = useState<RecipeIngredient[]>(
        initialRecipe?.ingredienti && initialRecipe.ingredienti.length > 0
            ? initialRecipe.ingredienti
            : [
                  {
                      ingredientId: INGREDIENT_CATALOG[0]?.id || 'pasta_corta',
                      quantitaPerResa: 800,
                      unita: (INGREDIENT_CATALOG[0]?.unitaBase || 'g') as UnitType,
                      statoMateriaPrima: 'crudo',
                  },
              ]
    );
    const [passaggiText, setPassaggiText] = useState(
        initialRecipe?.passaggi?.join('\n') || 'Prepara gli ingredienti.\nCuoci e servi caldo.'
    );
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const applyTemplate = (tpl: SpecialitaCuocoTemplate) => {
        setActiveTemplateId(tpl.id);
        setNome(tpl.nomeDefault);
        setDescrizioneBreve(tpl.descrizione);
        setCategoria(tpl.categoria);
        setMomentiAdatti(tpl.momentiAdatti);
        setResaBasePorzioni(tpl.resaBasePorzioni);
        setCottura(tpl.cottura);
        setConservazione(tpl.conservazione);
        setTempoPrepMin(tpl.tempoPrepMin);
        setTempoCotturaMin(tpl.tempoCotturaMin);
        setExtraAppliances(
            tpl.attrezziRichiesti.filter((eq) => EXTRA_APPLIANCE_OPTIONS.some((opt) => opt.id === eq))
        );
        setIngredienti(tpl.ingredienti.map((ing) => ({ ...ing })));
        setPassaggiText(tpl.passaggi.join('\n'));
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

    const addIngredientRow = () => {
        const firstFood = INGREDIENT_CATALOG.find((i) => !i.isNonFood) || INGREDIENT_CATALOG[0];
        if (!firstFood) return;
        setIngredienti((prev) => [
            ...prev,
            {
                ingredientId: firstFood.id,
                quantitaPerResa: 100,
                unita: firstFood.unitaBase,
                statoMateriaPrima: firstFood.statoDefault,
            },
        ]);
    };

    const updateIngredientRow = (idx: number, patch: Partial<RecipeIngredient>) => {
        setIngredienti((prev) =>
            prev.map((row, i) => {
                if (i !== idx) return row;
                const next = { ...row, ...patch };
                if (patch.ingredientId) {
                    const cat = INGREDIENT_CATALOG.find((c) => c.id === patch.ingredientId);
                    if (cat) {
                        next.unita = cat.unitaBase;
                        next.statoMateriaPrima = cat.statoDefault;
                    }
                }
                return next;
            })
        );
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        if (!nome.trim()) {
            setError('Inserisci il nome della ricetta.');
            return;
        }
        const validIngredients = ingredienti.filter(
            (i) => i.ingredientId && i.quantitaPerResa !== null && i.quantitaPerResa > 0
        );
        if (validIngredients.length === 0) {
            setError('Inserisci almeno un ingrediente con dose valida.');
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

            // Assicura che il momento dello slot selezionato sia incluso in momentiAdatti
            const targetSlotObj = availableSlots.find((s) => s.slotId === assignedSlotId);
            const finalMeals =
                targetSlotObj && !momentiAdatti.includes(targetSlotObj.meal)
                    ? [...momentiAdatti, targetSlotObj.meal]
                    : momentiAdatti;

            const recipe: RecipeDefinition = {
                id: initialRecipe?.id || crypto.randomUUID(),
                version: (initialRecipe?.version || 0) + 1,
                nome: nome.trim(),
                descrizioneBreve:
                    descrizioneBreve.trim() ||
                    (isSpecialita ? 'Ricetta proposta per specialità di cucina' : 'Ricetta condivisa del gruppo scout'),
                categoria,
                momentiAdatti: finalMeals,
                resaBasePorzioni: Math.max(1, resaBasePorzioni),
                ingredienti: validIngredients,
                passaggi: passaggiText
                    .split('\n')
                    .map((s) => s.trim())
                    .filter(Boolean),
                tempoPrepMin: Math.max(1, tempoPrepMin),
                tempoCotturaMin: cottura === 'nessuna' ? 0 : Math.max(0, tempoCotturaMin),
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
                        : categoria === 'spuntino'
                        ? 'dolce'
                        : categoria === 'pranzo_al_sacco'
                        ? 'panino'
                        : categoria === 'contorno'
                        ? 'insalata'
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

    const selectableIngredients = INGREDIENT_CATALOG.filter((i) => !i.isNonFood);

    return (
        <div
            className="fixed inset-0 z-[100] bg-black/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="group-recipe-modal-title"
        >
            <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-3xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-5">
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
                        <h2 id="group-recipe-modal-title" className="text-xl font-black text-gray-900 dark:text-white mt-0.5">
                            {isSpecialita
                                ? 'Inserisci ricetta proposta dai ragazzi'
                                : initialRecipe
                                ? 'Modifica ricetta del gruppo'
                                : 'Nuova ricetta del gruppo'}
                        </h2>
                        <p className="text-xs text-gray-600 dark:text-gray-300">
                            {isSpecialita
                                ? 'La ricetta verrà fissata sul pasto scelto e tutti gli ingredienti verranno scalati in automatico nella lista della spesa.'
                                : 'Usa ingredienti dal catalogo base per mantenere calcolo porzioni, allergeni e lista spesa automatici.'}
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

                {/* Modelli rapidi Specialità Cuoco (Gestalt: scelta in 1 tocco) */}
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
                    <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 px-3.5 py-2.5 text-xs font-bold text-red-700 dark:text-red-300">
                        {error}
                    </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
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

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block space-y-1 sm:col-span-2">
                            <span className="text-xs font-bold text-gray-700 dark:text-gray-200">Nome piatto *</span>
                            <input
                                type="text"
                                required
                                value={nome}
                                onChange={(e) => setNome(e.target.value)}
                                placeholder={
                                    isSpecialita
                                        ? 'Es. Pancake per la colazione (Specialità Cuoco)'
                                        : 'Es. Pasta al ragù di lenticchie del Branco'
                                }
                                className="w-full min-h-[44px] px-3.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white"
                            />
                        </label>

                        {isSpecialita && (
                            <label className="block space-y-1 sm:col-span-2">
                                <span className="text-xs font-bold text-gray-700 dark:text-gray-200">
                                    Etichetta proposta (opzionale — usa solo nome di caccia o squadriglia, mai cognomi)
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

                        <label className="block space-y-1">
                            <span className="text-xs font-bold text-gray-700 dark:text-gray-200">Categoria</span>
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

                        <label className="block space-y-1">
                            <span className="text-xs font-bold text-gray-700 dark:text-gray-200">Dosi indicate per (porzioni)</span>
                            <input
                                type="number"
                                min={1}
                                max={200}
                                value={resaBasePorzioni}
                                onChange={(e) => setResaBasePorzioni(Math.max(1, Number(e.target.value) || 1))}
                                className="w-full min-h-[44px] px-3.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white"
                            />
                        </label>
                    </div>

                    <div className="space-y-1.5">
                        <span className="text-xs font-bold text-gray-700 dark:text-gray-200">Momenti adatti</span>
                        <div className="flex flex-wrap gap-2">
                            {MEAL_OPTIONS.map((m) => (
                                <button
                                    key={m.id}
                                    type="button"
                                    onClick={() => toggleMeal(m.id)}
                                    aria-pressed={momentiAdatti.includes(m.id)}
                                    className={cn(
                                        'min-h-[44px] px-3 rounded-xl text-xs font-bold border transition-colors cursor-pointer',
                                        momentiAdatti.includes(m.id)
                                            ? 'bg-scout-green text-white border-scout-green'
                                            : 'bg-gray-50 dark:bg-gray-900 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200'
                                    )}
                                >
                                    {m.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <label className="block space-y-1">
                            <span className="text-xs font-bold text-gray-700 dark:text-gray-200">Cottura</span>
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
                            <span className="text-xs font-bold text-gray-700 dark:text-gray-200">Conservazione</span>
                            <select
                                value={conservazione}
                                onChange={(e) => setConservazione(e.target.value as 'ambiente' | 'fresco_breve' | 'frigo')}
                                className="w-full min-h-[44px] px-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white"
                            >
                                <option value="ambiente">A temperatura ambiente</option>
                                <option value="fresco_breve">Fresco breve (in giornata)</option>
                                <option value="frigo">Richiede frigo / catena del freddo</option>
                            </select>
                        </label>

                        <label className="block space-y-1">
                            <span className="text-xs font-bold text-gray-700 dark:text-gray-200">Tempo totale (min)</span>
                            <input
                                type="number"
                                min={1}
                                max={240}
                                value={tempoPrepMin + tempoCotturaMin}
                                onChange={(e) => {
                                    const tot = Math.max(5, Number(e.target.value) || 15);
                                    setTempoPrepMin(Math.round(tot * 0.4));
                                    setTempoCotturaMin(Math.round(tot * 0.6));
                                }}
                                className="w-full min-h-[44px] px-3.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white"
                            />
                        </label>
                    </div>

                    {/* Elettrodomestici richiesti opzionali */}
                    <div className="space-y-1.5">
                        <span className="text-xs font-bold text-gray-700 dark:text-gray-200">
                            Elettrodomestici richiesti (opzionale)
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                            {EXTRA_APPLIANCE_OPTIONS.map((opt) => (
                                <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => toggleExtraAppliance(opt.id)}
                                    aria-pressed={extraAppliances.includes(opt.id)}
                                    className={cn(
                                        'min-h-[38px] px-2.5 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer',
                                        extraAppliances.includes(opt.id)
                                            ? 'bg-sky-600 text-white border-sky-600'
                                            : 'bg-gray-50 dark:bg-gray-900 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200'
                                    )}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="flex flex-wrap gap-3">
                        <label className="inline-flex items-center gap-2 min-h-[44px] px-3 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs font-bold text-gray-800 dark:text-gray-200 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={trasportabile}
                                onChange={(e) => setTrasportabile(e.target.checked)}
                                className="w-4 h-4 accent-scout-green"
                            />
                            Adatta al sacco / zaino
                        </label>
                        <label className="inline-flex items-center gap-2 min-h-[44px] px-3 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs font-bold text-gray-800 dark:text-gray-200 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={richiedeAcquaPotabile}
                                onChange={(e) => setRichiedeAcquaPotabile(e.target.checked)}
                                className="w-4 h-4 accent-scout-green"
                            />
                            Richiede acqua potabile
                        </label>
                    </div>

                    <div className="space-y-2">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-gray-700 dark:text-gray-200">
                                Ingredienti per {resaBasePorzioni} porzioni
                            </span>
                            <button
                                type="button"
                                onClick={addIngredientRow}
                                className="min-h-[44px] px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-scout-green-dark dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                                <Plus size={15} aria-hidden="true" />
                                Aggiungi ingrediente
                            </button>
                        </div>

                        <div className="space-y-2">
                            {ingredienti.map((ing, idx) => (
                                <div key={idx} className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                                    <select
                                        value={ing.ingredientId}
                                        onChange={(e) => updateIngredientRow(idx, { ingredientId: e.target.value })}
                                        aria-label={`Ingrediente ${idx + 1}`}
                                        className="flex-1 min-w-[180px] min-h-[44px] px-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white"
                                    >
                                        {selectableIngredients.map((item) => (
                                            <option key={item.id} value={item.id}>
                                                {item.nome} ({item.unitaBase})
                                            </option>
                                        ))}
                                    </select>
                                    <input
                                        type="number"
                                        min={1}
                                        step="any"
                                        value={ing.quantitaPerResa ?? ''}
                                        onChange={(e) =>
                                            updateIngredientRow(idx, {
                                                quantitaPerResa: Number(e.target.value) || 0,
                                            })
                                        }
                                        aria-label={`Quantità ingrediente ${idx + 1}`}
                                        className="w-24 min-h-[44px] px-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white"
                                    />
                                    <span className="text-xs font-bold text-gray-500 w-8">{ing.unita || 'g'}</span>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setIngredienti((prev) =>
                                                prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev
                                            )
                                        }
                                        className="min-w-[44px] min-h-[44px] rounded-xl text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center justify-center cursor-pointer"
                                        aria-label={`Rimuovi ingrediente ${idx + 1}`}
                                    >
                                        <Trash2 size={16} />
                                    </button>
                                </div>
                            ))}
                        </div>
                    </div>

                    <label className="block space-y-1">
                        <span className="text-xs font-bold text-gray-700 dark:text-gray-200">Passaggi al campo (uno per riga)</span>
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
