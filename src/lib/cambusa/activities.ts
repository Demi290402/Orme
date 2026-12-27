import { BrancaType } from '@/types';
import {
    CookingMethod,
    FieldActivityMealEffect,
    FieldActivityPresetId,
    KitchenEquipmentId,
    MealSlotConfig,
    MealType,
    PlannedFieldActivity,
    RecipeCategory,
    RecipeDefinition,
    RecipeIngredient,
} from './types';

export interface FieldActivityPreset {
    presetId: FieldActivityPresetId;
    titolo: string;
    descrizione: string;
    mealEffect: FieldActivityMealEffect;
    badgeCls: string;
}

export const FIELD_ACTIVITY_EFFECT_LABELS: Record<FieldActivityMealEffect, string> = {
    pranzo_sacco_leggero: 'Pranzo al sacco leggero (panini e frutta)',
    giornata_hike_zaino: 'Giornata hike (viveri da zaino senza frigo)',
    cena_festa_veloce: 'Cena veloce / serata festa',
    solo_promemoria: 'Solo promemoria nel menu del giorno',
};

export function getPresetActivitiesForBranca(branca: BrancaType): FieldActivityPreset[] {
    if (branca === 'L/C') {
        return [
            {
                presetId: 'uscita_natura',
                titolo: 'Uscita Natura',
                descrizione: 'Imposta pranzo al sacco leggero (panini mozzarella/prosciutto e mela)',
                mealEffect: 'pranzo_sacco_leggero',
                badgeCls: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200',
            },
            {
                presetId: 'serata_fiesta',
                titolo: 'Serata Fiesta / Grande Gioco',
                descrizione: 'Suggerisce una cena festosa e rapidissima (es. panini con würstel)',
                mealEffect: 'cena_festa_veloce',
                badgeCls: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200',
            },
        ];
    }

    if (branca === 'E/G') {
        return [
            {
                presetId: 'hike_squadriglia',
                titolo: 'Hike di Squadriglia',
                descrizione: 'Viveri leggeri da zaino, pranzo al sacco e pasti senza frigo',
                mealEffect: 'giornata_hike_zaino',
                badgeCls: 'bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-200',
            },
            {
                presetId: 'hike_capi',
                titolo: 'Hike Capi',
                descrizione: 'Pranzo al sacco leggero e gestione veloce per lo staff in uscita',
                mealEffect: 'pranzo_sacco_leggero',
                badgeCls: 'bg-purple-100 text-purple-900 dark:bg-purple-950/60 dark:text-purple-200',
            },
            {
                presetId: 'uscita_natura',
                titolo: 'Uscita Natura',
                descrizione: 'Imposta pranzo al sacco leggero (panini e frutta) prima di partire',
                mealEffect: 'pranzo_sacco_leggero',
                badgeCls: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200',
            },
            {
                presetId: 'serata_fiesta',
                titolo: 'Fuoco di Bivacco / Serata Reparto',
                descrizione: 'Cena rapida e conviviale per lasciare tempo alla veglia',
                mealEffect: 'cena_festa_veloce',
                badgeCls: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200',
            },
        ];
    }

    if (branca === 'R/S') {
        return [
            {
                presetId: 'hike_rs',
                titolo: 'Hike R/S',
                descrizione: 'Viveri compatti da zaino e fornellino, zero catena del freddo',
                mealEffect: 'giornata_hike_zaino',
                badgeCls: 'bg-red-100 text-red-900 dark:bg-red-950/60 dark:text-red-200',
            },
            {
                presetId: 'uscita_natura',
                titolo: 'Marcia / Tappa lunga',
                descrizione: 'Pranzo al sacco veloce lungo il sentiero con frutta',
                mealEffect: 'pranzo_sacco_leggero',
                badgeCls: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200',
            },
        ];
    }

    return [
        {
            presetId: 'uscita_natura',
            titolo: 'Uscita / Escursione',
            descrizione: 'Pranzo al sacco leggero (panini e frutta)',
            mealEffect: 'pranzo_sacco_leggero',
            badgeCls: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200',
        },
        {
            presetId: 'serata_fiesta',
            titolo: 'Serata Fiesta / Tavolata',
            descrizione: 'Cena festosa semplice e veloce da servire',
            mealEffect: 'cena_festa_veloce',
            badgeCls: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200',
        },
    ];
}

