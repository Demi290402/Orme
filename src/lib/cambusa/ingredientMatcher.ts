import { INGREDIENT_CATALOG, getIngredientById } from './ingredients';
import {
    AllergenId,
    AllergenPresenceStatus,
    Department,
    IngredientCatalogItem,
    RecipeIngredient,
} from './types';

export type RecipeInputUnit = 'g' | 'ml' | 'pz' | 'qb';

export function normalizeIngredientText(value: string): string {
    return String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[\u2018\u2019`']/g, ' ')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function slugifyIngredientName(value: string): string {
    return normalizeIngredientText(value).replace(/\s+/g, '_').slice(0, 48) || 'ingrediente';
}

function capitalizeFirst(value: string): string {
    const trimmed = value.trim().replace(/\s+/g, ' ');
    if (!trimmed) return '';
    return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

/**
 * Sinonimi comuni della cucina scout italiana verso gli ID canonici del catalogo.
 * Consente riconoscimento silenzioso quando l'utente scrive liberamente (es. "pasta", "olio", "nutella").
 */
const NATURAL_ALIAS_TO_CATALOG_ID: Record<string, string> = {
    pasta: 'pasta_corta',
    'pasta corta': 'pasta_corta',
    penne: 'pasta_corta',
    'penne rigate': 'pasta_corta',
    fusilli: 'pasta_corta',
    rigatoni: 'pasta_corta',
    maccheroni: 'pasta_corta',
    farfalle: 'pasta_corta',
    spaghetti: 'pasta_corta',
    'pasta senza glutine': 'pasta_senza_glutine',
    pastina: 'pastina_brodo',
    stelline: 'pastina_brodo',
    ditalini: 'pastina_brodo',
    tortellini: 'tortellini_secchi',
    riso: 'riso_parboiled',
    'riso parboiled': 'riso_parboiled',
    'cous cous': 'cous_cous',
    couscous: 'cous_cous',
    polenta: 'farina_mais_polenta',
    'farina di mais': 'farina_mais_polenta',
    farina: 'farina_00',
    'farina 00': 'farina_00',
    'farina bianca': 'farina_00',
    avena: 'fiocchi_avena',
    'fiocchi d avena': 'fiocchi_avena',
    'fiocchi di avena': 'fiocchi_avena',
    muesli: 'muesli_cereali',
    cereali: 'muesli_cereali',
    'fette biscottate': 'fette_biscottate',
    biscotti: 'biscotti_frollini',
    frollini: 'biscotti_frollini',
    savoiardi: 'savoiardi',
    gallette: 'gallette_mais',
    taralli: 'taralli_olio',
    grissini: 'grissini_semplici',
    crackers: 'crackers',
    cracker: 'crackers',
    wafer: 'wafer',
    piadina: 'piadine_classiche',
    piadine: 'piadine_classiche',
    pane: 'pane_panini',
    panino: 'pane_panini',
    panini: 'pane_panini',
    focaccia: 'focaccia_olio',
    marmellata: 'marmellata_frutta',
    confettura: 'marmellata_frutta',
    miele: 'miele_millefiori',
    nutella: 'crema_cacao_nocciole',
    'crema spalmabile': 'crema_cacao_nocciole',
    'crema di nocciole': 'crema_cacao_nocciole',
    'crema alle nocciole': 'crema_cacao_nocciole',
    passata: 'passata_pomodoro',
    'passata di pomodoro': 'passata_pomodoro',
    'sugo di pomodoro': 'passata_pomodoro',
    'salsa di pomodoro': 'passata_pomodoro',
    pelati: 'passata_pomodoro',
    pesto: 'pesto_basilico',
    'pesto al basilico': 'pesto_basilico',
    ceci: 'ceci_scatola',
    fagioli: 'fagioli_borlotti_scatola',
    borlotti: 'fagioli_borlotti_scatola',
    cannellini: 'fagioli_cannellini_scatola',
    lenticchie: 'lenticchie_secche_rosse',
    piselli: 'piselli_scatola',
    mais: 'mais_dolce_scatola',
    tonno: 'tonno_scatola',
    'tonno in scatola': 'tonno_scatola',
    olive: 'olive_snocciolate',
    mandorle: 'mandorle_sgusciate',
    olio: 'olio_evo',
    'olio evo': 'olio_evo',
    'olio d oliva': 'olio_evo',
    'olio di oliva': 'olio_evo',
    'olio extravergine': 'olio_evo',
    sale: 'sale_fino',
    'sale fino': 'sale_fino',
    'sale grosso': 'sale_fino',
    spezie: 'spezie_curry_origano',
    origano: 'spezie_curry_origano',
    rosmarino: 'spezie_curry_origano',
    curry: 'spezie_curry_origano',
    pepe: 'spezie_curry_origano',
    'erbe aromatiche': 'spezie_curry_origano',
    dado: 'dado_brodo',
    'dado vegetale': 'dado_brodo',
    brodo: 'dado_brodo',
    te: 'te_bustine',
    'te caldo': 'te_bustine',
    zucchero: 'zucchero',
    cacao: 'cacao_solubile',
    nesquik: 'cacao_solubile',
    lievito: 'lievito_dolci',
    'lievito per dolci': 'lievito_dolci',
    pangrattato: 'pangrattato',
    'pan grattato': 'pangrattato',
    latte: 'latte_uht',
    'latte uht': 'latte_uht',
    'latte senza lattosio': 'latte_senza_lattosio',
    'latte di riso': 'bevanda_vegetale_riso',
    panna: 'panna_cucina',
    'panna da cucina': 'panna_cucina',
    yogurt: 'yogurt_bianco',
    burro: 'burro',
    parmigiano: 'parmigiano_grattugiato',
    grana: 'parmigiano_grattugiato',
    'formaggio grattugiato': 'parmigiano_grattugiato',
    'formaggio spalmabile': 'formaggio_spalmabile',
    philadelphia: 'formaggio_spalmabile',
    stracchino: 'formaggio_spalmabile',
    formaggino: 'formaggino',
    formaggini: 'formaggino',
    mozzarella: 'mozzarella',
    galbanino: 'mozzarella',
    scamorza: 'scamorza',
    provola: 'scamorza',
    mascarpone: 'mascarpone',
    uovo: 'uova_fresche',
    uova: 'uova_fresche',
    'pasta sfoglia': 'pasta_sfoglia',
    sfoglia: 'pasta_sfoglia',
    prosciutto: 'prosciutto_cotto',
    'prosciutto cotto': 'prosciutto_cotto',
    pollo: 'petto_pollo',
    'petto di pollo': 'petto_pollo',
    cotoletta: 'cotolette_pollo',
    cotolette: 'cotolette_pollo',
    macinato: 'macinato_manzo',
    'carne macinata': 'macinato_manzo',
    straccetti: 'straccetti_manzo',
    'straccetti di manzo': 'straccetti_manzo',
    hamburger: 'hamburger_manzo',
    wurstel: 'wurstel',
    'bastoncini di pesce': 'bastoncini_pesce',
    bastoncini: 'bastoncini_pesce',
    'patatine surgelate': 'patatine_forno_surgelate',
    pomodoro: 'pomodori_insalata',
    pomodori: 'pomodori_insalata',
    pomodorini: 'pomodori_insalata',
    carota: 'carote',
    carote: 'carote',
    zucchina: 'zucchine',
    zucchine: 'zucchine',
    patata: 'patate',
    patate: 'patate',
    cipolla: 'cipolle',
    cipolle: 'cipolle',
    insalata: 'insalata_mista',
    lattuga: 'insalata_mista',
    cetriolo: 'cetrioli',
    cetrioli: 'cetrioli',
    finocchio: 'finocchi',
    finocchi: 'finocchi',
    arancia: 'arance',
    arance: 'arance',
    mela: 'mele',
    mele: 'mele',
    banana: 'banane',
    banane: 'banane',
    pera: 'pere',
    pere: 'pere',
    limone: 'limoni',
    limoni: 'limoni',
    succo: 'succo_frutta',
    'succo di frutta': 'succo_frutta',
    'te freddo': 'te_freddo',
    acqua: 'acqua_bottiglia',
};

/**
 * Conversione media in grammi per 1 pezzo quando l'utente scrive p.es. "Mela · 1 · pz"
 * su un ingrediente a catalogo espresso in grammi.
 */
const PIECE_TO_GRAMS_BRIDGE: Record<string, number> = {
    mele: 150,
    banane: 140,
    pere: 150,
    arance: 160,
    patate: 150,
    zucchine: 150,
    carote: 100,
    pomodori_insalata: 120,
    cipolle: 100,
    cetrioli: 150,
    finocchi: 200,
    pane_panini: 80,
};

const FOOD_CATALOG = INGREDIENT_CATALOG.filter((item) => !item.isNonFood);

export function inferDepartmentFromName(rawName: string): Department {
    const n = normalizeIngredientText(rawName);
    if (!n) return 'Dispensa';

    if (
        /\b(salsicc\w*|carne|manzo|vitello|maiale|suin\w*|pollo|tacchin\w*|macinat\w*|hamburger|polpett\w*|cotolett\w*|bistecc\w*|fettin\w*|pancett\w*|guanciale|speck|prosciutt\w*|salam\w*|mortadell\w*|bresaol\w*|wurstel|pesce|merluzz\w*|salmon\w*|gamber\w*)\b/.test(
            n
        )
    ) {
        return 'Banco fresco';
    }
    if (
        /\b(latte|panna|burro|yogurt|formagg\w*|mozzarell\w*|scamorz\w*|provol\w*|parmigian\w*|grana|pecorin\w*|stracchin\w*|crescenz\w*|ricott\w*|mascarpon\w*|sottilett\w*|uov\w*|sfogli\w*|raviol\w*|gnocch\w*\s+fresc\w*)\b/.test(
            n
        )
    ) {
        return 'Frigo e latticini';
    }
    if (
        /\b(mel[ae]|per[ae]|banan\w*|aranc\w*|mandarin\w*|fragol\w*|pesc[ae]|albicocc\w*|uva|anguri\w*|melon\w*|kiwi|limon\w*|insalat\w*|lattug\w*|rucol\w*|pomodor\w*|cetriol\w*|zucchin\w*|melanzan\w*|peperon\w*|carot\w*|patat\w*|cipoll\w*|agli\w*|sedan\w*|prezzemol\w*|basilic\w*|spinac\w*|broccol\w*|cavol\w*|finocch\w*|fungh\w*|zucc\w*|frutt\w*|verdur\w*)\b/.test(
            n
        )
    ) {
        return 'Ortofrutta';
    }
    if (
        /\b(pane|panin\w*|pagnott\w*|focacc\w*|piadin\w*|pancarr\w*|tramezzin\w*|bruschett\w*|croissant|brioche)\b/.test(
            n
        )
    ) {
        return 'Pane e forno';
    }
    if (/\b(acqua|succ\w*|aranciat\w*|bibit\w*|tisana|camomill\w*|sciropp\w*|caffe)\b/.test(n)) {
        return 'Bevande';
    }
    return 'Dispensa';
}

export function inferAllergensFromFreeText(
    rawName: string
): Partial<Record<AllergenId, AllergenPresenceStatus>> {
    const n = normalizeIngredientText(rawName);
    if (!n) return {};
    const out: Partial<Record<AllergenId, AllergenPresenceStatus>> = {};
    const isGlutenFree = /\bsenza glutine\b/.test(n);
    const isLactoseFree = /\bsenza lattosio\b/.test(n);
    const isDairyFree = /\bsenza latte\b|\bvegetal\w*\b/.test(n);

    if (
        !isGlutenFree &&
        /\b(pasta|penne|fusilli|spaghett\w*|farina|pane|panin\w*|focacc\w*|piadin\w*|pangrattat\w*|biscott\w*|sfogli\w*|savoiard\w*|tortellin\w*|raviol\w*|cous\s*cous|orzo|farro)\b/.test(
            n
        )
    ) {
        out.glutine = 'presente';
    }
    if (
        !isDairyFree &&
        /\b(latte|panna|burro|yogurt|formagg\w*|mozzarell\w*|scamorz\w*|provol\w*|parmigian\w*|grana|pecorin\w*|stracchin\w*|ricott\w*|mascarpon\w*)\b/.test(
            n
        )
    ) {
        out.latte = 'presente';
        if (!isLactoseFree) {
            out.lattosio = 'presente';
        }
    }
    if (/\b(uov[oa]|maiones\w*|frittat\w*)\b/.test(n)) {
        out.uova = 'presente';
    }
    if (/\b(nocciol\w*|mandorl\w*|pistacch\w*|noci|noce|pinol\w*|anacard\w*|nutella)\b/.test(n)) {
        out.frutta_a_guscio = 'presente';
    }
    if (/\barachid\w*\b/.test(n)) {
        out.arachidi = 'presente';
    }
    if (/\b(tonno|pesce|merluzz\w*|salmon\w*|acciug\w*|alic\w*)\b/.test(n)) {
        out.pesce = 'presente';
    }
    if (/\b(gamber\w*|crostace\w*|scamp\w*)\b/.test(n)) {
        out.crostacei = 'presente';
    }
    if (/\b(vongol\w*|cozz\w*|calamar\w*|polp\w*|mollusch\w*)\b/.test(n)) {
        out.molluschi = 'presente';
    }
    if (/\bsedan\w*\b/.test(n)) {
        out.sedano = 'presente';
    }
    if (/\bsenap\w*\b/.test(n)) {
        out.senape = 'presente';
    }
    if (/\bsesam\w*\b/.test(n)) {
        out.sesamo = 'presente';
    }
    if (/\bsoia\b/.test(n)) {
        out.soia = 'presente';
    }
    return out;
}

export function findSilentCatalogMatch(rawName: string): IngredientCatalogItem | undefined {
    const norm = normalizeIngredientText(rawName);
    if (!norm) return undefined;

    // 1. Alias diretto curato
    const aliasId = NATURAL_ALIAS_TO_CATALOG_ID[norm];
    if (aliasId) {
        const hit = getIngredientById(aliasId);
        if (hit && !hit.isNonFood) return hit;
    }

    // 2. Nome esatto normalizzato (o nome senza parentesi esplicative)
    for (const item of FOOD_CATALOG) {
        const fullNorm = normalizeIngredientText(item.nome);
        const baseNorm = normalizeIngredientText(item.nome.replace(/\([^)]*\)/g, ''));
        if (norm === fullNorm || (baseNorm && norm === baseNorm)) {
            return item;
        }
    }

    return undefined;
}

export function suggestCatalogIngredients(query: string, limit = 4): IngredientCatalogItem[] {
    const norm = normalizeIngredientText(query);
    if (norm.length < 2) return [];

    const scored: Array<{ item: IngredientCatalogItem; score: number }> = [];
    const seen = new Set<string>();

    const direct = findSilentCatalogMatch(query);
    if (direct) {
        scored.push({ item: direct, score: 200 });
        seen.add(direct.id);
    }

    // Controlla alias che iniziano con la query
    for (const [alias, catId] of Object.entries(NATURAL_ALIAS_TO_CATALOG_ID)) {
        if (seen.has(catId)) continue;
        if (alias.startsWith(norm)) {
            const cat = getIngredientById(catId);
            if (cat && !cat.isNonFood) {
                scored.push({ item: cat, score: 140 - Math.min(30, alias.length) });
                seen.add(catId);
            }
        }
    }

    for (const item of FOOD_CATALOG) {
        if (seen.has(item.id)) continue;
        const itemNorm = normalizeIngredientText(item.nome);
        if (itemNorm.startsWith(norm)) {
            scored.push({ item, score: 120 });
            seen.add(item.id);
        } else if (itemNorm.split(' ').some((w) => w.startsWith(norm))) {
            scored.push({ item, score: 90 });
            seen.add(item.id);
        } else if (itemNorm.includes(norm)) {
            scored.push({ item, score: 60 });
            seen.add(item.id);
        }
    }

    return scored
        .sort((a, b) => b.score - a.score || a.item.nome.localeCompare(b.item.nome, 'it'))
        .slice(0, limit)
        .map((s) => s.item);
}

export interface ResolvedFreeTextIngredient {
    ingredient: RecipeIngredient;
    matchedCatalog?: IngredientCatalogItem;
    displayLabel: string;
    displayDepartment: Department;
}

/**
 * Converte una riga inserita liberamente dall'utente (nome testo + dose per 1 persona + unità)
 * in un `RecipeIngredient` pronto per il motore Cambusa:
 * - Se riconosce in silenzio una voce del catalogo (e l'unità è compatibile o convertibile),
 *   aggancia automaticamente formati, prezzi stimati, reparto e allergeni.
 * - Altrimenti crea un ingrediente libero con ID normalizzato (per sommare usi multipli),
 *   reparto inferito dal nome e allergeni ovvi / verifica etichetta.
 */
export function resolveFreeTextIngredient(params: {
    rawText: string;
    qty: number | null;
    unit: RecipeInputUnit;
    overrideDepartment?: Department;
}): ResolvedFreeTextIngredient {
    const cleanText = capitalizeFirst(params.rawText);
    const unit = params.unit;
    const cleanQty = unit === 'qb' ? null : Math.max(0.01, Number(params.qty) || 0);

    const matched = findSilentCatalogMatch(cleanText);

    if (matched) {
        if (unit === 'qb') {
            return {
                ingredient: {
                    ingredientId: matched.id,
                    quantitaPerResa: null,
                    unita: 'qb',
                    statoMateriaPrima: matched.statoDefault,
                },
                matchedCatalog: matched,
                displayLabel: matched.nome,
                displayDepartment: matched.reparto,
            };
        }

        if (unit === matched.unitaBase && cleanQty !== null) {
            return {
                ingredient: {
                    ingredientId: matched.id,
                    quantitaPerResa: Math.round(cleanQty * 100) / 100,
                    unita: matched.unitaBase,
                    statoMateriaPrima: matched.statoDefault,
                },
                matchedCatalog: matched,
                displayLabel: matched.nome,
                displayDepartment: matched.reparto,
            };
        }

        // Ponte automatico pz -> g per frutta, ortaggi interi e panini (es. "Mela · 1 · pz" -> 150 g)
        const gramsPerPiece = PIECE_TO_GRAMS_BRIDGE[matched.id];
        if (unit === 'pz' && matched.unitaBase === 'g' && gramsPerPiece && cleanQty !== null) {
            const convertedGrams = Math.round(cleanQty * gramsPerPiece * 10) / 10;
            return {
                ingredient: {
                    ingredientId: matched.id,
                    quantitaPerResa: convertedGrams,
                    unita: 'g',
                    statoMateriaPrima: matched.statoDefault,
                    note: `${cleanQty} pz (~${convertedGrams} g)`,
                },
                matchedCatalog: matched,
                displayLabel: matched.nome,
                displayDepartment: matched.reparto,
            };
        }
    }

    // Ingrediente 100% libero: preserva esattamente testo e unità scelti dall'utente
    const dept = params.overrideDepartment || matched?.reparto || inferDepartmentFromName(cleanText);
    const inferredAllergens = matched?.allergeni
        ? { ...matched.allergeni }
        : inferAllergensFromFreeText(cleanText);
    const slug = slugifyIngredientName(cleanText);
    const customId = `custom_${slug}_${unit}`;

    return {
        ingredient: {
            ingredientId: customId,
            nomeLibero: cleanText,
            repartoLibero: dept,
            quantitaPerResa: unit === 'qb' ? null : cleanQty !== null ? Math.round(cleanQty * 100) / 100 : 1,
            unita: unit,
            statoMateriaPrima: 'netto',
            ...(Object.keys(inferredAllergens).length > 0 ? { allergenOverride: inferredAllergens } : {}),
        },
        displayLabel: cleanText,
        displayDepartment: dept,
    };
}
