import { BrancaType } from '@/types';

export type { BrancaType };

export type AttivitaTipo =
    | 'caccia'
    | 'volo'
    | 'uscita'
    | 'vdb'
    | 'campo_eg'
    | 'impresa'
    | 'hike'
    | 'pasto_comune'
    | 'route'
    | 'campo_rs'
    | 'servizio'
    | 'altro';

export type CookingMode = 'centralizzata' | 'squadriglie' | 'tappe_route';
export type PurchasingMode = 'unica' | 'per_unita';

export type MealType = 'colazione' | 'spuntino' | 'pranzo' | 'merenda' | 'cena' | 'extra';
export type MealSource = 'cucina_noi' | 'sacco_nostro' | 'portato_casa' | 'struttura' | 'nessun_pasto';
export type UnitSharingMode = 'comune' | 'stesso_menu' | 'menu_diversi';

export type KitchenProfile =
    | 'casa_attrezzata'
    | 'cucina_campo'
    | 'angoli_squadriglia'
    | 'fornellino'
    | 'senza_cottura';

export type CookingMethod = 'nessuna' | 'fornellino' | 'un_fuoco' | 'due_fuochi' | 'forno';

export type KitchenEquipmentId =
    | 'fornello'
    | 'fornellone'
    | 'fuoco_legna'
    | 'forno'
    | 'microonde'
    | 'friggitrice'
    | 'congelatore'
    | 'piastra_griglia'
    | 'frullatore'
    | 'bollitore'
    | 'pentola_grande'
    | 'padella'
    | 'frigo'
    | 'frigo_portatile'
    | 'acqua_potabile'
    | 'borracce_taniche'
    | 'tavolo_campo';

export type FieldActivityPresetId =
    | 'uscita_natura'
    | 'hike_squadriglia'
    | 'hike_capi'
    | 'hike_rs'
    | 'serata_fiesta'
    | 'personalizzata';

export type FieldActivityMealEffect =
    | 'pranzo_sacco_leggero'
    | 'giornata_hike_zaino'
    | 'cena_festa_veloce'
    | 'solo_promemoria';

export interface PlannedFieldActivity {
    id: string;
    presetId: FieldActivityPresetId;
    titolo: string;
    date: string; // YYYY-MM-DD
    endDate?: string;
    mealEffect: FieldActivityMealEffect;
    note?: string;
}

export type AllergenId =
    | 'glutine'
    | 'crostacei'
    | 'uova'
    | 'pesce'
    | 'arachidi'
    | 'soia'
    | 'latte'
    | 'lattosio'
    | 'frutta_a_guscio'
    | 'sedano'
    | 'senape'
    | 'sesamo'
    | 'solfiti'
    | 'lupini'
    | 'molluschi';

export type ConstraintSeverity = 'obbligatoria' | 'scelta' | 'preferenza';
export type AllergenPresenceStatus = 'presente' | 'possibili_tracce' | 'dato_mancante' | 'verificato_prodotto';

export type UnitType = 'g' | 'kg' | 'ml' | 'l' | 'pz' | 'qb';
export type RawState = 'crudo' | 'cotto' | 'sgocciolato' | 'netto' | 'lordo';

export type Department =
    | 'Ortofrutta'
    | 'Pane e forno'
    | 'Dispensa'
    | 'Frigo e latticini'
    | 'Banco fresco'
    | 'Bevande'
    | 'Materiale di consumo';

export type StorageReq = 'ambiente' | 'fresco' | 'frigo' | 'surgelato';
export type PriceOrigin = 'inserito' | 'storico_gruppo' | 'stima_indicativa' | 'mancante';

export interface PackFormat {
    label: string;
    contenutoUtile: number;
    unitaContenuto: 'g' | 'ml' | 'pz';
    pesoLordoGrams?: number;
    prezzoIndicativoCentesimi?: number;
}