export function getActivitiesForDate(
    activities: PlannedFieldActivity[] | undefined,
    date: string
): PlannedFieldActivity[] {
    if (!activities || activities.length === 0) return [];
    return activities.filter((a) => {
        const end = a.endDate || a.date;
        return date >= a.date && date <= end;
    });
}

export function applyFieldActivityToSlots(
    slots: MealSlotConfig[],
    activity: PlannedFieldActivity
): MealSlotConfig[] {
    const end = activity.endDate || activity.date;
    return slots.map((slot) => {
        if (slot.date < activity.date || slot.date > end) return slot;
        if (activity.mealEffect === 'pranzo_sacco_leggero' && slot.meal === 'pranzo') {
            return { ...slot, source: 'sacco_nostro' };
        }
        if (activity.mealEffect === 'giornata_hike_zaino') {
            if (slot.meal === 'pranzo') return { ...slot, source: 'sacco_nostro' };
            if (slot.meal === 'colazione' || slot.meal === 'cena') {
                return { ...slot, source: slot.source === 'nessun_pasto' ? 'cucina_noi' : slot.source };
            }
        }
        if (activity.mealEffect === 'cena_festa_veloce' && slot.meal === 'cena') {
            return { ...slot, source: 'cucina_noi' };
        }
        return slot;
    });
}

export interface KitchenApplianceGroup {
    id: string;
    title: string;
    subtitle: string;
    items: Array<{
        id: KitchenEquipmentId;
        label: string;
        hint: string;
    }>;
}

/**
 * Gruppi elettrodomestici e dotazioni (Legge della Vicinanza & Regione Comune di Gestalt):
 * aiuta lo staff a spuntare in 10 secondi cosa è realmente presente in casa o al campo.
 */
export const KITCHEN_APPLIANCE_GROUPS: KitchenApplianceGroup[] = [
    {
        id: 'cottura',
        title: 'Cottura ed elettrodomestici caldi',
        subtitle: 'Abilitano ricette al forno, alla piastra o fritte',
        items: [
            { id: 'forno', label: 'Forno', hint: 'Patate, straccetti, gateau, rustici' },
            { id: 'microonde', label: 'Microonde', hint: 'Scaldare latte, brodi e piatti pronti' },
            { id: 'friggitrice', label: 'Friggitrice / ad aria', hint: 'Cotolette, patatine stick, polpette' },
            { id: 'piastra_griglia', label: 'Piastra / Griglia', hint: 'Pollo, hamburger, pancake e crepes' },
            { id: 'fuoco_legna', label: 'Fuoco a legna / Brace', hint: 'Cotture alla brace o trapper' },
        ],
    },
    {
        id: 'freddo',
        title: 'Freddo, freezer e bevande',
        subtitle: 'Per surgelati, scorte fresche e colazioni rapide',
        items: [
            { id: 'congelatore', label: 'Congelatore / Freezer', hint: 'Bastoncini, patatine stick, ghiaccioli' },
            { id: 'frigo_portatile', label: 'Frigo portatile / Ghiacciaia', hint: 'Freschi in giornata al campo' },
            { id: 'bollitore', label: 'Bollitore / Macchina caffè', hint: 'Tè caldo veloce e caffè staff' },
        ],
    },
    {
        id: 'strumenti',
        title: 'Strumenti da cucina',
        subtitle: 'Utili per grandi numeri e prove di specialità',
        items: [
            { id: 'frullatore', label: 'Frullatore / Mixer', hint: 'Pastelle, passati, creme e tiramisù' },
            { id: 'pentola_grande', label: 'Pentoloni grandi', hint: 'Paste e zuppe in un solo turno' },
            { id: 'padella', label: 'Padelle / Tegami', hint: 'Frittate, cotolette, saltati' },
        ],
    },
];

export interface SpecialitaCuocoTemplate {
    id: string;
    label: string;
    nomeDefault: string;
    descrizione: string;
    categoria: RecipeCategory;
    momentiAdatti: MealType[];
    resaBasePorzioni: number;
    cottura: CookingMethod;
    attrezziRichiesti: KitchenEquipmentId[];
    conservazione: 'ambiente' | 'fresco_breve' | 'frigo';
    tempoPrepMin: number;
    tempoCotturaMin: number;
    svgMotif: RecipeDefinition['svgMotif'];
    ingredienti: RecipeIngredient[];
    passaggi: string[];
}

