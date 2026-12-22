import { useState, FormEvent } from 'react';
import { X, Plus, Trash2, ChefHat } from 'lucide-react';
import { INGREDIENT_CATALOG } from '@/lib/cambusa/ingredients';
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

interface GroupRecipeModalProps {
    initialRecipe?: RecipeDefinition;
    onClose: () => void;
    onSave: (recipe: RecipeDefinition) => Promise<void> | void;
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
    { id: 'un_fuoco', label: 'Un fuoco / pentola unica' },
    { id: 'due_fuochi', label: 'Due fuochi' },
    { id: 'forno', label: 'Forno' },
];

export function GroupRecipeModal({ initialRecipe, onClose, onSave }: GroupRecipeModalProps) {
    const [nome, setNome] = useState(initialRecipe?.nome || '');
    const [descrizioneBreve, setDescrizioneBreve] = useState(initialRecipe?.descrizioneBreve || '');
    const [categoria, setCategoria] = useState<RecipeCategory>(initialRecipe?.categoria || 'primo');
    const [momentiAdatti, setMomentiAdatti] = useState<MealType[]>(
        initialRecipe?.momentiAdatti || ['pranzo', 'cena']
    );
    const [resaBasePorzioni, setResaBasePorzioni] = useState(initialRecipe?.resaBasePorzioni || 10);
    const [tempoPrepMin, setTempoPrepMin] = useState(initialRecipe?.tempoPrepMin || 15);
    const [tempoCotturaMin, setTempoCotturaMin] = useState(initialRecipe?.tempoCotturaMin || 15);
    const [cottura, setCottura] = useState<CookingMethod>(initialRecipe?.cottura || 'un_fuoco');
    const [trasportabile, setTrasportabile] = useState(initialRecipe?.trasportabile ?? false);
    const [conservazione, setConservazione] = useState<'ambiente' | 'fresco_breve' | 'frigo'>(
        initialRecipe?.conservazione || 'ambiente'
    );
    const [richiedeAcquaPotabile, setRichiedeAcquaPotabile] = useState(
        initialRecipe?.richiedeAcquaPotabile ?? true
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

    const toggleMeal = (m: MealType) => {
        setMomentiAdatti((prev) =>
            prev.includes(m) ? (prev.length > 1 ? prev.filter((x) => x !== m) : prev) : [...prev, m]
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
            const equipment: KitchenEquipmentId[] =
                cottura === 'nessuna'
                    ? []
                    : cottura === 'fornellino'
                    ? ['fornello', 'pentola_grande']
                    : ['fornellone', 'pentola_grande', 'acqua_potabile'];

            const recipe: RecipeDefinition = {
                id: initialRecipe?.id || crypto.randomUUID(),
                version: (initialRecipe?.version || 0) + 1,
                nome: nome.trim(),
                descrizioneBreve: descrizioneBreve.trim() || 'Ricetta condivisa del gruppo scout',
                categoria,
                momentiAdatti,
                resaBasePorzioni: Math.max(1, resaBasePorzioni),
                ingredienti: validIngredients,
                passaggi: passaggiText
                    .split('\n')
                    .map((s) => s.trim())
                    .filter(Boolean),
                tempoPrepMin: Math.max(1, tempoPrepMin),
                tempoCotturaMin: cottura === 'nessuna' ? 0 : Math.max(0, tempoCotturaMin),
                maxPorzioniPerLotto: 35,
                cottura,
                unaPentola: cottura === 'fornellino' || cottura === 'un_fuoco',
                attrezziRichiesti: equipment,
                acquaPreparazioneMlPerPorzione: cottura === 'un_fuoco' ? 400 : 100,
                trasportabile,
                conservazione,
                richiedeAcquaPotabile,
                svgMotif:
                    categoria === 'colazione'
                        ? 'colazione'
                        : categoria === 'pranzo_al_sacco'
                        ? 'panino'
                        : categoria === 'contorno'
                        ? 'insalata'
                        : 'pasta',
                isGroupRecipe: true,
            };

            await onSave(recipe);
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
                        <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-scout-green-dark dark:text-emerald-300">
                            <ChefHat size={15} aria-hidden="true" />
                            <span>Ricetta del gruppo</span>
                        </div>
                        <h2 id="group-recipe-modal-title" className="text-xl font-black text-gray-900 dark:text-white mt-0.5">
                            {initialRecipe ? 'Modifica ricetta del gruppo' : 'Nuova ricetta del gruppo'}
                        </h2>
                        <p className="text-xs text-gray-600 dark:text-gray-300">
                            Usa ingredienti dal catalogo base per mantenere calcolo porzioni, allergeni e lista spesa automatici.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="min-w-[44px] min-h-[44px] rounded-xl border border-gray-200 dark:border-gray-700 flex items-center justify-center hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer"
                        aria-label="Chiudi finestra ricetta"
                    >
                        <X size={18} />
                    </button>
                </div>

                {error && (
                    <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 px-3.5 py-2.5 text-xs font-bold text-red-700 dark:text-red-300">
                        {error}
                    </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block space-y-1 sm:col-span-2">
                            <span className="text-xs font-bold text-gray-700 dark:text-gray-200">Nome piatto *</span>
                            <input
                                type="text"
                                required
                                value={nome}
                                onChange={(e) => setNome(e.target.value)}
                                placeholder="Es. Pasta al ragù di lenticchie del Branco"
                                className="w-full min-h-[44px] px-3.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white"
                            />
                        </label>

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
                        <span className="text-xs font-bold text-gray-700 dark:text-gray-200">Descrizione breve (opzionale)</span>
                        <input
                            type="text"
                            value={descrizioneBreve}
                            onChange={(e) => setDescrizioneBreve(e.target.value)}
                            placeholder="Es. Piatto caldo semplice per la prima sera"
                            className="w-full min-h-[44px] px-3.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white"
                        />
                    </label>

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
                            className="min-h-[44px] px-5 rounded-xl bg-scout-green hover:bg-scout-green-dark disabled:opacity-60 text-white text-sm font-bold cursor-pointer"
                        >
                            {saving ? 'Salvataggio...' : 'Salva ricetta'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