export interface IngredientCatalogItem {
    id: string;
    nome: string;
    reparto: Department;
    unitaBase: 'g' | 'ml' | 'pz';
    statoDefault: RawState;
    conservazione: StorageReq;
    trasportabileZaino: boolean;
    pesoPerUnitaBaseGrams?: number; // per ml/pz solo se noto esplicitamente (es. 1 uovo ~ 60 g)
    formati: PackFormat[];
    sfuso?: {
        abilitato: boolean;
        passo: number;
        unita: 'g' | 'ml' | 'pz';
        prezzoPerUnitaBaseCentesimi?: number;
    };
    allergeni: Partial<Record<AllergenId, AllergenPresenceStatus>>;
    ruoliVarieta: Array<'cereale' | 'proteina' | 'legume' | 'ortaggio' | 'frutta' | 'acqua' | 'condimento'>;
    isCondimento?: boolean;
    isNonFood?: boolean;
    dietaCompatibilita?: {
        vegetariano: boolean;
        vegano: boolean;
        noMaiale: boolean;
    };
}

export interface RecipeIngredient {
    ingredientId: string;
    nomeLibero?: string;
    repartoLibero?: Department;
    quantitaPerResa: number | null;
    unita: UnitType | '';
    statoMateriaPrima: RawState;
    note?: string;
    allergenOverride?: Partial<Record<AllergenId, AllergenPresenceStatus>>;
    isOpzionale?: boolean;
}

export type RecipeCategory =
    | 'colazione'
    | 'spuntino'
    | 'pranzo_al_sacco'
    | 'primo'
    | 'secondo'
    | 'piatto_unico'
    | 'contorno'
    | 'frutta'
    | 'dolce'
    | 'extra';

export type MealCourseRole = 'primo' | 'secondo' | 'contorno' | 'frutta' | 'dolce';

export interface RecipeDefinition {
    id: string;
    version: number;
    nome: string;
    descrizioneBreve: string;
    categoria: RecipeCategory;
    momentiAdatti: MealType[];
    resaBasePorzioni: number;
    ingredienti: RecipeIngredient[];
    passaggi: string[];
    tempoPrepMin: number;
    tempoCotturaMin: number;
    maxPorzioniPerLotto: number | null;
    cottura: CookingMethod;
    unaPentola: boolean;
    attrezziRichiesti: KitchenEquipmentId[];
    acquaPreparazioneMlPerPorzione: number;
    trasportabile: boolean;
    conservazione: 'ambiente' | 'fresco_breve' | 'frigo';
    richiedeAcquaPotabile: boolean;
    svgMotif: 'colazione' | 'pasta' | 'legumi' | 'panino' | 'frutta' | 'insalata' | 'zuppa' | 'dolce';
    isGroupRecipe?: boolean;
    isSpecialitaCuoco?: boolean;
    propostoDa?: string;
    isFacileVeloce?: boolean;
    isDraftIncomplete?: boolean;
    missingDataReasons?: string[];
}

export interface AttendanceCountsLC {
    lupetti: number;
    vecchiLupi: number;
    rsServizio: number;
    cambusieri: number;
    ospiti: number;
}

export interface SquadrigliaUnit {
    id: string;
    nome: string;
    ragazzi: number;
    isAltaSquadriglia?: boolean;
}

export interface AttendanceCountsEG {
    squadriglie: SquadrigliaUnit[];
    altaSquadrigliaSubsetCount: number;
    staff: number;
    cambusieri: number;
    ospiti: number;
}

export interface AttendanceCountsRS {
    rs: number;
    capi: number;
    ospiti: number;
    portatoriSelezionati: number;
}

export interface AttendanceCountsGeneric {
    partecipanti: number;
    capi: number;
    ospiti: number;
}

export interface AttendanceException {
    id: string;
    count: number;
    unitId?: string;
    tipo: 'salta_pasto' | 'arriva_dopo' | 'parte_prima';
    singleDate?: string;
    singleMeal?: MealType;
    fromDate?: string;
    fromMeal?: MealType;
    toDate?: string;
    toMeal?: MealType;
    nota?: string;
}

