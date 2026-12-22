import { Location } from '@/types';
import {
    ALL_ITALIAN_PROVINCES,
    CODE_TO_PROVINCE,
    HISTORICAL_CODE_TO_PROVINCE,
    ITALIAN_REGIONS,
    PROVINCE_TO_CODE,
} from './constants';
import { getStalenessInfo } from './utils';
import { extractCoordsFromMapsUrl } from './geo';

export type OvernightMode = 'any' | 'beds' | 'accantonamento' | 'tents';

export type SearchMatchStatus = 'confirmed' | 'candidate';

export interface SearchFilterState {
    searchTerm: string;
    viewMode: 'list' | 'map';
    selectedRegions: string[];
    selectedProvinces: string[];
    participants: number | null;
    overnightMode: OvernightMode;
    hasTents: boolean;
    hasBeds: boolean;
    minBeds: number | null;
    hasAccantonamento: boolean;
    minAccantonamento: number | null;
    hasEquippedKitchen: boolean;
    hasGreenSpace: boolean;
    hasWaterPoints: boolean;
    hasHeating: boolean;
    hasDisabledAccess: boolean;
    hasPoles: boolean;
    selectedBranches: string[];
    selectedActivities: string[];
    selectedStaleness: number[];
    includeCandidates: boolean;
    page: number;
    pageSize: number;
}

export interface SearchEvaluationResult {
    matched: boolean;
    matchStatus: SearchMatchStatus;
    candidateReasons: string[];
    relevanceScore: number;
}

export interface PaginatedSearchResponse<T = Location> {
    items: T[];
    totalCount: number;
    confirmedCount: number;
    candidateCount: number;
    candidateAvailableCount: number;
    mappedVerifiedCount: number;
    unmappedCount: number;
    page: number;
    pageSize: number;
    source: 'server' | 'cache';
}

export const DEFAULT_PAGE_SIZE = 24;

export const BRANCH_ACTIVITIES: Record<string, string[]> = {
    'L/C': ['Caccia giungla', 'Caccia primaverile', 'Caccia di Accettazione', 'Caccia invernale', 'Vacanze di Branco'],
    'E/G': ['Campo invernale', 'Campo primaverile', 'San Giorgio', 'Campo estivo'],
    'R/S': ['Route invernale', 'Route primaverile', 'Route estiva'],
    'Co.Ca.': ['Pernotto comunità capi'],
    'Gruppo': ['Uscita di apertura', 'Campo di gruppo'],
};

/**
 * Normalizza testo rendendolo tollerante a maiuscole, accenti diacritici,
 * apostrofi tipografici, trattini e punteggiatura.
 */
