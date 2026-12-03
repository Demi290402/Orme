export interface User {
    id: string;
    firstName: string;
    lastName: string;
    nickname: string;
    email: string;
    password: string;
    profilePicture?: string;
    coverImage?: string;
    scoutCode?: string; // Codice Socio
    points: number;
    level: number;
    badges: string[]; // Badge IDs
    locationsAdded: number;
    contributionsApproved: number;
    validationsGiven: number;
    rsLocationsAdded: number;
    pricingInfoAdded: number;
    coordinateInfoAdded: number;
    websiteInfoAdded: number;
    // Passive gamification counters
    verbaliRead: number;
    locationsSearched: number;
    eventiAggiunti: number;
    searchesLC: number;
    searchesEG: number;
    searchesRS: number;
    searchesCoCa: number;
    searchesGruppo: number;
    verbaliReadIds: string[];
    storicoItemsAdded: number;
    reviewsAdded: number;
    // Inventory Gamification
    inventoryUpdates?: number;
    inventoryAudits?: number;
    // Multi-tenancy
    region?: string;
    scoutZone?: string;
    groupName?: string;
    groupId?: string;
    // CoCa Membership & Governance
    membershipStatus?: MembershipStatus;
    groupRole?: GroupRole;
    cocaApprovals?: string[];
    hasValidPin?: boolean;
    
    // Storico Formazione
    formazione?: CorsoFormazione[];
    hasNominaCapo?: boolean;

    // Storico punti per Comunità Capi (memorizza i punti accumulati in ciascun gruppo scout)
    groupPoints?: Record<string, number>;
    notificationPreferences?: UserNotificationPreferences;
    notificationTone?: string;
}

export type NotificationCategory = 'verbali' | 'lista_attesa' | 'richiesta_accesso' | 'aggiornamento_luoghi';
export type NotificationChannelPref = 'entrambe' | 'in_app' | 'email' | 'disattivo';
export type UserNotificationPreferences = Record<NotificationCategory, NotificationChannelPref>;

export const DEFAULT_NOTIFICATION_PREFERENCES: UserNotificationPreferences = {
    verbali: 'entrambe',
    richiesta_accesso: 'entrambe',
    lista_attesa: 'disattivo',
    aggiornamento_luoghi: 'disattivo',
};

export type MembershipStatus = 'attivo' | 'in_attesa' | 'uscito';
export type GroupRole = 'capo_gruppo' | 'capo';

export interface GroupInvite {
    id: string;
    groupId: string;
    codeHint: string;
    createdAt: string;
    expiresAt: string;
    maxUses: number;
    usesCount: number;
    revokedAt?: string | null;
}

export interface LocationPrivateContacts {
    locationId: string;
    contacts: LocationContact[];
    email?: string;
    emails?: string[];
}

export type TipoCorso = 'CFT' | 'CFM LC' | 'CFM EG' | 'CFM RS' | 'CFA' | 'Campo Bibbia' | 'CAM LC' | 'CAM EG' | 'CAM RS';

export interface CorsoFormazione {
    corso: TipoCorso;
    anno: number;
    mese?: number; // facoltativo
}

export interface MembroCoCa {
    id: string;
    groupId: string;
    nome: string;
    branca: string;
    brancheSecondarie?: string[]; // additional branche (e.g. ['CoCa'] for CG serving in branca)
    ruoli: string[];
    userId?: string;
    attivo?: boolean; // true = censimento attivo, false = capo storico/servizio concluso
}

export interface Ospite {
    nome: string;
    ruolo?: string;
}

export interface PuntoODG {
    id: string;
    titolo: string;
    contenuto: string;
    note?: string;
}

export interface CassaMovimento {
    id: string;
    branca: string;
    tipo: 'Versamento' | 'Ricevuta';
    importo: number;
    note: string;
}

export interface RitornoCoCa {
    id?: string;
    branca: string;
    tipo?: 'Branca' | 'Membro';
    contenuto: string;
}

export interface PostoAzione {
    id: string;
    chiIds: string[];  // IDs of MembroCoCa assigned to this task
    cosa: string;
    quando: string;
}

export interface DataImportante {
    id: string;
    dataInizio: string;
    dataFine?: string;
    evento: string;
    branca: string;
    luogo?: string;
    note?: string;
}