export interface MealSlotConfig {
    id: string;
    date: string; // YYYY-MM-DD
    meal: MealType;
    source: MealSource;
    unitSharing: UnitSharingMode;
    partialCookedCount?: number | null;
    partialExternalCount?: number | null;
}

export interface KitchenEquipmentLink {
    attrezzoId: string;
    nome: string;
    quantita: number;
    status: string;
    requiresConfirmation: boolean;
    mappedEquipment?: KitchenEquipmentId;
}

export interface KitchenConfig {
    profile: KitchenProfile;
    fuochiCount: number;
    capienzaPentolaPorzioni: number | null;
    hasFrigo: boolean | 'da_confermare';
    hasAcquaPotabile: boolean | 'da_confermare';
    divietoFuochi: boolean;
    tempoMaxMin: number | null;
    cuochiCount: number;
    attrezziConfermati: KitchenEquipmentId[];
    inventarioLinks: KitchenEquipmentLink[];
    unitOverrides?: Record<string, Partial<Omit<KitchenConfig, 'unitOverrides' | 'inventarioLinks'>>>;
}

export interface RouteStageConfig {
    id: string;
    ordine: number;
    titolo: string;
    dateStart: string;
    dateEnd: string;
    rifornimentoWindowId?: string;
    negozioNome?: string;
    acquaPotabile: 'confermata' | 'incerta' | 'assente';
    cucina: KitchenProfile;
    divietoFuochi: boolean;
    tempoMaxMin: number | null;
    hasFrigo: boolean;
}

export interface DietaryRequirement {
    id: string;
    severity: ConstraintSeverity;
    label: string;
    allergenIds: AllergenId[];
    excludedIngredientIds: string[];
    dietFlag?: 'vegetariano' | 'vegano' | 'no_maiale';
    count: number;
    unitId?: string;
    requiresSeparatePrep: boolean;
}

export interface ConstraintOverlap {
    id: string;
    count: number;
    requirementIds: string[];
    confirmed: boolean;
}

export interface DietaryLot {
    lotKey: string;
    label: string;
    count: number;
    activeRequirements: DietaryRequirement[];
    allergenExclusions: AllergenId[];
    excludedIngredients: string[];
    dietFlags: Array<'vegetariano' | 'vegano' | 'no_maiale'>;
    requiresSeparatePrep: boolean;
    isBase: boolean;
}

export interface ShoppingWindow {
    id: string;
    label: string;
    date: string;
    beforeDate?: string;
    beforeMeal?: MealType;
    isPartenza?: boolean;
    negozioIds: string[];
}

export interface StoreDef {
    id: string;
    nome: string;
    tipologia: 'supermercato' | 'forno' | 'ortofrutta' | 'mercato' | 'altro' | 'decido_dopo';
}

export interface PantryEntry {
    id: string;
    ingredientId: string;
    quantita: number;
    unita: UnitType;
    statoMateriaPrima: RawState;
    scadenzaDate?: string;
    unitId?: string;
    trasferibile: boolean;
}

export interface ManualShoppingExtra {
    id: string;
    nome: string;
    reparto: Department;
    quantita: number;
    unita: UnitType;
    finestraId: string;
    negozioId?: string;
    prezzoUnitarioCentesimi?: number | null;
    prezzoOrigine: PriceOrigin;
    isNonFood: boolean;
}

export interface PersistedShoppingRowState {
    chiaveRiga: string;
    id?: string;
    preso: boolean;
    quantitaPresaConfezioni: number;
    quantitaPresaUnita: number;
    prezzoUnitarioCentesimi: number | null;
    prezzoOrigine: PriceOrigin;
    negozioId?: string | null;
    formatoIndex?: number;
    verificaEtichettaFatta: boolean;
    assegnatoA?: string | null;
    rigaRevisione: number;
    lastOpId?: string | null;
}

