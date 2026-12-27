import { supabase } from '@/lib/supabase';
import { ensureFreshAuthSession } from '@/lib/data';
import { isOnline } from '@/lib/offline';
import { INGREDIENT_CATALOG, getIngredientById } from './ingredients';
import { computeDietaryLots, extractPreferenceExclusions, resolveSlotAttendance } from './attendance';
import { evaluateRecipeCompatibility, formatAllergenLabel, getEffectiveKitchenForSlot } from './compatibility';
import { COURSE_ROLE_META, getCompatibleAlternativesForRole } from './planner';
import {
    CambusaPlan,
    CookingMethod,
    KitchenEquipmentId,
    MealCourseRole,
    MealSlotConfig,
    RecipeCategory,
    RecipeDefinition,
    RecipeIngredient,
} from './types';

export interface AiCourseSuggestionResult {
    recipe: RecipeDefinition;
    source: 'ai' | 'smart_local';
    note: string;
}

const ROLE_TO_CATEGORY: Record<MealCourseRole, RecipeCategory> = {
    primo: 'primo',
    secondo: 'secondo',
    contorno: 'contorno',
    frutta: 'extra',
    dolce: 'dolce',
};

const ROLE_TO_MOTIF: Record<MealCourseRole, RecipeDefinition['svgMotif']> = {
    primo: 'pasta',
    secondo: 'insalata',
    contorno: 'insalata',
    frutta: 'frutta',
    dolce: 'dolce',
};

function sanitizeAiRecipeJson(
    rawText: string,
    courseRole: MealCourseRole,
    slot: MealSlotConfig,
    plan: CambusaPlan,
    unitId: string
): RecipeDefinition | null {
    const cleaned = rawText
        .trim()
        .replace(/^```(?:json)?/i, '')
        .replace(/```$/i, '')
        .trim();

    let parsed: {
        nome?: unknown;
        descrizioneBreve?: unknown;
        tempoPrepMin?: unknown;
        tempoCotturaMin?: unknown;
        passaggi?: unknown;
        ingredienti?: unknown;
    };
    try {
        parsed = JSON.parse(cleaned);
    } catch {
        const match = cleaned.match(/\{[\s\S]*\}/);
        if (!match) return null;
        try {
            parsed = JSON.parse(match[0]);
        } catch {
            return null;
        }
    }

    const nome = typeof parsed.nome === 'string' ? parsed.nome.trim() : '';
    if (!nome || nome.length < 3 || !Array.isArray(parsed.ingredienti)) return null;

    const validIngredients: RecipeIngredient[] = [];
    for (const rawIng of parsed.ingredienti) {
        if (!rawIng || typeof rawIng !== 'object') continue;
        const r = rawIng as { ingredientId?: unknown; quantitaPerResa?: unknown };
        const id = typeof r.ingredientId === 'string' ? r.ingredientId.trim() : '';
        const qty = Number(r.quantitaPerResa);
        const cat = getIngredientById(id);
        if (!cat || cat.isNonFood || !Number.isFinite(qty) || qty <= 0) continue;
        validIngredients.push({
            ingredientId: cat.id,
            quantitaPerResa: Math.round(qty * 10) / 10,
            unita: cat.unitaBase,
            statoMateriaPrima: cat.statoDefault,
        });
    }
    if (validIngredients.length === 0) return null;

    const { kitchen } = getEffectiveKitchenForSlot(plan.configurazione, slot.date, unitId);
    const hasColdIng = validIngredients.some((ri) => {
        const c = getIngredientById(ri.ingredientId);
        return c?.conservazione === 'frigo' || c?.conservazione === 'surgelato';
    });
    const hasFrozenIng = validIngredients.some(
        (ri) => getIngredientById(ri.ingredientId)?.conservazione === 'surgelato'
    );

    const tempoPrepMin = Math.max(3, Math.min(60, Math.round(Number(parsed.tempoPrepMin) || 10)));
    const tempoCotturaMin = Math.max(0, Math.min(90, Math.round(Number(parsed.tempoCotturaMin) || 0)));

    let cottura: CookingMethod = 'nessuna';
    if (tempoCotturaMin > 0) {
        if (kitchen.profile === 'senza_cottura') cottura = 'nessuna';
        else if (kitchen.profile === 'fornellino') cottura = 'fornellino';
        else cottura = 'un_fuoco';
    }
    const attrezzi: KitchenEquipmentId[] = [];
    if (cottura !== 'nessuna') attrezzi.push('fornello', 'pentola_grande');
    if (hasFrozenIng) attrezzi.push('congelatore');

    const passaggi = Array.isArray(parsed.passaggi)
        ? parsed.passaggi
              .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
              .map((p) => p.trim())
              .slice(0, 6)
        : ['Prepara gli ingredienti e servi caldo o fresco in tavola.'];

    const candidate: RecipeDefinition = {
        id: `ai_${courseRole}_${crypto.randomUUID().slice(0, 8)}`,
        version: 1,
        nome,
        descrizioneBreve:
            typeof parsed.descrizioneBreve === 'string' && parsed.descrizioneBreve.trim()
                ? parsed.descrizioneBreve.trim()
                : 'Proposta generata con Akela AI su misura per la tua cambusa.',
        categoria: ROLE_TO_CATEGORY[courseRole],
        momentiAdatti: [slot.meal],
        resaBasePorzioni: 10,
        ingredienti: validIngredients,
        passaggi: passaggi.length > 0 ? passaggi : ['Prepara e servi seguendo le dosi della cambusa.'],
        tempoPrepMin,
        tempoCotturaMin: cottura === 'nessuna' ? 0 : tempoCotturaMin,
        maxPorzioniPerLotto: 45,
        cottura,
        unaPentola: true,
        attrezziRichiesti: attrezzi,
        acquaPreparazioneMlPerPorzione: cottura === 'nessuna' ? 0 : 250,
        trasportabile: slot.source === 'sacco_nostro' || courseRole === 'frutta' || courseRole === 'dolce',
        conservazione: hasColdIng ? 'frigo' : 'ambiente',
        richiedeAcquaPotabile: cottura !== 'nessuna' && kitchen.hasAcquaPotabile === true,
        svgMotif: ROLE_TO_MOTIF[courseRole],
        isGroupRecipe: true,
        isFacileVeloce: true,
    };

    // Verifica di sicurezza obbligatoria: nessun allergene escluso né violazione cucina
    const att = resolveSlotAttendance(plan.branca, plan.configurazione, slot);
    const lots = computeDietaryLots(Math.max(1, att.cookedPorzioni), plan.vincoliRiservati);
    const baseLot = lots.lots[0];
    const compat = evaluateRecipeCompatibility({
        recipe: candidate,
        source: slot.source,
        kitchen,
        lot: baseLot,
        totalSlotPortions: Math.max(1, att.cookedPorzioni),
        preferenceExcludedIngredientIds: extractPreferenceExclusions(plan.vincoliRiservati),
    });

    if (!compat.compatible) return null;
    return candidate;
}