export interface Verbale {
    id: string;
    groupId: string;
    numero: number;
    annoScout?: number; // Anno iniziale dell'anno associativo scout (es. 2024 per "2024 — 2025")
    titolo: string;
    data: string;
    luogo: string;
    oraInizio: string;
    oraFine: string;
    presenti: string[]; // IDs di MembroCoCa
    assenti: string[];
    ritardi: string[]; // IDs di MembroCoCa
    presentiNomi?: Record<string, string>; // Snapshot storico { [id]: nome } immutabile
    usciteAnticipate: { membroId: string; ora: string }[];
    ospiti: Ospite[];
    odg: PuntoODG[];
    cassa: CassaMovimento[];
    ritorni: RitornoCoCa[];
    dateImportanti: DataImportante[];
    postiAzione: PostoAzione[];
    prossimiImpegni: DataImportante[];
    varie: string;
    sezioniAttive: string[];
    createdAt: string;
    createdBy: string; // User ID
    createdByName?: string; // User Nickname or Name
    updatedAt?: string;
    lastModifiedBy?: string; // User ID
    lastModifiedByUsername?: string; // Username for display
}

export type Restriction =
    | 'Acqua non potabile'
    | 'Fuochi solo su braciere'
    | 'No fuochi di bivacco'
    | 'No tende'
    | 'No riscaldamento'
    | 'Accesso difficile veicoli'
    | 'Gestore invadente'
    | 'Acqua ed elettricità limitate'
    | 'Altro'
    | `Regole Silenzio: ${string}`
    | string;

export interface PricingInfo {
    basePrice: number;
    unit: 'per_night' | 'per_day';
    target?: 'per_person' | 'per_group'; // A persona (pro capite) o a gruppo (tariffa fissa totale)
    description: string; // Explanations for kitchen use, partial days, etc.
}

export type ActivityType =
    | 'Caccia invernale'
    | 'Caccia primaverile'
    | 'Caccia giungla'
    | 'Caccia di Accettazione'
    | 'Vacanze di Branco'
    | 'Campo invernale'
    | 'Campo primaverile'
    | 'San Giorgio'
    | 'Campo estivo'
    | 'Route invernale'
    | 'Route primaverile'
    | 'Route estiva'
    | 'Pernotto comunità capi'
    | 'Uscita di apertura'
    | 'Campo di gruppo';

export interface LocationContact {
    type: 'phone' | 'whatsapp' | 'email' | 'facebook' | 'instagram' | 'other';
    value: string;
    name?: string;       // Nome referente / proprietario (es. "Mario Rossi")
    role?: string;       // Ente / Gruppo Scout / Associazione / Ruolo (es. "Gruppo Scout Agesci Bari 1", "Comune", "Custode")
    notes?: string;      // Note o orari (es. "Chiamare ore serali", "Solo messaggi")
    isWhatsapp?: boolean; // Se abilitato a WhatsApp
}

export interface LocationReview {
    id: string;
    locationId: string;
    userId: string;
    userNickname?: string;
    userProfilePicture?: string;
    
    // Ratings (1-5, null if skipped)
    ombra?: number;
    acquaPotabile?: boolean;
    legna?: number;
    fuochi?: boolean;
    suolo?: number;
    servizi?: number;
    prezzo?: number;
    sicurezza?: number;
    isolamento?: number;
    
    commento?: string;
    createdAt: string;
}

export interface Location {
    id: string;
    name: string;
    region: string;
    province: string;
    commune: string;
    address?: string;
    contacts: LocationContact[];
    activities: ActivityType[];
    quickNote: string;

    // Optional
    coordinates?: { lat: number; lng: number };
    beds?: number; // Posti letto effettivi (brandine/letti con materasso forniti)
    accantonamentoCapacity?: number; // Posti in accantonamento a terra con stuoino e sacco a pelo
    bathrooms?: number;
    hasTents: boolean;
    hasRefectory: boolean;
    hasRoverService: boolean;
    hasChurch: boolean;
    hasGreenSpace: boolean;
    hasEquippedKitchen: boolean; // Renamed from hasCookware
    hasPoles: boolean;
    hasDisabledAccess: boolean;
    hasHeating?: boolean; // Presenza impianto riscaldamento
    hasWaterPoints?: boolean; // Presenza fontanelle e/o punti d'acqua sul posto
    truckDistance?: string; // Distanza punto scarico camion/furgone dalla struttura o campo

    // Attenzioni (Precautions)
    hasPastures?: boolean;
    hasInsects?: boolean;
    hasDiseases?: boolean;
    hasLittleShade?: boolean;
    hasVeryBusyArea?: boolean;
    otherAttention?: string;

    otherLogistics?: string;
    roverServiceDescription?: string;
    restrictions: Restriction[];
    otherRestrictions?: string;
    website?: string;
    facebook?: string; // Profilo o pagina Facebook della struttura
    instagram?: string; // Profilo Instagram della struttura
    email?: string;
    emails?: string[]; // Indirizzi email multipli per la struttura
    description?: string;
    pricing?: PricingInfo; // New field
    googleMapsLink?: string;

    // Aggregate Ratings & Stats
    avgRating: number;
    reviewsCount: number;
    priceCategory: number; // 0: N/D, 1: €, 2: €€, 3: €€€
    viewsCount?: number; // Numero totale di visite / visualizzazioni della scheda su Orme