export interface MealCourseAssignment {
    courseId: string;
    courseRole?: MealCourseRole;
    recipeId: string;
    recipeVersion: number;
    recipeSnapshot?: RecipeDefinition; // pinned snapshot so catalog edits never break past plans
    lotOverrides?: Record<string, { recipeId: string; recipeVersion: number; recipeSnapshot?: RecipeDefinition }>;
    yieldOverridePorzioni?: number;
    locked?: boolean;
    reasonText?: string;
}

export interface MealSlotAssignment {
    slotId: string;
    date: string;
    meal: MealType;
    unitId: string; // 'comune' or squadrigliaId
    courses: MealCourseAssignment[];
    locked?: boolean;
    blockingIssue?: string;
}

export interface CambusaPlanConfig {
    cookingMode: CookingMode;
    purchasingMode: PurchasingMode;
    locationSnapshot?: {
        id: string;
        name: string;
        hasEquippedKitchen?: boolean;
        hasRefectory?: boolean;
        hasWaterPoints?: boolean;
        restrictions?: string[];
    };
    eventoSnapshot?: {
        id: string;
        titolo: string;
        dataInizio: string;
        dataFine?: string;
        oraInizio?: string;
        oraFine?: string;
        branca: string;
        luogo?: string;
    };
    presenze: {
        lc: AttendanceCountsLC;
        eg: AttendanceCountsEG;
        rs: AttendanceCountsRS;
        generic: AttendanceCountsGeneric;
    };
    eccezioni: AttendanceException[];
    pasti: MealSlotConfig[];
    attivitaProgrammate?: PlannedFieldActivity[];
    defaultMainCourses?: MealCourseRole[];
    cucina: KitchenConfig;
    tappe: RouteStageConfig[];
    finestreSpesa: ShoppingWindow[];
    negozi: StoreDef[];
    dispensa: PantryEntry[];
    extraManuali: ManualShoppingExtra[];
    marginPercent: number; // default 0
    budgetCentesimi: number | null;
    budgetModalita: 'totale' | 'per_persona';
    budgetPersoneRiferimento: number | null;
    proposalSeed: number;
    menuAssignments: MealSlotAssignment[];
    customPriceOverrides: Record<string, { prezzoCentesimi: number; origine: PriceOrigin; formatoIndex?: number }>;
    shoppingRowStates: Record<string, PersistedShoppingRowState>;
}

export interface CambusaReservedConstraints {
    verificaStaffStato: 'da_verificare' | 'confermata';
    verificaStaffAt?: string | null;
    verificaStaffBy?: string | null;
    vincoli: DietaryRequirement[];
    sovrapposizioni: ConstraintOverlap[];
}

export interface CambusaPlan {
    id: string;
    groupId: string;
    createdBy: string;
    eventoId?: string | null;
    locationId?: string | null;
    titolo: string;
    branca: BrancaType;
    attivitaTipo: AttivitaTipo;
    dataInizio: string;
    dataFine: string;
    stato: 'bozza' | 'confermato' | 'in_spesa' | 'in_campo' | 'archiviato';
    revisione: number;
    clientRequestId?: string;
    configurazione: CambusaPlanConfig;
    vincoliRiservati: CambusaReservedConstraints;
    createdAt: string;
    updatedAt: string;
}

export interface ShoppingItemDestination {
    slotId: string;
    date: string;
    meal: MealType;
    recipeName: string;
    unitId: string;
    unitName: string;
    lotKey: string;
    lotLabel: string;
    quantitaDose: number;
    unita: UnitType;
}