/**
 * Genera un consiglio AI per una singola portata (Primo, Secondo, Contorno, Frutta, Dolce)
 * usando l'Edge Function `akela-chat` in modalità `cambusa_course` (zero PII!) con
 * fallback intelligente locale completamente compatibile con cucina e allergeni.
 */
export async function requestCambusaCourseSuggestion(params: {
    plan: CambusaPlan;
    slot: MealSlotConfig;
    unitId: string;
    courseRole: MealCourseRole;
    userHint?: string;
    customRecipes?: RecipeDefinition[];
    allowRemoteAi?: boolean;
}): Promise<AiCourseSuggestionResult | null> {
    const {
        plan,
        slot,
        unitId,
        courseRole,
        userHint = '',
        customRecipes = [],
        allowRemoteAi = true,
    } = params;

    const { kitchen } = getEffectiveKitchenForSlot(plan.configurazione, slot.date, unitId);
    const att = resolveSlotAttendance(plan.branca, plan.configurazione, slot);
    const roleMeta = COURSE_ROLE_META[courseRole];
    const existingNames = (plan.configurazione.menuAssignments || [])
        .flatMap((a) => (a.courses || []).map((c) => c.recipeSnapshot?.nome || c.recipeId))
        .slice(0, 12);

    const allergenNotes = (plan.vincoliRiservati?.vincoli || [])
        .filter((v) => v && v.severity !== 'preferenza')
        .map((v) => {
            const ids = Array.isArray(v.allergenIds) ? v.allergenIds : [];
            const algs = ids.map(formatAllergenLabel).join(', ');
            const lbl = typeof v.label === 'string' && v.label.trim() ? v.label.trim() : '';
            if (algs && lbl) return `${lbl} (${algs})`;
            return algs || lbl;
        })
        .filter(Boolean);

    // 1. Tentativo tramite Edge Function Akela AI (solo se online e utente autenticato Co.Ca.)
    if (allowRemoteAi && isOnline()) {
        try {
            await ensureFreshAuthSession().catch(() => {});
            const { data: sessionData } = await supabase.auth.getSession();
            const accessToken = sessionData?.session?.access_token;

            if (accessToken) {
                const allowedCatalogText = INGREDIENT_CATALOG.filter((i) => !i.isNonFood)
                    .map((i) => `${i.id}(${i.unitaBase})`)
                    .join(', ');

                const prompt = [
                    `Genera UNA ricetta scout facile e veloce per la portata "${roleMeta.label}" del momento "${slot.meal}" (sorgente: ${slot.source}).`,
                    `Branca: ${plan.branca}. Persone circa: ${Math.max(1, att.cookedPorzioni)}.`,
                    `Cucina: profilo=${kitchen.profile}, fuochi=${kitchen.fuochiCount}, frigo=${kitchen.hasFrigo === true ? 'sì' : 'no'}, acqua=${kitchen.hasAcquaPotabile === true ? 'sì' : 'no'}, elettrodomestici=[${(kitchen.attrezziConfermati || []).join(', ')}].`,
                    allergenNotes.length > 0
                        ? `Esigenze anonime presenti nel gruppo: ${allergenNotes.join('; ')}.`
                        : 'Nessuna esclusione alimentare particolare.',
                    existingNames.length > 0
                        ? `Evita di ripetere piatti già in menu: ${existingNames.join(', ')}.`
                        : '',
                    userHint.trim() ? `Richiesta specifica dello staff: "${userHint.trim()}".` : '',
                    `Ingredienti consentiti (usa SOLO questi ID con dose per 10 porzioni): ${allowedCatalogText}.`,
                ]
                    .filter(Boolean)
                    .join('\n');

                const { data, error } = await supabase.functions.invoke('akela-chat', {
                    body: {
                        mode: 'cambusa_course',
                        prompt,
                    },
                });

                if (!error && data && typeof (data as { reply?: unknown }).reply === 'string') {
                    const parsedRecipe = sanitizeAiRecipeJson(
                        (data as { reply: string }).reply,
                        courseRole,
                        slot,
                        plan,
                        unitId
                    );
                    if (parsedRecipe) {
                        return {
                            recipe: parsedRecipe,
                            source: 'ai',
                            note: 'Proposta creata da Akela AI e validata su cucina e allergeni.',
                        };
                    }
                }
            }
        } catch {
            // Fall back cleanly to local smart recommendation
        }
    }

    // 2. Fallback deterministico intelligente locale (rispetta hint, elettrodomestici, allergeni e evita ripetizioni)
    const candidates = getCompatibleAlternativesForRole(
        plan,
        slot.id,
        unitId,
        courseRole,
        customRecipes
    );
    if (candidates.length === 0) return null;

    const hintWords = userHint
        .toLowerCase()
        .split(/\s+/)
        .map((w) => w.trim())
        .filter((w) => w.length >= 3);

    const existingIdSet = new Set(
        (plan.configurazione.menuAssignments || []).flatMap((a) => a.courses.map((c) => c.recipeId))
    );

    const ranked = [...candidates].sort((a, b) => {
        const scoreHint = (r: RecipeDefinition) => {
            if (hintWords.length === 0) return 0;
            const hay = `${r.nome} ${r.descrizioneBreve} ${r.ingredienti.map((i) => i.ingredientId).join(' ')}`.toLowerCase();
            return hintWords.reduce((acc, w) => acc + (hay.includes(w) ? 40 : 0), 0);
        };
        const aScore = a.score + scoreHint(a.recipe) - (existingIdSet.has(a.recipe.id) ? 35 : 0);
        const bScore = b.score + scoreHint(b.recipe) - (existingIdSet.has(b.recipe.id) ? 35 : 0);
        return bScore - aScore;
    });

    const chosen = ranked[0];
    return {
        recipe: chosen.recipe,
        source: 'smart_local',
        note: hintWords.length > 0
            ? `Consiglio intelligente Orme scelto per "${userHint.trim()}" (${chosen.reasonText}).`
            : `Consiglio intelligente Orme compatibile con cucina e dispensa (${chosen.reasonText}).`,
    };
}