export function normalizeSearchText(input?: string | null): string {
    if (!input) return '';
    return String(input)
        .replace(/[\u2018\u2019\u201B\u02BC\u00B4`']/g, ' ')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Forma compatta senza spazi per tollerare apostrofi omessi ("L'Aquila" <-> "LAquila" <-> "SantAgata").
 */
export function compactSearchText(input?: string | null): string {
    return normalizeSearchText(input).replace(/\s+/g, '');
}

/**
 * Espansioni comuni per toponimi italiani ("S. Severo" <-> "San Severo").
 */
function expandItalianToponymVariants(normText: string): string[] {
    if (!normText) return [];
    const variants = new Set<string>([normText]);
    if (/\bs\b/.test(normText)) {
        variants.add(normText.replace(/\bs\b/g, 'san').replace(/\s+/g, ' ').trim());
        variants.add(normText.replace(/\bs\b/g, 'sant').replace(/\s+/g, ' ').trim());
        variants.add(normText.replace(/\bs\b/g, 'santa').replace(/\s+/g, ' ').trim());
        variants.add(normText.replace(/\bs\b/g, 'santo').replace(/\s+/g, ' ').trim());
    }
    if (/\b(?:san|sant|santa|santo)\b/.test(normText)) {
        variants.add(normText.replace(/\b(?:san|sant|santa|santo)\b/g, 's').replace(/\s+/g, ' ').trim());
    }
    if (/\bss\b/.test(normText)) {
        variants.add(normText.replace(/\bss\b/g, 'santi').replace(/\s+/g, ' ').trim());
    }
    return Array.from(variants);
}

export function textMatchesQuery(haystack?: string | null, query?: string | null): boolean {
    const qNorm = normalizeSearchText(query);
    if (!qNorm) return true;
    const hNorm = normalizeSearchText(haystack);
    if (!hNorm) return false;

    if (hNorm.includes(qNorm)) return true;

    const qCompact = compactSearchText(query);
    const hCompact = compactSearchText(haystack);
    if (qCompact.length >= 2 && hCompact.includes(qCompact)) return true;

    const qVariants = expandItalianToponymVariants(qNorm);
    const hVariants = expandItalianToponymVariants(hNorm);
    for (const qv of qVariants) {
        const qvCompact = qv.replace(/\s+/g, '');
        for (const hv of hVariants) {
            if (hv.includes(qv)) return true;
            if (qvCompact.length >= 2 && hv.replace(/\s+/g, '').includes(qvCompact)) return true;
        }
    }
    return false;
}

const REGION_ALIAS_MAP: Record<string, string> = {};
for (const reg of ITALIAN_REGIONS) {
    REGION_ALIAS_MAP[normalizeSearchText(reg)] = reg;
    REGION_ALIAS_MAP[compactSearchText(reg)] = reg;
}
Object.assign(REGION_ALIAS_MAP, {
    'vda': "Valle d'Aosta",
    'val d aosta': "Valle d'Aosta",
    'valle daosta': "Valle d'Aosta",
    'valle aosta': "Valle d'Aosta",
    'aosta': "Valle d'Aosta",
    'taa': 'Trentino-Alto Adige',
    'trentino': 'Trentino-Alto Adige',
    'alto adige': 'Trentino-Alto Adige',
    'sudtirol': 'Trentino-Alto Adige',
    'sudtirolo': 'Trentino-Alto Adige',
    'fvg': 'Friuli-Venezia Giulia',
    'friuli': 'Friuli-Venezia Giulia',
    'venezia giulia': 'Friuli-Venezia Giulia',
    'emilia': 'Emilia-Romagna',
    'romagna': 'Emilia-Romagna',
});

export function canonicalizeRegion(raw?: string | null): string {
    if (!raw) return '';
    const trimmed = String(raw).trim();
    const norm = normalizeSearchText(trimmed);
    const compact = compactSearchText(trimmed);
    return REGION_ALIAS_MAP[norm] || REGION_ALIAS_MAP[compact] || trimmed;
}

const PROVINCE_ALIAS_MAP: Record<string, string> = {};
for (const prov of ALL_ITALIAN_PROVINCES) {
    PROVINCE_ALIAS_MAP[normalizeSearchText(prov)] = prov;
    PROVINCE_ALIAS_MAP[compactSearchText(prov)] = prov;
}
for (const [code, prov] of Object.entries(CODE_TO_PROVINCE)) {
    PROVINCE_ALIAS_MAP[code.toLowerCase()] = canonicalizeProvinceDirect(prov);
}
for (const [code, prov] of Object.entries(HISTORICAL_CODE_TO_PROVINCE)) {
    PROVINCE_ALIAS_MAP[code.toLowerCase()] = prov;
}

function canonicalizeProvinceDirect(p: string): string {
    if (p === 'Aosta' || p === "Valle d'Aosta") return "Valle d'Aosta";
    return p;
}

Object.assign(PROVINCE_ALIAS_MAP, {
    'roma capitale': 'Roma',
    'citta metropolitana di roma capitale': 'Roma',
    'citta metropolitana di roma': 'Roma',
    'citta metropolitana di milano': 'Milano',
    'citta metropolitana di torino': 'Torino',
    'citta metropolitana di napoli': 'Napoli',
    'citta metropolitana di bari': 'Bari',
    'citta metropolitana di bologna': 'Bologna',
    'citta metropolitana di firenze': 'Firenze',
    'citta metropolitana di venezia': 'Venezia',
    'citta metropolitana di genova': 'Genova',
    'citta metropolitana di palermo': 'Palermo',
    'citta metropolitana di catania': 'Catania',
    'citta metropolitana di messina': 'Messina',
    'citta metropolitana di cagliari': 'Cagliari',
    'citta metropolitana di reggio calabria': 'Reggio Calabria',
    'reggio di calabria': 'Reggio Calabria',
    'reggio nell emilia': 'Reggio Emilia',
    'pesaro urbino': 'Pesaro e Urbino',
    'barletta andria trani': 'Barletta-Andria-Trani',
    'bat': 'Barletta-Andria-Trani',
    'monza brianza': 'Monza e della Brianza',
    'monza e brianza': 'Monza e della Brianza',
    'verbano cusio ossola': 'Verbano-Cusio-Ossola',
    'vco': 'Verbano-Cusio-Ossola',
    'forli cesena': 'Forlì-Cesena',
    'forli': 'Forlì-Cesena',
    'massa carrara': 'Massa-Carrara',
    'bozen': 'Bolzano',
    'bolzano bozen': 'Bolzano',
    'aosta': "Valle d'Aosta",
    'val d aosta': "Valle d'Aosta",
    'valle d aosta': "Valle d'Aosta",
    'olbia tempio': 'Sassari',
    'ogliastra': 'Nuoro',
    'medio campidano': 'Sud Sardegna',
    'carbonia iglesias': 'Sud Sardegna',
});

export function canonicalizeProvince(raw?: string | null): string {
    if (!raw) return '';
    const cleaned = String(raw)
        .replace(/\([A-Za-z]{2,3}\)/g, '')
        .replace(/^\s*(citt[àa]\s+metropolitana\s+di|provincia\s+(?:autonoma\s+)?di)\s+/i, '')
        .trim();

    const norm = normalizeSearchText(cleaned);
    const compact = compactSearchText(cleaned);

    if (PROVINCE_ALIAS_MAP[norm]) return PROVINCE_ALIAS_MAP[norm];
    if (PROVINCE_ALIAS_MAP[compact]) return PROVINCE_ALIAS_MAP[compact];

    // Controlla se l'originale era un codice (es. "RM", "BA")
    const codeMatch = String(raw).trim().match(/^(?:[A-Z]{2}|BAT|VCO|VDA)$/i);
    if (codeMatch) {
        const mapped = PROVINCE_ALIAS_MAP[codeMatch[0].toLowerCase()];
        if (mapped) return mapped;
    }

    return cleaned || String(raw).trim();
}

export function getProvinceCode(rawProvince?: string | null): string {
    const canonical = canonicalizeProvince(rawProvince);
    return PROVINCE_TO_CODE[canonical] || '';
}

export function formatProvinceLabel(rawProvince?: string | null): string {
    const canonical = canonicalizeProvince(rawProvince);
    if (!canonical) return '';
    const code = getProvinceCode(canonical);
    return code ? `${canonical} (${code})` : canonical;
}

export function deduplicateProvinces(provinces: string[]): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of provinces) {
        const canon = canonicalizeProvince(item);
        if (!canon) continue;
        const key = normalizeSearchText(canon);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(canon);
    }
    return out.sort((a, b) => a.localeCompare(b, 'it', { sensitivity: 'base' }));
}

export function provinceMatches(locProvince?: string | null, filterProvinces: string[] = []): boolean {
    if (filterProvinces.length === 0) return true;
    const locCanon = canonicalizeProvince(locProvince);
    if (!locCanon) return false;
    const locNorm = normalizeSearchText(locCanon);
    const locCode = getProvinceCode(locCanon).toLowerCase();

    return filterProvinces.some((p) => {
        const fCanon = canonicalizeProvince(p);
        const fNorm = normalizeSearchText(fCanon);
        const fCode = getProvinceCode(fCanon).toLowerCase();
        return locNorm === fNorm || (locCode !== '' && fCode !== '' && locCode === fCode);
    });
}

export function hasVerifiedLocationCoordinates(loc: Pick<Location, 'coordinates' | 'googleMapsLink'>): boolean {
    if (loc.coordinates && !isNaN(Number(loc.coordinates.lat)) && !isNaN(Number(loc.coordinates.lng))) {
        return true;
    }
    if (loc.googleMapsLink) {
        return extractCoordsFromMapsUrl(loc.googleMapsLink) !== null;
    }
    return false;
}

/**
 * Valuta un singolo luogo rispetto ai criteri di ricerca garantendo:
 * 1) Ricerca testo tollerante + codici/alias geo (senza campi privati)
 * 2) Separazione rigorosa letti / accantonamento al coperto / spazio tende
 * 3) Esclusione sicura acqua non potabile dal filtro potabilità
 * 4) Distinzione esplicita tra corrispondenze certe ('confirmed') e candidati con dati da confermare ('candidate')
 */
export function evaluateLocationMatch(
    loc: Location,
    criteria: Partial<SearchFilterState>
): SearchEvaluationResult {
    const candidateReasons: string[] = [];
    let relevanceScore = 0;

    const searchTerm = (criteria.searchTerm || '').trim();
    const regions = criteria.selectedRegions || [];
    const provinces = criteria.selectedProvinces || [];
    const participants = criteria.participants && criteria.participants > 0 ? criteria.participants : null;

    // 1. Ricerca testuale tollerante (nome, comune, provincia canonica/sigla, regione canonica, indirizzo, nota pubblica)
    if (searchTerm) {
        const locProvCanon = canonicalizeProvince(loc.province);
        const locProvCode = getProvinceCode(locProvCanon);
        const locRegCanon = canonicalizeRegion(loc.region);

        const qNorm = normalizeSearchText(searchTerm);
        const qCanonProv = canonicalizeProvince(searchTerm);
        const qCanonReg = canonicalizeRegion(searchTerm);

        const matchesName = textMatchesQuery(loc.name, searchTerm);
        const matchesCommune = textMatchesQuery(loc.commune, searchTerm);
        const matchesProv =
            textMatchesQuery(loc.province, searchTerm) ||
            textMatchesQuery(locProvCanon, searchTerm) ||
            (locProvCode !== '' && qNorm === locProvCode.toLowerCase()) ||
            (qCanonProv !== '' && normalizeSearchText(qCanonProv) === normalizeSearchText(locProvCanon));
        const matchesReg =
            textMatchesQuery(loc.region, searchTerm) ||
            textMatchesQuery(locRegCanon, searchTerm) ||
            (qCanonReg !== '' && normalizeSearchText(qCanonReg) === normalizeSearchText(locRegCanon));
        const matchesNote = textMatchesQuery(loc.quickNote, searchTerm) || textMatchesQuery(loc.address, searchTerm);

        let allTokensMatch = matchesName || matchesCommune || matchesProv || matchesReg || matchesNote;
        if (!allTokensMatch) {
            const tokens = qNorm.split(' ').filter(Boolean);
            if (tokens.length > 1) {
                const combinedPublicText = [
                    loc.name,
                    loc.commune,
                    loc.province,
                    locProvCanon,
                    locProvCode,
                    loc.region,
                    locRegCanon,
                    loc.address,
                    loc.quickNote,
                ]
                    .filter(Boolean)
                    .join(' ');
                allTokensMatch = tokens.every((tok) =>
                    tok.length <= 2
                        ? normalizeSearchText(combinedPublicText).split(' ').includes(tok)
                        : textMatchesQuery(combinedPublicText, tok)
                );
            }
        }

        if (!allTokensMatch) {
            return { matched: false, matchStatus: 'confirmed', candidateReasons: [], relevanceScore: 0 };
        }

        if (normalizeSearchText(loc.name) === qNorm) relevanceScore += 100;
        else if (matchesName) relevanceScore += 50;
        if (matchesCommune) relevanceScore += 35;
        if (matchesProv) relevanceScore += 20;
        if (matchesReg) relevanceScore += 10;
        if (matchesNote) relevanceScore += 5;
        if (!matchesName && !matchesCommune && !matchesProv && !matchesReg && !matchesNote) relevanceScore += 15;
    }

    // 2. Filtro Zona geografica (Regione / Provincia canoniche)
    if (regions.length > 0) {
        const locRegCanon = canonicalizeRegion(loc.region);
        const regHit = regions.some(
            (r) => normalizeSearchText(canonicalizeRegion(r)) === normalizeSearchText(locRegCanon)
        );
        if (!regHit) {
            return { matched: false, matchStatus: 'confirmed', candidateReasons: [], relevanceScore: 0 };
        }
    }
    if (provinces.length > 0 && !provinceMatches(loc.province, provinces)) {
        return { matched: false, matchStatus: 'confirmed', candidateReasons: [], relevanceScore: 0 };
    }

    // 3. Partecipanti & Modalità pernottamento — mai confondere letti, al coperto e tende!
    const mode: OvernightMode = criteria.overnightMode || 'any';
    const needBeds = Boolean(criteria.hasBeds || (criteria.minBeds && criteria.minBeds > 0) || mode === 'beds');
    const needAcc = Boolean(
        criteria.hasAccantonamento ||
            (criteria.minAccantonamento && criteria.minAccantonamento > 0) ||
            mode === 'accantonamento'
    );
    const needTents = Boolean(criteria.hasTents || mode === 'tents');
    const requiredBeds = criteria.minBeds && criteria.minBeds > 0 ? criteria.minBeds : needBeds ? participants : null;
    const requiredAcc =
        criteria.minAccantonamento && criteria.minAccantonamento > 0
            ? criteria.minAccantonamento
            : needAcc
              ? participants
              : null;

    const bedsKnown = typeof loc.beds === 'number' && !isNaN(loc.beds);
    const accKnown = typeof loc.accantonamentoCapacity === 'number' && !isNaN(loc.accantonamentoCapacity);

    if (needBeds) {
        if (bedsKnown) {
            if ((loc.beds as number) <= 0) {
                return { matched: false, matchStatus: 'confirmed', candidateReasons: [], relevanceScore: 0 };
            }
            if (requiredBeds && (loc.beds as number) < requiredBeds) {
                return { matched: false, matchStatus: 'confirmed', candidateReasons: [], relevanceScore: 0 };
            }
        } else {
            // Letti ignoti (NULL): MAI corrispondenza certa; ammissibile SOLO come candidato da confermare
            candidateReasons.push(
                requiredBeds ? `Posti letto (min. ${requiredBeds}) da confermare` : 'Numero posti letto da confermare'
            );
        }
    }

    if (needAcc) {
        if (accKnown) {
            if ((loc.accantonamentoCapacity as number) <= 0) {
                return { matched: false, matchStatus: 'confirmed', candidateReasons: [], relevanceScore: 0 };
            }
            if (requiredAcc && (loc.accantonamentoCapacity as number) < requiredAcc) {
                return { matched: false, matchStatus: 'confirmed', candidateReasons: [], relevanceScore: 0 };
            }
        } else {
            candidateReasons.push(
                requiredAcc
                    ? `Posti al coperto su stuoino (min. ${requiredAcc}) da confermare`
                    : 'Capienza al coperto da confermare'
            );
        }
    }

    if (needTents) {
        if (loc.hasTents === false) {
            return { matched: false, matchStatus: 'confirmed', candidateReasons: [], relevanceScore: 0 };
        }
        if (loc.hasTents === undefined || loc.hasTents === null) {
            candidateReasons.push('Disponibilità spazio tende da confermare');
        } else if (participants && !needBeds && !needAcc) {
            // Spazio tende presente, ma senza capienza numerica tende nel modello dati
            candidateReasons.push(`Capienza tende per ${participants} persone da confermare`);
        }
    }

    // Se l'utente ha indicato solo il numero partecipanti con sistemazione "Qualsiasi"
    if (participants && !needBeds && !needAcc && !needTents) {
        const bedsEnough = bedsKnown && (loc.beds as number) >= participants;
        const accEnough = accKnown && (loc.accantonamentoCapacity as number) >= participants;

        if (!bedsEnough && !accEnough) {
            // Controlla se esiste almeno un'opzione plausibile con dati ignoti / tenda da confermare
            const couldFitUnknownBeds = !bedsKnown;
            const couldFitUnknownAcc = !accKnown;
            const hasTentArea = loc.hasTents === true;

            if (hasTentArea) {
                candidateReasons.push(`Capienza per ${participants} persone in tenda da confermare`);
            } else if (couldFitUnknownBeds || couldFitUnknownAcc) {
                candidateReasons.push(`Capienza per ${participants} persone da confermare`);
            } else {
                return { matched: false, matchStatus: 'confirmed', candidateReasons: [], relevanceScore: 0 };
            }
        }
    }

    // 4. Servizi essenziali & avanzati (distingue false = escluso vs null/undefined = da confermare)
    const checkBoolService = (val: boolean | null | undefined, label: string) => {
        if (val === true) return true;
        if (val === false) return false;
        candidateReasons.push(`${label} da confermare`);
        return true;
    };

    if (criteria.hasEquippedKitchen && !checkBoolService(loc.hasEquippedKitchen, 'Cucina attrezzata')) {
        return { matched: false, matchStatus: 'confirmed', candidateReasons: [], relevanceScore: 0 };
    }
    if (criteria.hasGreenSpace && !checkBoolService(loc.hasGreenSpace, 'Spazio verde')) {
        return { matched: false, matchStatus: 'confirmed', candidateReasons: [], relevanceScore: 0 };
    }
    if (criteria.hasWaterPoints) {
        const isNonPotable = (loc.restrictions || []).some((r) => r.toLowerCase().includes('acqua non potabile'));
        if (isNonPotable) {
            return { matched: false, matchStatus: 'confirmed', candidateReasons: [], relevanceScore: 0 };
        }
        if (!checkBoolService(loc.hasWaterPoints, "Punti d'acqua potabile")) {
            return { matched: false, matchStatus: 'confirmed', candidateReasons: [], relevanceScore: 0 };
        }
    }
    if (criteria.hasHeating && !checkBoolService(loc.hasHeating, 'Riscaldamento')) {
        return { matched: false, matchStatus: 'confirmed', candidateReasons: [], relevanceScore: 0 };
    }
    if (criteria.hasDisabledAccess && !checkBoolService(loc.hasDisabledAccess, 'Accesso disabili')) {
        return { matched: false, matchStatus: 'confirmed', candidateReasons: [], relevanceScore: 0 };
    }
    if (criteria.hasPoles && !checkBoolService(loc.hasPoles, 'Pali da costruzione')) {
        return { matched: false, matchStatus: 'confirmed', candidateReasons: [], relevanceScore: 0 };
    }

    // 5. Branche & Attività
    const branches = criteria.selectedBranches || [];
    if (branches.length > 0) {
        const validActivities = branches.flatMap((b) => BRANCH_ACTIVITIES[b] || []);
        const matchesBranch = (loc.activities || []).some((act) => validActivities.includes(act));
        if (!matchesBranch) {
            return { matched: false, matchStatus: 'confirmed', candidateReasons: [], relevanceScore: 0 };
        }
    }
    const activities = criteria.selectedActivities || [];
    if (activities.length > 0) {
        const matchesAct = (loc.activities || []).some((act) => activities.includes(act));
        if (!matchesAct) {
            return { matched: false, matchStatus: 'confirmed', candidateReasons: [], relevanceScore: 0 };
        }
    }

    // 6. Freschezza dati
    const staleness = criteria.selectedStaleness || [];
    if (staleness.length > 0) {
        const info = getStalenessInfo(loc.lastUpdatedAt);
        if (!staleness.includes(info.level)) {
            return { matched: false, matchStatus: 'confirmed', candidateReasons: [], relevanceScore: 0 };
        }
    }

    const isCandidate = candidateReasons.length > 0;
    if (isCandidate && !criteria.includeCandidates) {
        return { matched: false, matchStatus: 'candidate', candidateReasons, relevanceScore };
    }

    return {
        matched: true,
        matchStatus: isCandidate ? 'candidate' : 'confirmed',
        candidateReasons,
        relevanceScore,
    };
}

/**
 * Esegue ricerca, ordinamento deterministico stabile (tiebreaker id ASC),
 * paginazione e conteggio coerente in locale/offline sugli stessi criteri del server.
 */
export function runClientCatalogSearch(
    locations: Location[],
    state: Partial<SearchFilterState>
): PaginatedSearchResponse<Location & { matchStatus?: SearchMatchStatus; candidateReasons?: string[] }> {
    const page = Math.max(1, Number(state.page) || 1);
    const pageSize = Math.max(1, Math.min(100, Number(state.pageSize) || DEFAULT_PAGE_SIZE));

    const confirmed: Array<{ loc: Location; relevance: number }> = [];
    const candidates: Array<{ loc: Location; reasons: string[]; relevance: number }> = [];

    for (const loc of locations) {
        const ev = evaluateLocationMatch(loc, { ...state, includeCandidates: true });
        if (!ev.matched) continue;
        if (ev.matchStatus === 'confirmed') {
            confirmed.push({ loc, relevance: ev.relevanceScore });
        } else {
            candidates.push({ loc, reasons: ev.candidateReasons, relevance: ev.relevanceScore });
        }
    }

    const stableCompare = (a: { loc: Location; relevance: number }, b: { loc: Location; relevance: number }) => {
        if (b.relevance !== a.relevance) return b.relevance - a.relevance;
        const tA = a.loc.lastUpdatedAt || '';
        const tB = b.loc.lastUpdatedAt || '';
        if (tB !== tA) return tB.localeCompare(tA);
        return String(a.loc.id).localeCompare(String(b.loc.id));
    };

    confirmed.sort(stableCompare);
    candidates.sort(stableCompare);

    const combined = state.includeCandidates
        ? [
              ...confirmed.map((c) => ({ ...c.loc, matchStatus: 'confirmed' as const, candidateReasons: [] as string[] })),
              ...candidates.map((c) => ({ ...c.loc, matchStatus: 'candidate' as const, candidateReasons: c.reasons })),
          ]
        : confirmed.map((c) => ({ ...c.loc, matchStatus: 'confirmed' as const, candidateReasons: [] as string[] }));

    const totalCount = combined.length;
    const mappedVerifiedCount = combined.filter((l) => hasVerifiedLocationCoordinates(l)).length;
    const unmappedCount = totalCount - mappedVerifiedCount;

    const start = (page - 1) * pageSize;
    const items = combined.slice(start, start + pageSize);

    return {
        items,
        totalCount,
        confirmedCount: confirmed.length,
        candidateCount: state.includeCandidates ? candidates.length : 0,
        candidateAvailableCount: candidates.length,
        mappedVerifiedCount,
        unmappedCount,
        page,
        pageSize,
        source: 'cache',
    };
}

// ─── PERSISTENZA STATO DI RICERCA NON SENSIBILE IN URL E SESSIONSTORAGE ──────

type ServiceBooleanKey =
    | 'hasEquippedKitchen'
    | 'hasGreenSpace'
    | 'hasWaterPoints'
    | 'hasHeating'
    | 'hasDisabledAccess'
    | 'hasPoles';

const SERVICE_CODE_KEYS: Array<{ code: string; key: ServiceBooleanKey }> = [
    { code: 'cucina', key: 'hasEquippedKitchen' },
    { code: 'verde', key: 'hasGreenSpace' },
    { code: 'acqua', key: 'hasWaterPoints' },
    { code: 'riscaldamento', key: 'hasHeating' },
    { code: 'disabili', key: 'hasDisabledAccess' },
    { code: 'pali', key: 'hasPoles' },
];

export function createDefaultSearchFilterState(defaultView: 'list' | 'map' = 'list'): SearchFilterState {
    return {
        searchTerm: '',
        viewMode: defaultView,
        selectedRegions: [],
        selectedProvinces: [],
        participants: null,
        overnightMode: 'any',
        hasTents: false,
        hasBeds: false,
        minBeds: null,
        hasAccantonamento: false,
        minAccantonamento: null,
        hasEquippedKitchen: false,
        hasGreenSpace: false,
        hasWaterPoints: false,
        hasHeating: false,
        hasDisabledAccess: false,
        hasPoles: false,
        selectedBranches: [],
        selectedActivities: [],
        selectedStaleness: [],
        includeCandidates: false,
        page: 1,
        pageSize: DEFAULT_PAGE_SIZE,
    };
}

export function parseSearchFiltersFromUrl(searchString: string, defaultView: 'list' | 'map' = 'list'): Partial<SearchFilterState> | null {
    const params = new URLSearchParams(searchString || '');
    const relevantKeys = ['q', 'reg', 'prov', 'persone', 'notte', 'minLetti', 'minAcc', 'serv', 'br', 'att', 'stato', 'cand', 'pag', 'vista'];
    if (!relevantKeys.some((k) => params.has(k))) return null;

    const out: Partial<SearchFilterState> = {};
    if (params.has('q')) out.searchTerm = (params.get('q') || '').slice(0, 120);
    if (params.get('vista') === 'mappa') out.viewMode = 'map';
    else if (params.get('vista') === 'elenco') out.viewMode = 'list';
    else if (defaultView === 'map') out.viewMode = 'map';

    const regs = (params.get('reg') || '').split(',').map((s) => canonicalizeRegion(s.trim())).filter(Boolean);
    if (regs.length > 0) out.selectedRegions = Array.from(new Set(regs));

    const provs = (params.get('prov') || '').split(',').map((s) => canonicalizeProvince(s.trim())).filter(Boolean);
    if (provs.length > 0) out.selectedProvinces = deduplicateProvinces(provs);

    const partRaw = Number(params.get('persone'));
    if (Number.isInteger(partRaw) && partRaw > 0 && partRaw <= 2000) out.participants = partRaw;

    const notte = params.get('notte');
    if (notte === 'beds' || notte === 'letti') {
        out.overnightMode = 'beds';
        out.hasBeds = true;
    } else if (notte === 'accantonamento' || notte === 'coperto') {
        out.overnightMode = 'accantonamento';
        out.hasAccantonamento = true;
    } else if (notte === 'tents' || notte === 'tende') {
        out.overnightMode = 'tents';
        out.hasTents = true;
    }

    const minLetti = Number(params.get('minLetti'));
    if (Number.isInteger(minLetti) && minLetti > 0 && minLetti <= 2000) {
        out.minBeds = minLetti;
        out.hasBeds = true;
        if (!out.overnightMode) out.overnightMode = 'beds';
    }
    const minAcc = Number(params.get('minAcc'));
    if (Number.isInteger(minAcc) && minAcc > 0 && minAcc <= 2000) {
        out.minAccantonamento = minAcc;
        out.hasAccantonamento = true;
        if (!out.overnightMode) out.overnightMode = 'accantonamento';
    }

    const servSet = new Set((params.get('serv') || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
    for (const { code, key } of SERVICE_CODE_KEYS) {
        if (servSet.has(code)) {
            out[key] = true;
        }
    }

    const br = (params.get('br') || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (br.length > 0) out.selectedBranches = br;

    const att = (params.get('att') || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (att.length > 0) out.selectedActivities = att;

    const statoRaw = params.get('stato');
    const stato = statoRaw
        ? statoRaw
              .split(',')
              .map((s) => s.trim())
              .filter((s) => s.length > 0)
              .map((s) => Number(s))
              .filter((n) => Number.isInteger(n) && n >= 0 && n <= 3)
        : [];
    if (stato.length > 0) out.selectedStaleness = stato;

    if (params.get('cand') === '1' || params.get('cand') === 'true') out.includeCandidates = true;

    const pag = Number(params.get('pag'));
    if (Number.isInteger(pag) && pag >= 1 && pag <= 500) out.page = pag;

    return out;
}

export function serializeSearchFiltersToUrl(state: SearchFilterState, defaultView: 'list' | 'map' = 'list'): string {
    const params = new URLSearchParams();

    if (state.searchTerm.trim()) params.set('q', state.searchTerm.trim());
    if (state.selectedRegions.length > 0) params.set('reg', state.selectedRegions.join(','));
    if (state.selectedProvinces.length > 0) params.set('prov', state.selectedProvinces.join(','));
    if (state.participants && state.participants > 0) params.set('persone', String(state.participants));

    if (state.overnightMode && state.overnightMode !== 'any') {
        params.set('notte', state.overnightMode);
    } else {
        if (state.hasBeds) params.set('notte', 'beds');
        else if (state.hasAccantonamento) params.set('notte', 'accantonamento');
        else if (state.hasTents) params.set('notte', 'tents');
    }
    if (state.minBeds && state.minBeds > 0) params.set('minLetti', String(state.minBeds));
    if (state.minAccantonamento && state.minAccantonamento > 0) params.set('minAcc', String(state.minAccantonamento));

    const activeServs = SERVICE_CODE_KEYS.filter(({ key }) => Boolean(state[key])).map(({ code }) => code);
    if (activeServs.length > 0) params.set('serv', activeServs.join(','));

    if (state.selectedBranches.length > 0) params.set('br', state.selectedBranches.join(','));
    if (state.selectedActivities.length > 0) params.set('att', state.selectedActivities.join(','));
    if (state.selectedStaleness.length > 0) params.set('stato', state.selectedStaleness.join(','));
    if (state.includeCandidates) params.set('cand', '1');
    if (state.page > 1) params.set('pag', String(state.page));
    if (state.viewMode !== defaultView) {
        params.set('vista', state.viewMode === 'map' ? 'mappa' : 'elenco');
    }

    const str = params.toString();
    return str ? `?${str}` : '';
}