    // Metadata
    lastUpdatedAt: string; // ISODate
    lastUpdatedBy: string; // User ID or Nickname
    availabilityStatus: 'available' | 'maintenance' | 'closed';
}

export interface Proposal {
    id: string;
    type: 'update' | 'delete';
    locationId: string;
    locationName: string; // Snapshot for delete display
    proposerId: string;
    timestamp: string;
    changes?: Partial<Location>; // Optional for delete
    approvals: string[]; // User IDs who approved
    rejections: string[]; // User IDs who rejected
    status: 'pending' | 'approved' | 'rejected' | 'superseded';
}

export interface InventarioLuogo {
    id: string;
    groupId: string;
    name: string;
    description?: string;
    color: string;
    icon: string;
    createdAt?: string;
    updatedAt?: string;
}

export type AttrezzoStatus = 'disponibile' | 'danneggiato' | 'in_manutenzione' | 'perso';

export interface InventarioAttrezzo {
    id: string;
    groupId: string;
    name: string;
    category: string; // e.g. Pioneering, Camping, Kitchen, Safety, Stationery, etc.
    description?: string;
    tags: string[];
    status: AttrezzoStatus;
    luogoId: string | null; // references InventarioLuogo.id
    imageUrl?: string;
    quantity: number;
    isDangerous: boolean;
    isConsumable: boolean;
    lastCheckedAt?: string;
    lastCheckedBy?: string; // User UUID
    createdAt?: string;
    updatedAt?: string;
}

export interface EventoAttrezzoRelation {
    eventoId: string;
    attrezzoId: string;
    quantity: number;
    checkedOut: boolean;
    checkedIn: boolean;
    attrezzo?: InventarioAttrezzo;
}

export type BrancaType = 'L/C' | 'E/G' | 'R/S' | 'Gruppo' | 'CoCa';

export interface BilancioMovimento {
    id: string;
    groupId: string;
    titolo: string;
    importo: number;
    tipo: 'entrata' | 'uscita';
    branca: BrancaType;
    categoria?: string;
    data: string; // YYYY-MM-DD
    note?: string;
    createdBy?: string;
    createdAt?: string;
}

export interface ListaAttesa {
    id: string;
    groupId: string;
    nomeGenitore: string;
    telefonoGenitore: string;
    nomeRagazzo: string;
    cognomeRagazzo: string;
    dataNascita: string; // YYYY-MM-DD
    classe: string;
    dataIscrizione: string; // YYYY-MM-DD
    note?: string;
    createdAt?: string;
}

export type FormBlockType = 'question' | 'title_desc' | 'image' | 'section';
export type QuestionType = 'short_text' | 'paragraph' | 'multiple_choice' | 'checkboxes' | 'dropdown' | 'date';

export type CoreFieldKey = 'nomeRagazzo' | 'cognomeRagazzo' | 'dataNascita' | 'classe' | 'nomeGenitore' | 'telefonoGenitore' | 'note';

export interface FormQuestion {
    id: string;
    type: 'question';
    questionType: QuestionType;
    title: string;
    description?: string;
    required: boolean;
    options?: string[];
    hasOtherOption?: boolean;
    imageUrl?: string;
    isCoreField?: boolean;
    coreMapping?: CoreFieldKey;
}

export interface FormTitleDesc {
    id: string;
    type: 'title_desc';
    title: string;
    description: string;
}

export interface FormImage {
    id: string;
    type: 'image';
    imageUrl: string;
    title?: string;
}

export interface FormSection {
    id: string;
    type: 'section';
    title: string;
    description?: string;
}

export type FormBlock = FormQuestion | FormTitleDesc | FormImage | FormSection;

export interface ImpostazioniIscrizione {
    groupId: string;
    formTitle: string;
    welcomeTitle: string;
    descriptionText: string;
    footerText: string;
    bannerUrl: string;
    successTitle: string;
    successMessage: string;
    disclaimerText: string;
    formSchema?: FormBlock[];
    isOpen?: boolean;
    openFrom?: string | null;
    openUntil?: string | null;
    createdAt?: string;
}

export interface PrezzoStoricoTrasporto {
    id: string;
    companyId: string;
    pricePerPerson: number;
    createdAt: string;
}

export interface ServizioTrasporto {
    id: string;
    groupId: string;
    companyName: string;
    contactName?: string;
    phone?: string;
    email?: string;
    departureRegion: string;
    departureProvince?: string;
    departureCommune: string;
    departureAddress?: string;
    capacity: number;
    pricePerPerson?: number | null;
    basePrice?: number | null; // Preventivo
    km?: number | null;
    numeroPersone?: number | null;
    notes?: string;
    createdAt?: string;
    prezziStorici?: PrezzoStoricoTrasporto[];
}