export const SPECIALITA_CUOCO_TEMPLATES: SpecialitaCuocoTemplate[] = [
    {
        id: 'spec_pancake',
        label: 'Pancake',
        nomeDefault: 'Pancake (Specialità Cuoco)',
        descrizione: 'Colazione o merenda speciale cucinata dai ragazzi per tutto il branco/reparto.',
        categoria: 'colazione',
        momentiAdatti: ['colazione', 'merenda'],
        resaBasePorzioni: 10,
        cottura: 'un_fuoco',
        attrezziRichiesti: ['padella'],
        conservazione: 'frigo',
        tempoPrepMin: 10,
        tempoCotturaMin: 20,
        svgMotif: 'colazione',
        ingredienti: [
            { ingredientId: 'farina_00', quantitaPerResa: 350, unita: 'g', statoMateriaPrima: 'crudo' },
            { ingredientId: 'latte_uht', quantitaPerResa: 500, unita: 'ml', statoMateriaPrima: 'netto' },
            { ingredientId: 'uova_fresche', quantitaPerResa: 4, unita: 'pz', statoMateriaPrima: 'netto' },
            { ingredientId: 'zucchero', quantitaPerResa: 80, unita: 'g', statoMateriaPrima: 'netto' },
            { ingredientId: 'lievito_dolci', quantitaPerResa: 1, unita: 'pz', statoMateriaPrima: 'netto' },
            { ingredientId: 'crema_cacao_nocciole', quantitaPerResa: 250, unita: 'g', statoMateriaPrima: 'netto' },
        ],
        passaggi: [
            'Mescola farina, zucchero e lievito in una ciotola capiente.',
            'Aggiungi uova e latte a filo sbattendo fino a ottenere una pastella liscia.',
            'Cuoci un mestolino alla volta in padella o piastra leggermente unta e servi con crema o marmellata.',
        ],
    },
    {
        id: 'spec_crepes',
        label: 'Crepes dolci',
        nomeDefault: 'Crepes dolci (Specialità Cuoco)',
        descrizione: 'Merenda o dolce di fine cena con crema alle nocciole o marmellata.',
        categoria: 'spuntino',
        momentiAdatti: ['merenda', 'colazione', 'cena'],
        resaBasePorzioni: 10,
        cottura: 'un_fuoco',
        attrezziRichiesti: ['padella'],
        conservazione: 'fresco_breve',
        tempoPrepMin: 10,
        tempoCotturaMin: 20,
        svgMotif: 'dolce',
        ingredienti: [
            { ingredientId: 'farina_00', quantitaPerResa: 300, unita: 'g', statoMateriaPrima: 'crudo' },
            { ingredientId: 'latte_uht', quantitaPerResa: 600, unita: 'ml', statoMateriaPrima: 'netto' },
            { ingredientId: 'uova_fresche', quantitaPerResa: 4, unita: 'pz', statoMateriaPrima: 'netto' },
            { ingredientId: 'crema_cacao_nocciole', quantitaPerResa: 300, unita: 'g', statoMateriaPrima: 'netto' },
        ],
        passaggi: [
            'Prepara la pastella con uova, latte e farina senza grumi.',
            'Cuoci crepes sottili su padella antiaderente o piastra e farcisci calde.',
        ],
    },
    {
        id: 'spec_tiramisu',
        label: 'Tiramisù',
        nomeDefault: 'Tiramisù (Specialità Cuoco)',
        descrizione: 'Dolce al cucchiaio preparato dai ragazzi (richiede frigorifero).',
        categoria: 'spuntino',
        momentiAdatti: ['merenda', 'cena'],
        resaBasePorzioni: 10,
        cottura: 'nessuna',
        attrezziRichiesti: ['frigo'],
        conservazione: 'frigo',
        tempoPrepMin: 20,
        tempoCotturaMin: 0,
        svgMotif: 'dolce',
        ingredienti: [
            { ingredientId: 'savoiardi', quantitaPerResa: 400, unita: 'g', statoMateriaPrima: 'netto' },
            { ingredientId: 'mascarpone', quantitaPerResa: 500, unita: 'g', statoMateriaPrima: 'netto' },
            { ingredientId: 'uova_fresche', quantitaPerResa: 4, unita: 'pz', statoMateriaPrima: 'netto' },
            { ingredientId: 'zucchero', quantitaPerResa: 120, unita: 'g', statoMateriaPrima: 'netto' },
            { ingredientId: 'cacao_solubile', quantitaPerResa: 60, unita: 'g', statoMateriaPrima: 'netto' },
            { ingredientId: 'latte_uht', quantitaPerResa: 300, unita: 'ml', statoMateriaPrima: 'netto' },
        ],
        passaggi: [
            'Lavora mascarpone e zucchero (con uova pastorizzate o panna se preferito) fino a crema liscia.',
            'Inzuppa i savoiardi nel latte e cacao e alterna gli strati in teglia.',
            'Tieni in frigorifero fino al momento di servire.',
        ],
    },
    {
        id: 'spec_cotolette',
        label: 'Cotolette fatte in casa',
        nomeDefault: 'Cotolette fatte in casa (Specialità Cuoco)',
        descrizione: 'Fettine di pollo impanate dai ragazzi con contorno di insalata.',
        categoria: 'secondo',
        momentiAdatti: ['pranzo', 'cena'],
        resaBasePorzioni: 10,
        cottura: 'forno',
        attrezziRichiesti: ['forno'],
        conservazione: 'frigo',
        tempoPrepMin: 20,
        tempoCotturaMin: 20,
        svgMotif: 'insalata',
        ingredienti: [
            { ingredientId: 'petto_pollo', quantitaPerResa: 1200, unita: 'g', statoMateriaPrima: 'crudo' },
            { ingredientId: 'uova_fresche', quantitaPerResa: 4, unita: 'pz', statoMateriaPrima: 'netto' },
            { ingredientId: 'pangrattato', quantitaPerResa: 350, unita: 'g', statoMateriaPrima: 'netto' },
            { ingredientId: 'olio_evo', quantitaPerResa: 100, unita: 'ml', statoMateriaPrima: 'netto' },
            { ingredientId: 'insalata_mista', quantitaPerResa: 500, unita: 'g', statoMateriaPrima: 'netto' },
        ],
        passaggi: [
            'Passa le fettine di pollo nell’uovo sbattuto e poi nel pangrattato.',
            'Cuoci in forno su carta forno con un filo d’olio a 200°C per 18–20 minuti (o in padella/friggitrice).',
            'Servi calde con insalata fresca.',
        ],
    },
    {
        id: 'spec_rustici',
        label: 'Rustici di pasta sfoglia',
        nomeDefault: 'Rustici sfogliati (Specialità Cuoco)',
        descrizione: 'Salatini caldi di pasta sfoglia con prosciutto o würstel e mozzarella.',
        categoria: 'spuntino',
        momentiAdatti: ['merenda', 'cena'],
        resaBasePorzioni: 10,
        cottura: 'forno',
        attrezziRichiesti: ['forno'],
        conservazione: 'frigo',
        tempoPrepMin: 15,
        tempoCotturaMin: 20,
        svgMotif: 'panino',
        ingredienti: [
            { ingredientId: 'pasta_sfoglia', quantitaPerResa: 3, unita: 'pz', statoMateriaPrima: 'netto' },
            { ingredientId: 'wurstel', quantitaPerResa: 500, unita: 'g', statoMateriaPrima: 'netto' },
            { ingredientId: 'mozzarella', quantitaPerResa: 300, unita: 'g', statoMateriaPrima: 'netto' },
        ],
        passaggi: [
            'Srotola la pasta sfoglia, farcisci a quadrotti o rotolini con würstel e mozzarella.',
            'Inforna a 190°C per circa 18–20 minuti fino a doratura.',
        ],
    },
    {
        id: 'spec_mela_ciocco',
        label: 'Mele al cioccolato',
        nomeDefault: 'Mele al cioccolato / caramellate (Specialità Cuoco)',
        descrizione: 'Merenda o dolce veloce di frutta con crema al cacao.',
        categoria: 'spuntino',
        momentiAdatti: ['merenda', 'cena'],
        resaBasePorzioni: 10,
        cottura: 'nessuna',
        attrezziRichiesti: [],
        conservazione: 'ambiente',
        tempoPrepMin: 15,
        tempoCotturaMin: 0,
        svgMotif: 'frutta',
        ingredienti: [
            { ingredientId: 'mele', quantitaPerResa: 1500, unita: 'g', statoMateriaPrima: 'lordo' },
            { ingredientId: 'crema_cacao_nocciole', quantitaPerResa: 250, unita: 'g', statoMateriaPrima: 'netto' },
            { ingredientId: 'zucchero', quantitaPerResa: 80, unita: 'g', statoMateriaPrima: 'netto' },
        ],
        passaggi: [
            'Lava e taglia le mele a spicchi o bastoncini.',
            'Decora con crema al cacao intiepidita o zucchero caramellato e servi subito.',
        ],
    },
];