export interface ShoppingItemCalculated {
    chiaveRiga: string;
    persistedId?: string;
    finestraId: string;
    finestraLabel: string;
    negozioId: string | null;
    reparto: Department;
    ingredienteId: string | null;
    nome: string;
    isManuale: boolean;
    isNonFood: boolean;
    lotKey: string;
    lotLabel: string;
    purchasingUnitId: string;
    purchasingUnitName: string;
    unita: UnitType;
    statoMateriaPrima: RawState;
    fabbisognoLordo: number;
    dispensaAllocata: number;
    avanzoPreAllocato: number;
    fabbisognoNetto: number;
    formatoScelto: PackFormat | null;
    formatiDisponibili: PackFormat[];
    formatoMissing: boolean;
    confezioniRichieste: number;
    residuoConfezione: number;
    quantitaPresaConfezioni: number;
    quantitaPresaUnita: number;
    preso: boolean;
    statoRiga: 'da_comprare' | 'parziale' | 'preso' | 'gia_acquistato_avanza' | 'serve_ancora' | 'aggiunto';
    prezzoUnitarioCentesimi: number | null;
    prezzoOrigine: PriceOrigin;
    costoStimatoRigaCentesimi: number | null;
    costoGiaAcquistatoCentesimi: number;
    costoAncoraDaComprareCentesimi: number | null;
    requisitiProdotto: string[];
    verificaEtichettaRichiesta: boolean;
    verificaEtichettaFatta: boolean;
    destinazioni: ShoppingItemDestination[];
    rigaRevisione: number;
    pesoNettoGrams: number | null;
    pesoLordoGrams: number | null;
    pesoMancante: boolean;
    warnings: string[];
}

export interface ShoppingSummary {
    items: ShoppingItemCalculated[];
    giaAcquistatoCentesimi: number;
    ancoraDaComprareCentesimi: number;
    totalePrevistoCentesimi: number;
    prezziMancantiCount: number;
    budgetTotaleCentesimi: number | null;
    budgetDisponibileCentesimi: number | null;
    budgetSforato: boolean;
    budgetNonDichiarabile: boolean;
    personeRiferimentoBudget: number;
}

export interface SquadrigliaDistributionRow {
    ingredienteId: string | null;
    nome: string;
    unita: UnitType;
    totaleNecessario: number;
    confezioniTotali: number;
    residuoTotale: number;
    perUnita: Array<{
        unitId: string;
        unitName: string;
        quantita: number;
        confezioni: number;
        lotSegregato: boolean;
        requisiti: string[];
    }>;
    indivisibileAvviso?: string;
}

export interface RouteStageLoadSummary {
    stageId: string;
    titolo: string;
    dateStart: string;
    dateEnd: string;
    finestraId: string | null;
    pesoAlimentiPartenzaGrams: number;
    pesoResiduoPrimaRifornimentoGrams: number;
    pesoNuovoCaricoGrams: number;
    pesoTotaleTrasportatoGrams: number;
    portatoriCount: number;
    pesoMedioPerPortatoreGrams: number;
    pesoImballoStimatoGrams: number;
    pesoParziale: boolean;
    datiPesoMancantiCount: number;
    notaEsclusioni: string;
}

export interface VarietyObservation {
    id: string;
    tipo: 'info' | 'suggerimento';
    testo: string;
    denominatore?: string;
    azioneSuggerita?: {
        label: string;
        slotId: string;
        unitId: string;
        actionType: 'add_contorno' | 'swap_recipe';
        recipeId: string;
        deltaPrezzoCentesimi: number | null;
        deltaConfezioni: number;
        deltaPesoGrams: number | null;
    };
}

export interface VarietyReport {
    pastiGestitiPrincipali: number;
    giorniTotali: number;
    giorniParziali: string[];
    verdureInPastiPrincipali: number;
    fruttaInMomenti: number;
    fontiProteicheDistinte: string[];
    osservazioni: VarietyObservation[];
    comeValutiamo: string[];
}

export interface PlanIssue {
    id: string;
    severity: 'bloccante' | 'attenzione';
    titolo: string;
    descrizione: string;
    targetStep?: number;
    targetView?: 'menu' | 'spesa' | 'campo' | 'modifica';
    slotId?: string;
}
