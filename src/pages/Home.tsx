import { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import {
    Search,
    X,
    Check,
    Clock,
    Tent,
    BedDouble,
    MapPin,
    List,
    Map as MapIcon,
    SlidersHorizontal,
    Home as HomeIcon,
    Droplets,
    Flame,
    Utensils,
    Trees,
    Accessibility,
    ShieldCheck,
    WifiOff,
    AlertTriangle,
    RefreshCw,
    ChevronLeft,
    ChevronRight,
    HelpCircle,
    Download,
} from 'lucide-react';
import {
    getLocations,
    searchLocationsCatalog,
    getLocationsMapPins,
    getUser,
    getUserLocationViews,
    getAllUsers,
    isActiveGroupMember,
    NetworkLoadError,
    OfflineNoCacheError,
} from '@/lib/data';
import { Location, User as UserType } from '@/types';
import LocationCard from '@/components/LocationCard';
import InteractiveMap from '@/components/InteractiveMap';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { addPointsWithStats } from '@/lib/gamification';
import { ITALIAN_PROVINCIAL_DATA, ITALIAN_REGIONS } from '@/lib/constants';
import { isOnline as checkOnline, getCachedData } from '@/lib/offline';
import {
    BRANCH_ACTIVITIES,
    DEFAULT_PAGE_SIZE,
    OvernightMode,
    PaginatedSearchResponse,
    SearchFilterState,
    createDefaultSearchFilterState,
    deduplicateProvinces,
    formatProvinceLabel,
    getProvinceCode,
    normalizeSearchText,
    parseSearchFiltersFromUrl,
    serializeSearchFiltersToUrl,
    textMatchesQuery,
} from '@/lib/locationSearch';

const STALENESS_LEVELS = [
    { level: 0, color: 'bg-green-600', label: 'Recente (<1 anno)' },
    { level: 1, color: 'bg-yellow-500', label: 'Da verificare (1–2 anni)' },
    { level: 2, color: 'bg-orange-500', label: 'Incerto (2–3 anni)' },
    { level: 3, color: 'bg-red-600', label: 'Datato (>3 anni)' },
];

interface HomeProps {
    defaultView?: 'list' | 'map';
}

type FilterModalTab = 'services' | 'needs' | 'geography' | 'activities' | 'staleness';

function readStoredSessionFilters(): Partial<SearchFilterState> | null {
    try {
        const raw = sessionStorage.getItem('orme_location_filters');
        if (raw) return JSON.parse(raw);
    } catch {
        // ignore storage errors
    }
    return null;
}

function resolveInitialSearchState(searchString: string, defaultView?: 'list' | 'map'): SearchFilterState {
    const base = createDefaultSearchFilterState(defaultView || 'list');
    const fromUrl = parseSearchFiltersFromUrl(searchString, defaultView || 'list');
    if (fromUrl) {
        return { ...base, ...fromUrl };
    }
    const fromSession = readStoredSessionFilters();
    if (fromSession) {
        return {
            ...base,
            ...fromSession,
            viewMode: defaultView || fromSession.viewMode || 'list',
            page: Math.max(1, Number(fromSession.page) || 1),
            pageSize: DEFAULT_PAGE_SIZE,
        };
    }
    return base;
}

export default function Home({ defaultView }: HomeProps) {
    const routerLocation = useLocation();
    const navigate = useNavigate();

    // Stato filtri applicati (persistito in URL non sensibile + sessionStorage)
    const [applied, setApplied] = useState<SearchFilterState>(() =>
        resolveInitialSearchState(routerLocation.search, defaultView)
    );

    // Controlli inline controllati per input immediato
    const [rawSearchTerm, setRawSearchTerm] = useState<string>(() => applied.searchTerm);
    const [rawParticipants, setRawParticipants] = useState<string>(() =>
        applied.participants && applied.participants > 0 ? String(applied.participants) : ''
    );

    // Risultati lato server / cache pubblica
    const [searchResult, setSearchResult] = useState<PaginatedSearchResponse<Location> | null>(null);
    const [mapPinsResult, setMapPinsResult] = useState<PaginatedSearchResponse<Location> | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [offlineNoCache, setOfflineNoCache] = useState(false);

    // Stati modale "Altri filtri" + bozza interna
    const [showFiltersModal, setShowFiltersModal] = useState(false);
    const [filterModalTab, setFilterModalTab] = useState<FilterModalTab>('services');
    const [draft, setDraft] = useState<SearchFilterState>(() => applied);
    const [draftProvinceSearch, setDraftProvinceSearch] = useState('');
    const [draftPreviewCount, setDraftPreviewCount] = useState<number | null>(null);

    // Stato utente, richieste pendenti, offline cache opt-in
    const [currentUser, setCurrentUser] = useState<UserType | null>(null);
    const [pendingCoCaUsers, setPendingCoCaUsers] = useState<UserType[]>([]);
    const [locationViews, setLocationViews] = useState<Record<string, string>>({});
    const [isOnline, setIsOnline] = useState(() => checkOnline());
    const [savingOffline, setSavingOffline] = useState(false);
    const [offlineSavedAt, setOfflineSavedAt] = useState<string | null>(() => {
        try {
            return localStorage.getItem('orme_public_cache_saved_at');
        } catch {
            return null;
        }
    });

    // Riferimenti per gestione focus e accessibilità
    const filtersTriggerRef = useRef<HTMLButtonElement>(null);
    const modalContainerRef = useRef<HTMLDivElement>(null);
    const resultsSectionRef = useRef<HTMLDivElement>(null);
    const [liveAnnouncement, setLiveAnnouncement] = useState('');

    // Sincronizzazione stato da URL su navigazione Back/Forward del browser
    const lastSerializedRef = useRef<string>(routerLocation.search);
    useEffect(() => {
        if (routerLocation.search !== lastSerializedRef.current) {
            const parsed = resolveInitialSearchState(routerLocation.search, defaultView);
            lastSerializedRef.current = routerLocation.search;
            setApplied(parsed);
            setRawSearchTerm(parsed.searchTerm);
            setRawParticipants(parsed.participants ? String(parsed.participants) : '');
        }
    }, [routerLocation.search, defaultView]);

    // Rilevamento connettività
    useEffect(() => {
        const handleOnline = () => setIsOnline(true);
        const handleOffline = () => setIsOnline(false);
        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);
        return () => {
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
        };
    }, []);

    // Caricamento identità utente e visite lette (solo se autenticato attivo)
    useEffect(() => {
        getUser()
            .then((u) => {
                setCurrentUser(u);
                if (u) {
                    getUserLocationViews().then(setLocationViews).catch(() => {});
                }
                if (isActiveGroupMember(u)) {
                    getAllUsers()
                        .then((users) => {
                            setPendingCoCaUsers(users.filter((usr) => usr.membershipStatus === 'in_attesa'));
                        })
                        .catch(() => {});
                }
            })
            .catch(() => {
                setCurrentUser(null);
            });
    }, []);

    // Persistenza stato non sensibile su URL & sessionStorage
    const hasAnyNonDefaultFilter = useCallback(
        (s: SearchFilterState) =>
            Boolean(s.searchTerm.trim()) ||
            s.selectedRegions.length > 0 ||
            s.selectedProvinces.length > 0 ||
            (s.participants !== null && s.participants > 0) ||
            s.overnightMode !== 'any' ||
            s.hasTents ||
            s.hasBeds ||
            (s.minBeds !== null && s.minBeds > 0) ||
            s.hasAccantonamento ||
            (s.minAccantonamento !== null && s.minAccantonamento > 0) ||
            s.hasEquippedKitchen ||
            s.hasGreenSpace ||
            s.hasWaterPoints ||
            s.hasHeating ||
            s.hasDisabledAccess ||
            s.hasPoles ||
            s.selectedBranches.length > 0 ||
            s.selectedActivities.length > 0 ||
            s.selectedStaleness.length > 0 ||
            s.includeCandidates ||
            s.page > 1 ||
            s.viewMode !== (defaultView || 'list'),
        [defaultView]
    );

    useEffect(() => {
        const query = serializeSearchFiltersToUrl(applied, defaultView || 'list');
        if (query !== routerLocation.search) {
            lastSerializedRef.current = query;
            navigate(`${routerLocation.pathname}${query}`, { replace: true });
        }

        try {
            if (hasAnyNonDefaultFilter(applied)) {
                sessionStorage.setItem('orme_location_filters', JSON.stringify(applied));
            } else {
                sessionStorage.removeItem('orme_location_filters');
            }
        } catch {
            // ignore
        }
    }, [applied, defaultView, hasAnyNonDefaultFilter, navigate, routerLocation.pathname, routerLocation.search]);

    // Debounce morbido sugli input testuali/numerici (annullabile da Invio / click "Cerca luoghi")
    useEffect(() => {
        const parsedNum = rawParticipants.trim() === '' ? null : parseInt(rawParticipants, 10);
        const validNum = parsedNum && !isNaN(parsedNum) && parsedNum > 0 ? parsedNum : null;

        if (rawSearchTerm === applied.searchTerm && validNum === applied.participants) return;

        const timer = setTimeout(() => {
            setApplied((prev) => ({
                ...prev,
                searchTerm: rawSearchTerm,
                participants: validNum,
                page: 1,
            }));
            if (!sessionStorage.getItem('search_done') && rawSearchTerm.trim().length > 2) {
                sessionStorage.setItem('search_done', '1');
                addPointsWithStats(1, { locationsSearched: 1 }).catch(() => {});
            }
        }, 280);
        return () => clearTimeout(timer);
    }, [rawSearchTerm, rawParticipants, applied.searchTerm, applied.participants]);

    // Esecuzione query lato server per Elenco o Mappa
    const fetchActiveView = useCallback(
        async (stateToFetch: SearchFilterState) => {
            setIsLoading(true);
            setLoadError(null);
            setOfflineNoCache(false);

            try {
                if (stateToFetch.viewMode === 'map') {
                    const pinsRes = await getLocationsMapPins(stateToFetch);
                    setMapPinsResult(pinsRes);
                    setLiveAnnouncement(
                        `Mappa aggiornata: ${pinsRes.mappedVerifiedCount} pin verificati su ${pinsRes.totalCount} risultati.`
                    );
                } else {
                    const listRes = await searchLocationsCatalog(stateToFetch);
                    setSearchResult(listRes);
                    if (listRes.totalCount === 0) {
                        setLiveAnnouncement('Nessun luogo trovato con i criteri selezionati.');
                    } else {
                        setLiveAnnouncement(
                            `Trovati ${listRes.totalCount} luoghi. Pagina ${listRes.page} di ${Math.max(
                                1,
                                Math.ceil(listRes.totalCount / listRes.pageSize)
                            )}.`
                        );
                    }
                }
            } catch (err) {
                if (err instanceof OfflineNoCacheError) {
                    setOfflineNoCache(true);
                    setLiveAnnouncement('Sei offline e non ci sono dati salvati sul dispositivo.');
                } else if (err instanceof NetworkLoadError) {
                    setLoadError(err.message);
                    setLiveAnnouncement('Errore di caricamento dal server. Riprova.');
                } else {
                    setLoadError('Impossibile contattare il catalogo dei luoghi. Verifica la connessione e riprova.');
                    setLiveAnnouncement('Errore di caricamento dal server. Riprova.');
                }
            } finally {
                setIsLoading(false);
            }
        },
        []
    );

    useEffect(() => {
        fetchActiveView(applied);
    }, [applied, fetchActiveView, isOnline]);

    // Anteprima conteggio dinamico inside modal "Altri filtri"
    useEffect(() => {
        if (!showFiltersModal) return;
        let cancelled = false;
        const timer = setTimeout(() => {
            searchLocationsCatalog({ ...draft, page: 1, pageSize: 1 })
                .then((res) => {
                    if (!cancelled) setDraftPreviewCount(res.totalCount);
                })
                .catch(() => {
                    if (!cancelled) setDraftPreviewCount(null);
                });
        }, 120);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [showFiltersModal, draft]);

    // Submit esplicito del form principale ("Cerca luoghi" o Invio)
    const handleSearchSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        const parsedNum = rawParticipants.trim() === '' ? null : parseInt(rawParticipants, 10);
        const validNum = parsedNum && !isNaN(parsedNum) && parsedNum > 0 ? parsedNum : null;
        setApplied((prev) => ({
            ...prev,
            searchTerm: rawSearchTerm,
            participants: validNum,
            page: 1,
        }));
    };

    const handleOvernightSelectChange = (mode: OvernightMode) => {
        setApplied((prev) => ({
            ...prev,
            overnightMode: mode,
            hasBeds: mode === 'beds',
            hasAccantonamento: mode === 'accantonamento',
            hasTents: mode === 'tents',
            minBeds: mode === 'beds' ? prev.minBeds : null,
            minAccantonamento: mode === 'accantonamento' ? prev.minAccantonamento : null,
            page: 1,
        }));
    };

    const handleInlineRegionChange = (region: string) => {
        setApplied((prev) => {
            const nextRegions = region ? [region] : [];
            const allowedProvSet = new Set(
                nextRegions.flatMap((r) => (ITALIAN_PROVINCIAL_DATA[r] || []).map((p) => normalizeSearchText(p)))
            );
            const nextProvs =
                nextRegions.length > 0
                    ? prev.selectedProvinces.filter((p) => allowedProvSet.has(normalizeSearchText(p)))
                    : prev.selectedProvinces;
            return {
                ...prev,
                selectedRegions: nextRegions,
                selectedProvinces: nextProvs,
                page: 1,
            };
        });
    };

    const resetAllFilters = () => {
        const clean = createDefaultSearchFilterState(applied.viewMode);
        setRawSearchTerm('');
        setRawParticipants('');
        setApplied(clean);
        sessionStorage.removeItem('orme_location_filters');
        sessionStorage.removeItem('orme_location_scroll_y');
        setLiveAnnouncement('Tutti i filtri sono stati azzerati.');
    };

    const openFiltersModalWithTab = (tab: FilterModalTab) => {
        const parsedNum = rawParticipants.trim() === '' ? null : parseInt(rawParticipants, 10);
        const validNum = parsedNum && !isNaN(parsedNum) && parsedNum > 0 ? parsedNum : null;
        setDraft({
            ...applied,
            searchTerm: rawSearchTerm,
            participants: validNum,
        });
        setDraftProvinceSearch('');
        setFilterModalTab(tab);
        setShowFiltersModal(true);
    };

    const closeFiltersModal = useCallback((restoreFocus = true) => {
        setShowFiltersModal(false);
        if (restoreFocus) {
            requestAnimationFrame(() => filtersTriggerRef.current?.focus());
        }
    }, []);

    // Gestione Esc + Focus Trap dentro la modale "Altri filtri"
    useEffect(() => {
        if (!showFiltersModal) return;
        const container = modalContainerRef.current;
        requestAnimationFrame(() => {
            const firstFocusable = container?.querySelector<HTMLElement>(
                'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
            );
            firstFocusable?.focus();
        });

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                closeFiltersModal(true);
                return;
            }
            if (e.key === 'Tab' && container) {
                const focusables = Array.from(
                    container.querySelectorAll<HTMLElement>(
                        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
                    )
                );
                if (focusables.length === 0) return;
                const first = focusables[0];
                const last = focusables[focusables.length - 1];
                if (e.shiftKey && document.activeElement === first) {
                    e.preventDefault();
                    last.focus();
                } else if (!e.shiftKey && document.activeElement === last) {
                    e.preventDefault();
                    first.focus();
                }
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [showFiltersModal, closeFiltersModal]);

    // Elenco province canoniche deduplicate per bozza
    const availableDraftProvinces = useMemo(() => {
        const list =
            draft.selectedRegions.length > 0
                ? draft.selectedRegions.flatMap((r) => ITALIAN_PROVINCIAL_DATA[r] || [])
                : ITALIAN_REGIONS.flatMap((r) => ITALIAN_PROVINCIAL_DATA[r] || []);
        return deduplicateProvinces(list);
    }, [draft.selectedRegions]);

    const filteredDraftProvinces = useMemo(() => {
        if (!draftProvinceSearch.trim()) return availableDraftProvinces;
        return availableDraftProvinces.filter((p) => {
            const code = getProvinceCode(p);
            return textMatchesQuery(`${p} ${code}`, draftProvinceSearch);
        });
    }, [availableDraftProvinces, draftProvinceSearch]);

    const toggleDraftRegion = (region: string) => {
        const exists = draft.selectedRegions.includes(region);
        const nextRegs = exists
            ? draft.selectedRegions.filter((r) => r !== region)
            : [...draft.selectedRegions, region];
        const allowedSet = new Set(
            nextRegs.flatMap((r) => (ITALIAN_PROVINCIAL_DATA[r] || []).map((p) => normalizeSearchText(p)))
        );
        const nextProvs =
            nextRegs.length > 0
                ? draft.selectedProvinces.filter((p) => allowedSet.has(normalizeSearchText(p)))
                : draft.selectedProvinces;
        setDraft({ ...draft, selectedRegions: nextRegs, selectedProvinces: nextProvs });
    };

    const handleDownloadOfflineCatalog = async () => {
        if (savingOffline) return;
        setSavingOffline(true);
        try {
            await getLocations(true, { throwOnError: true });
            const nowLabel = new Date().toLocaleDateString('it-IT', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
            });
            localStorage.setItem('orme_public_cache_saved_at', nowLabel);
            setOfflineSavedAt(nowLabel);
            setLiveAnnouncement('Catalogo pubblico salvato per consultazione offline.');
        } catch {
            setLiveAnnouncement('Impossibile scaricare la copia offline adesso.');
        } finally {
            setSavingOffline(false);
        }
    };

    const getUnreadCount = (loc: Location) => {
        if (!currentUser || !loc.lastUpdatedAt) return 0;
        if (loc.lastUpdatedBy === currentUser.id || loc.lastUpdatedBy === currentUser.nickname) return 0;
        const lastViewedAt = locationViews[loc.id];
        const editTime = new Date(loc.lastUpdatedAt).getTime();
        const viewTime = lastViewedAt ? new Date(lastViewedAt).getTime() : 0;
        return editTime > viewTime ? 1 : 0;
    };

    // Calcoli contatori onesti e paginazione
    const activeSummary = applied.viewMode === 'map' ? mapPinsResult : searchResult;
    const totalCount = activeSummary?.totalCount ?? 0;
    const confirmedCount = activeSummary?.confirmedCount ?? 0;
    const candidateCount = activeSummary?.candidateCount ?? 0;
    const candidateAvailableCount = activeSummary?.candidateAvailableCount ?? 0;
    const mappedVerifiedCount = activeSummary?.mappedVerifiedCount ?? 0;
    const unmappedCount = activeSummary?.unmappedCount ?? 0;
    const displayedItems = useMemo(() => {
        return (applied.viewMode === 'map' ? mapPinsResult?.items : searchResult?.items) || [];
    }, [applied.viewMode, mapPinsResult?.items, searchResult?.items]);

    const totalPages = Math.max(1, Math.ceil(totalCount / applied.pageSize));
    const rangeStart = totalCount === 0 ? 0 : (applied.page - 1) * applied.pageSize + 1;
    const rangeEnd = Math.min(totalCount, applied.page * applied.pageSize);

    const advancedFiltersCount =
        applied.selectedProvinces.length +
        (applied.selectedRegions.length > 1 ? applied.selectedRegions.length - 1 : 0) +
        (applied.hasEquippedKitchen ? 1 : 0) +
        (applied.hasGreenSpace ? 1 : 0) +
        (applied.hasWaterPoints ? 1 : 0) +
        (applied.hasHeating ? 1 : 0) +
        (applied.hasDisabledAccess ? 1 : 0) +
        (applied.hasPoles ? 1 : 0) +
        applied.selectedBranches.length +
        applied.selectedActivities.length +
        applied.selectedStaleness.length;

    const hasActiveChips =
        Boolean(applied.searchTerm.trim()) ||
        applied.selectedRegions.length > 0 ||
        applied.selectedProvinces.length > 0 ||
        (applied.participants !== null && applied.participants > 0) ||
        applied.overnightMode !== 'any' ||
        applied.hasTents ||
        applied.hasBeds ||
        applied.hasAccantonamento ||
        applied.hasEquippedKitchen ||
        applied.hasGreenSpace ||
        applied.hasWaterPoints ||
        applied.hasHeating ||
        applied.hasDisabledAccess ||
        applied.hasPoles ||
        applied.selectedBranches.length > 0 ||
        applied.selectedActivities.length > 0 ||
        applied.selectedStaleness.length > 0 ||
        applied.includeCandidates;

    const goToPage = (targetPage: number) => {
        const clamped = Math.max(1, Math.min(totalPages, targetPage));
        setApplied((prev) => ({ ...prev, page: clamped }));
        resultsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    const hasOfflinePublicCache = Boolean(getCachedData<Location[]>('locations'));

    return (
        <div className="w-full space-y-5 relative min-h-[calc(100vh-140px)] pb-12 min-w-0 max-w-full">
            {/* Annunci accessibili per screen reader (non sposta il focus) */}
            <div className="sr-only" aria-live="polite" aria-atomic="true">
                {liveAnnouncement}
            </div>

            {/* Banner Stato Offline con dati pubblici locali */}
            {!isOnline && !offlineNoCache && (
                <div
                    role="status"
                    className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-200 px-4 py-2.5 rounded-2xl flex items-center justify-between gap-3 text-xs font-bold"
                >
                    <div className="flex items-center gap-2">
                        <WifiOff size={16} className="text-amber-800 dark:text-amber-300 shrink-0" aria-hidden="true" />
                        <span>
                            Sei offline: stai consultando la copia pubblica salvata sul dispositivo
                            {offlineSavedAt ? ` (salvata il ${offlineSavedAt})` : ''}.
                        </span>
                    </div>
                </div>
            )}

            {/* Banner Richieste Gruppo in Sospeso (solo capi attivi del gruppo) */}
            {pendingCoCaUsers.length > 0 && (
                <Link
                    to="/verbali/membri?tab=sicurezza"
                    className="block bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 hover:border-amber-500 rounded-2xl p-3.5 transition-all"
                >
                    <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <Clock size={18} className="text-amber-800 dark:text-amber-300 shrink-0" aria-hidden="true" />
                            <p className="text-xs sm:text-sm font-bold text-amber-950 dark:text-amber-200 truncate">
                                {pendingCoCaUsers.length === 1
                                    ? '1 nuova richiesta di ingresso nel tuo gruppo'
                                    : `${pendingCoCaUsers.length} richieste di ingresso nel tuo gruppo`}
                            </p>
                        </div>
                        <span className="text-xs font-bold text-amber-900 dark:text-amber-200 underline shrink-0">Esamina</span>
                    </div>
                </Link>
            )}

            {/* Intestazione Chiara e Semplice: "Trova un luogo" */}
            <div className="space-y-1 pt-1">
                <h1 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white tracking-tight">
                    Trova un luogo
                </h1>
                <p className="text-xs sm:text-sm text-gray-700 dark:text-gray-300 font-medium">
                    Catalogo scout per tutte le associazioni: cerca per zona, partecipanti e sistemazione. I recapiti personali restano protetti.
                </p>
            </div>

            {/* ========================================================================= */}
            {/* BLOCCO RICERCA PRINCIPALE (Zona + Persone + Pernottamento + CTA + Altri)  */}
            {/* ========================================================================= */}
            <form
                onSubmit={handleSearchSubmit}
                role="search"
                aria-label="Cerca luoghi nel catalogo scout"
                className="bg-white dark:bg-gray-800 rounded-3xl p-4 sm:p-5 border border-gray-250 dark:border-gray-700 shadow-xs space-y-3.5"
            >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
                    {/* 1. Ricerca Testuale (nome, comune, provincia, sigla) */}
                    <div className="sm:col-span-2 lg:col-span-4 space-y-1">
                        <label
                            htmlFor="search-text-input"
                            className="block text-xs font-bold text-gray-800 dark:text-gray-200"
                        >
                            Dove o nome struttura
                        </label>
                        <div className="relative">
                            <Search
                                size={18}
                                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-scout-green-dark dark:text-emerald-400 pointer-events-none"
                                aria-hidden="true"
                            />
                            <input
                                id="search-text-input"
                                type="text"
                                value={rawSearchTerm}
                                onChange={(e) => setRawSearchTerm(e.target.value)}
                                placeholder="Es. Santa Giusta, Forlì, BA..."
                                className="w-full h-11 pl-10 pr-10 rounded-xl bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100 border border-gray-300 dark:border-gray-600 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-scout-green placeholder:text-gray-500 dark:placeholder:text-gray-400"
                            />
                            {rawSearchTerm && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setRawSearchTerm('');
                                        setApplied((prev) => ({ ...prev, searchTerm: '', page: 1 }));
                                    }}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[32px] min-h-[32px] flex items-center justify-center text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700 rounded-full cursor-pointer"
                                    aria-label="Cancella testo di ricerca"
                                >
                                    <X size={16} aria-hidden="true" />
                                </button>
                            )}
                        </div>
                    </div>

                    {/* 2. Zona (Regione) in primo piano */}
                    <div className="lg:col-span-3 space-y-1">
                        <label
                            htmlFor="search-region-select"
                            className="block text-xs font-bold text-gray-800 dark:text-gray-200"
                        >
                            Zona (Regione)
                        </label>
                        <select
                            id="search-region-select"
                            value={applied.selectedRegions.length === 1 ? applied.selectedRegions[0] : ''}
                            onChange={(e) => handleInlineRegionChange(e.target.value)}
                            className="w-full h-11 px-3 rounded-xl bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100 border border-gray-300 dark:border-gray-600 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-scout-green cursor-pointer"
                        >
                            <option value="">
                                {applied.selectedRegions.length > 1
                                    ? `${applied.selectedRegions.length} regioni selezionate`
                                    : 'Tutta Italia'}
                            </option>
                            {ITALIAN_REGIONS.map((r) => (
                                <option key={r} value={r}>
                                    {r}
                                </option>
                            ))}
                        </select>
                    </div>

                    {/* 3. Quante persone? */}
                    <div className="lg:col-span-2 space-y-1">
                        <label
                            htmlFor="search-participants-input"
                            className="block text-xs font-bold text-gray-800 dark:text-gray-200"
                        >
                            Quante persone?
                        </label>
                        <input
                            id="search-participants-input"
                            type="number"
                            min={1}
                            max={1000}
                            inputMode="numeric"
                            value={rawParticipants}
                            onChange={(e) => setRawParticipants(e.target.value)}
                            placeholder="Es. 24"
                            className="w-full h-11 px-3 rounded-xl bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100 border border-gray-300 dark:border-gray-600 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-scout-green placeholder:text-gray-500 dark:placeholder:text-gray-400"
                        />
                    </div>

                    {/* 4. Come dormite? (Pernottamento distinto) */}
                    <div className="sm:col-span-2 lg:col-span-3 space-y-1">
                        <label
                            htmlFor="search-overnight-select"
                            className="block text-xs font-bold text-gray-800 dark:text-gray-200"
                        >
                            Come dormite?
                        </label>
                        <select
                            id="search-overnight-select"
                            value={applied.overnightMode}
                            onChange={(e) => handleOvernightSelectChange(e.target.value as OvernightMode)}
                            className="w-full h-11 px-3 rounded-xl bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100 border border-gray-300 dark:border-gray-600 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-scout-green cursor-pointer"
                        >
                            <option value="any">Qualsiasi sistemazione</option>
                            <option value="beds">Posti letto (con materasso)</option>
                            <option value="accantonamento">Al coperto su stuoino (accantonamento)</option>
                            <option value="tents">Spazio tende (campo)</option>
                        </select>
                    </div>
                </div>

                {/* Riga Azioni Principali: CTA Primaria + Altri filtri + Opzione Candidati */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                        <button
                            type="submit"
                            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-scout-green hover:bg-scout-green-dark text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer"
                        >
                            <Search size={17} aria-hidden="true" />
                            <span>Cerca luoghi</span>
                        </button>

                        <button
                            ref={filtersTriggerRef}
                            type="button"
                            onClick={() => openFiltersModalWithTab('services')}
                            aria-haspopup="dialog"
                            aria-expanded={showFiltersModal}
                            className={cn(
                                'min-h-[44px] px-4 py-2.5 rounded-xl border text-sm font-bold inline-flex items-center gap-2 transition-colors cursor-pointer',
                                advancedFiltersCount > 0
                                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border-scout-green text-scout-green-dark dark:text-emerald-200'
                                    : 'bg-white dark:bg-gray-750 border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-gray-700'
                            )}
                        >
                            <SlidersHorizontal size={16} aria-hidden="true" />
                            <span>Altri filtri</span>
                            {advancedFiltersCount > 0 && (
                                <span className="bg-scout-green text-white text-xs font-black px-2 py-0.5 rounded-full">
                                    {advancedFiltersCount}
                                </span>
                            )}
                        </button>
                    </div>

                    {/* Opzione esplicita per includere candidati con dati da confermare */}
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-800 dark:text-gray-200 cursor-pointer select-none min-h-[36px]">
                        <input
                            type="checkbox"
                            checked={applied.includeCandidates}
                            onChange={(e) =>
                                setApplied((prev) => ({
                                    ...prev,
                                    includeCandidates: e.target.checked,
                                    page: 1,
                                }))
                            }
                            className="w-4 h-4 accent-scout-green rounded cursor-pointer"
                        />
                        <span>Mostra anche candidati con dati da confermare</span>
                    </label>
                </div>
            </form>

            {/* Chip Criteri Attivi (ognuno con nome accessibile esplicito e rimozione singola) */}
            {hasActiveChips && (
                <div className="flex flex-wrap items-center gap-2" aria-label="Filtri attivi">
                    <span className="text-xs font-bold text-gray-700 dark:text-gray-300 mr-1">Criteri attivi:</span>

                    {applied.searchTerm.trim() && (
                        <span className="inline-flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-full text-xs font-bold bg-gray-100 dark:bg-gray-700 text-gray-900 dark:text-gray-100 border border-gray-300 dark:border-gray-600">
                            <span>Ricerca: “{applied.searchTerm.trim()}”</span>
                            <button
                                type="button"
                                onClick={() => {
                                    setRawSearchTerm('');
                                    setApplied((p) => ({ ...p, searchTerm: '', page: 1 }));
                                }}
                                className="min-w-[24px] min-h-[24px] flex items-center justify-center hover:bg-gray-200 dark:hover:bg-gray-600 rounded-full cursor-pointer"
                                aria-label="Rimuovi filtro testo ricerca"
                            >
                                <X size={13} aria-hidden="true" />
                            </button>
                        </span>
                    )}

                    {applied.selectedRegions.map((reg) => (
                        <span
                            key={reg}
                            className="inline-flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-full text-xs font-bold bg-emerald-50 dark:bg-emerald-950/50 text-scout-green-dark dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700"
                        >
                            <span>{reg}</span>
                            <button
                                type="button"
                                onClick={() => {
                                    const nextRegs = applied.selectedRegions.filter((r) => r !== reg);
                                    const allowed = new Set(
                                        nextRegs.flatMap((r) =>
                                            (ITALIAN_PROVINCIAL_DATA[r] || []).map((p) => normalizeSearchText(p))
                                        )
                                    );
                                    const nextProvs =
                                        nextRegs.length > 0
                                            ? applied.selectedProvinces.filter((p) =>
                                                  allowed.has(normalizeSearchText(p))
                                              )
                                            : applied.selectedProvinces;
                                    setApplied((p) => ({
                                        ...p,
                                        selectedRegions: nextRegs,
                                        selectedProvinces: nextProvs,
                                        page: 1,
                                    }));
                                }}
                                className="min-w-[24px] min-h-[24px] flex items-center justify-center hover:bg-emerald-200/70 dark:hover:bg-emerald-800/60 rounded-full cursor-pointer"
                                aria-label={`Rimuovi filtro regione ${reg}`}
                            >
                                <X size={13} aria-hidden="true" />
                            </button>
                        </span>
                    ))}

                    {applied.selectedProvinces.map((prov) => (
                        <span
                            key={prov}
                            className="inline-flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-full text-xs font-bold bg-emerald-50 dark:bg-emerald-950/50 text-scout-green-dark dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700"
                        >
                            <span>{formatProvinceLabel(prov)}</span>
                            <button
                                type="button"
                                onClick={() =>
                                    setApplied((p) => ({
                                        ...p,
                                        selectedProvinces: p.selectedProvinces.filter((x) => x !== prov),
                                        page: 1,
                                    }))
                                }
                                className="min-w-[24px] min-h-[24px] flex items-center justify-center hover:bg-emerald-200/70 dark:hover:bg-emerald-800/60 rounded-full cursor-pointer"
                                aria-label={`Rimuovi filtro provincia ${prov}`}
                            >
                                <X size={13} aria-hidden="true" />
                            </button>
                        </span>
                    ))}

                    {applied.participants !== null && applied.participants > 0 && (
                        <span className="inline-flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-full text-xs font-bold bg-blue-50 dark:bg-blue-950/50 text-blue-900 dark:text-blue-200 border border-blue-300 dark:border-blue-700">
                            <span>Almeno {applied.participants} persone</span>
                            <button
                                type="button"
                                onClick={() => {
                                    setRawParticipants('');
                                    setApplied((p) => ({ ...p, participants: null, page: 1 }));
                                }}
                                className="min-w-[24px] min-h-[24px] flex items-center justify-center hover:bg-blue-200/70 dark:hover:bg-blue-800/60 rounded-full cursor-pointer"
                                aria-label="Rimuovi filtro numero persone"
                            >
                                <X size={13} aria-hidden="true" />
                            </button>
                        </span>
                    )}

                    {(applied.overnightMode === 'beds' || applied.hasBeds) && (
                        <span className="inline-flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-full text-xs font-bold bg-blue-50 dark:bg-blue-950/50 text-blue-900 dark:text-blue-200 border border-blue-300 dark:border-blue-700">
                            <BedDouble size={13} aria-hidden="true" />
                            <span>Posti letto</span>
                            <button
                                type="button"
                                onClick={() =>
                                    setApplied((p) => ({
                                        ...p,
                                        overnightMode: 'any',
                                        hasBeds: false,
                                        minBeds: null,
                                        page: 1,
                                    }))
                                }
                                className="min-w-[24px] min-h-[24px] flex items-center justify-center hover:bg-blue-200/70 dark:hover:bg-blue-800/60 rounded-full cursor-pointer"
                                aria-label="Rimuovi filtro posti letto"
                            >
                                <X size={13} aria-hidden="true" />
                            </button>
                        </span>
                    )}

                    {(applied.overnightMode === 'accantonamento' || applied.hasAccantonamento) && (
                        <span className="inline-flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-full text-xs font-bold bg-amber-50 dark:bg-amber-950/50 text-amber-950 dark:text-amber-200 border border-amber-300 dark:border-amber-700">
                            <HomeIcon size={13} aria-hidden="true" />
                            <span>Al coperto (accantonamento)</span>
                            <button
                                type="button"
                                onClick={() =>
                                    setApplied((p) => ({
                                        ...p,
                                        overnightMode: 'any',
                                        hasAccantonamento: false,
                                        minAccantonamento: null,
                                        page: 1,
                                    }))
                                }
                                className="min-w-[24px] min-h-[24px] flex items-center justify-center hover:bg-amber-200/70 dark:hover:bg-amber-800/60 rounded-full cursor-pointer"
                                aria-label="Rimuovi filtro accantonamento al coperto"
                            >
                                <X size={13} aria-hidden="true" />
                            </button>
                        </span>
                    )}

                    {(applied.overnightMode === 'tents' || applied.hasTents) && (
                        <span className="inline-flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-full text-xs font-bold bg-emerald-50 dark:bg-emerald-950/50 text-scout-green-dark dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700">
                            <Tent size={13} aria-hidden="true" />
                            <span>Spazio tende</span>
                            <button
                                type="button"
                                onClick={() =>
                                    setApplied((p) => ({
                                        ...p,
                                        overnightMode: 'any',
                                        hasTents: false,
                                        page: 1,
                                    }))
                                }
                                className="min-w-[24px] min-h-[24px] flex items-center justify-center hover:bg-emerald-200/70 dark:hover:bg-emerald-800/60 rounded-full cursor-pointer"
                                aria-label="Rimuovi filtro spazio tende"
                            >
                                <X size={13} aria-hidden="true" />
                            </button>
                        </span>
                    )}

                    {applied.hasEquippedKitchen && (
                        <span className="inline-flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-full text-xs font-bold bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-100 border border-gray-300 dark:border-gray-600">
                            <Utensils size={13} aria-hidden="true" />
                            <span>Cucina attrezzata</span>
                            <button
                                type="button"
                                onClick={() => setApplied((p) => ({ ...p, hasEquippedKitchen: false, page: 1 }))}
                                className="min-w-[24px] min-h-[24px] flex items-center justify-center hover:bg-gray-200 dark:hover:bg-gray-600 rounded-full cursor-pointer"
                                aria-label="Rimuovi filtro cucina attrezzata"
                            >
                                <X size={13} aria-hidden="true" />
                            </button>
                        </span>
                    )}

                    {applied.hasHeating && (
                        <span className="inline-flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-full text-xs font-bold bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-100 border border-gray-300 dark:border-gray-600">
                            <Flame size={13} aria-hidden="true" />
                            <span>Riscaldamento</span>
                            <button
                                type="button"
                                onClick={() => setApplied((p) => ({ ...p, hasHeating: false, page: 1 }))}
                                className="min-w-[24px] min-h-[24px] flex items-center justify-center hover:bg-gray-200 dark:hover:bg-gray-600 rounded-full cursor-pointer"
                                aria-label="Rimuovi filtro riscaldamento"
                            >
                                <X size={13} aria-hidden="true" />
                            </button>
                        </span>
                    )}

                    {applied.hasWaterPoints && (
                        <span className="inline-flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-full text-xs font-bold bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-100 border border-gray-300 dark:border-gray-600">
                            <Droplets size={13} aria-hidden="true" />
                            <span>Acqua potabile</span>
                            <button
                                type="button"
                                onClick={() => setApplied((p) => ({ ...p, hasWaterPoints: false, page: 1 }))}
                                className="min-w-[24px] min-h-[24px] flex items-center justify-center hover:bg-gray-200 dark:hover:bg-gray-600 rounded-full cursor-pointer"
                                aria-label="Rimuovi filtro acqua potabile"
                            >
                                <X size={13} aria-hidden="true" />
                            </button>
                        </span>
                    )}

                    {applied.hasGreenSpace && (
                        <span className="inline-flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-full text-xs font-bold bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-100 border border-gray-300 dark:border-gray-600">
                            <Trees size={13} aria-hidden="true" />
                            <span>Spazio verde</span>
                            <button
                                type="button"
                                onClick={() => setApplied((p) => ({ ...p, hasGreenSpace: false, page: 1 }))}
                                className="min-w-[24px] min-h-[24px] flex items-center justify-center hover:bg-gray-200 dark:hover:bg-gray-600 rounded-full cursor-pointer"
                                aria-label="Rimuovi filtro spazio verde"
                            >
                                <X size={13} aria-hidden="true" />
                            </button>
                        </span>
                    )}

                    {applied.hasDisabledAccess && (
                        <span className="inline-flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-full text-xs font-bold bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-100 border border-gray-300 dark:border-gray-600">
                            <Accessibility size={13} aria-hidden="true" />
                            <span>Accesso disabili</span>
                            <button
                                type="button"
                                onClick={() => setApplied((p) => ({ ...p, hasDisabledAccess: false, page: 1 }))}
                                className="min-w-[24px] min-h-[24px] flex items-center justify-center hover:bg-gray-200 dark:hover:bg-gray-600 rounded-full cursor-pointer"
                                aria-label="Rimuovi filtro accesso disabili"
                            >
                                <X size={13} aria-hidden="true" />
                            </button>
                        </span>
                    )}

                    {applied.hasPoles && (
                        <span className="inline-flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-full text-xs font-bold bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-100 border border-gray-300 dark:border-gray-600">
                            <span>Pali da costruzione</span>
                            <button
                                type="button"
                                onClick={() => setApplied((p) => ({ ...p, hasPoles: false, page: 1 }))}
                                className="min-w-[24px] min-h-[24px] flex items-center justify-center hover:bg-gray-200 dark:hover:bg-gray-600 rounded-full cursor-pointer"
                                aria-label="Rimuovi filtro pali da costruzione"
                            >
                                <X size={13} aria-hidden="true" />
                            </button>
                        </span>
                    )}

                    {applied.selectedBranches.map((b) => (
                        <span
                            key={b}
                            className="inline-flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-full text-xs font-bold bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-100 border border-gray-300 dark:border-gray-600"
                        >
                            <span>Branca {b}</span>
                            <button
                                type="button"
                                onClick={() =>
                                    setApplied((p) => ({
                                        ...p,
                                        selectedBranches: p.selectedBranches.filter((x) => x !== b),
                                        page: 1,
                                    }))
                                }
                                className="min-w-[24px] min-h-[24px] flex items-center justify-center hover:bg-gray-200 dark:hover:bg-gray-600 rounded-full cursor-pointer"
                                aria-label={`Rimuovi filtro branca ${b}`}
                            >
                                <X size={13} aria-hidden="true" />
                            </button>
                        </span>
                    ))}

                    {applied.selectedActivities.map((act) => (
                        <span
                            key={act}
                            className="inline-flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-full text-xs font-bold bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-100 border border-gray-300 dark:border-gray-600"
                        >
                            <span>{act}</span>
                            <button
                                type="button"
                                onClick={() =>
                                    setApplied((p) => ({
                                        ...p,
                                        selectedActivities: p.selectedActivities.filter((x) => x !== act),
                                        page: 1,
                                    }))
                                }
                                className="min-w-[24px] min-h-[24px] flex items-center justify-center hover:bg-gray-200 dark:hover:bg-gray-600 rounded-full cursor-pointer"
                                aria-label={`Rimuovi filtro attività ${act}`}
                            >
                                <X size={13} aria-hidden="true" />
                            </button>
                        </span>
                    ))}

                    {applied.selectedStaleness.map((lvl) => {
                        const lbl = STALENESS_LEVELS.find((s) => s.level === lvl)?.label || `Stato ${lvl}`;
                        return (
                            <span
                                key={lvl}
                                className="inline-flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-full text-xs font-bold bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-100 border border-gray-300 dark:border-gray-600"
                            >
                                <span>{lbl}</span>
                                <button
                                    type="button"
                                    onClick={() =>
                                        setApplied((p) => ({
                                            ...p,
                                            selectedStaleness: p.selectedStaleness.filter((x) => x !== lvl),
                                            page: 1,
                                        }))
                                    }
                                    className="min-w-[24px] min-h-[24px] flex items-center justify-center hover:bg-gray-200 dark:hover:bg-gray-600 rounded-full cursor-pointer"
                                    aria-label={`Rimuovi filtro stato dati ${lbl}`}
                                >
                                    <X size={13} aria-hidden="true" />
                                </button>
                            </span>
                        );
                    })}

                    {applied.includeCandidates && (
                        <span className="inline-flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-full text-xs font-bold bg-amber-100 dark:bg-amber-950/50 text-amber-950 dark:text-amber-200 border border-amber-300 dark:border-amber-700">
                            <HelpCircle size={13} aria-hidden="true" />
                            <span>Include candidati da confermare</span>
                            <button
                                type="button"
                                onClick={() => setApplied((p) => ({ ...p, includeCandidates: false, page: 1 }))}
                                className="min-w-[24px] min-h-[24px] flex items-center justify-center hover:bg-amber-200/70 dark:hover:bg-amber-800/60 rounded-full cursor-pointer"
                                aria-label="Rimuovi opzione candidati con dati da confermare"
                            >
                                <X size={13} aria-hidden="true" />
                            </button>
                        </span>
                    )}

                    <button
                        type="button"
                        onClick={resetAllFilters}
                        className="text-xs text-red-700 dark:text-red-300 font-bold hover:underline px-2 py-1 cursor-pointer min-h-[32px]"
                    >
                        Azzera tutti
                    </button>
                </div>
            )}

            {/* Barra Risultati Onesta + Switch Elenco/Mappa */}
            <div ref={resultsSectionRef} className="flex flex-wrap justify-between items-center gap-3 pt-1">
                <div className="space-y-0.5 min-w-0">
                    <h2 className="text-sm sm:text-base font-extrabold text-gray-900 dark:text-white flex items-center gap-2">
                        {isLoading ? (
                            <span>Ricerca in corso...</span>
                        ) : loadError ? (
                            <span className="text-red-700 dark:text-red-300">Catalogo non raggiungibile</span>
                        ) : offlineNoCache ? (
                            <span className="text-amber-900 dark:text-amber-200">Catalogo non disponibile offline</span>
                        ) : totalCount === 0 ? (
                            <span>0 luoghi corrispondenti</span>
                        ) : applied.viewMode === 'list' ? (
                            <span>
                                Mostrati {rangeStart}–{rangeEnd} di {totalCount}{' '}
                                {totalCount === 1 ? 'luogo trovato' : 'luoghi trovati'}
                            </span>
                        ) : (
                            <span>
                                {totalCount} {totalCount === 1 ? 'luogo trovato' : 'luoghi trovati'} · {mappedVerifiedCount} pin su mappa
                            </span>
                        )}
                    </h2>

                    {!isLoading && !loadError && !offlineNoCache && totalCount > 0 && (
                        <p className="text-xs text-gray-700 dark:text-gray-300 font-medium">
                            {applied.includeCandidates && candidateCount > 0
                                ? `${confirmedCount} corrispondenze certe · ${candidateCount} candidati con dati da confermare`
                                : `${confirmedCount} ${confirmedCount === 1 ? 'corrispondenza certa' : 'corrispondenze certe'}`}
                            {!applied.includeCandidates && candidateAvailableCount > 0 && (
                                <>
                                    {' · '}
                                    <button
                                        type="button"
                                        onClick={() => setApplied((p) => ({ ...p, includeCandidates: true, page: 1 }))}
                                        className="text-scout-green-dark dark:text-emerald-300 font-bold underline hover:opacity-80 cursor-pointer"
                                    >
                                        + {candidateAvailableCount} con dati da confermare
                                    </button>
                                </>
                            )}
                            {applied.viewMode === 'list' && unmappedCount > 0 && (
                                <span> · {mappedVerifiedCount} con posizione verificata su mappa</span>
                            )}
                        </p>
                    )}
                </div>

                {/* Switch Elenco / Mappa condividendo gli stessi filtri */}
                <div
                    role="group"
                    aria-label="Modalità visualizzazione risultati"
                    className="inline-flex bg-gray-200/80 dark:bg-gray-750 p-1 rounded-xl shrink-0 border border-gray-300 dark:border-gray-600"
                >
                    <button
                        type="button"
                        onClick={() => setApplied((p) => ({ ...p, viewMode: 'list' }))}
                        className={cn(
                            'px-4 py-2 rounded-lg text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-all cursor-pointer min-h-[40px]',
                            applied.viewMode === 'list'
                                ? 'bg-white dark:bg-gray-850 text-scout-green-dark dark:text-emerald-300 shadow-xs font-black'
                                : 'text-gray-700 dark:text-gray-200 hover:text-gray-950'
                        )}
                        aria-pressed={applied.viewMode === 'list'}
                    >
                        <List size={15} aria-hidden="true" />
                        <span>Elenco</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setApplied((p) => ({ ...p, viewMode: 'map' }))}
                        className={cn(
                            'px-4 py-2 rounded-lg text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-all cursor-pointer min-h-[40px]',
                            applied.viewMode === 'map'
                                ? 'bg-white dark:bg-gray-850 text-scout-green-dark dark:text-emerald-300 shadow-xs font-black'
                                : 'text-gray-700 dark:text-gray-200 hover:text-gray-950'
                        )}
                        aria-pressed={applied.viewMode === 'map'}
                    >
                        <MapIcon size={15} aria-hidden="true" />
                        <span>Mappa</span>
                    </button>
                </div>
            </div>

            {/* ========================================================================= */}
            {/* QUATTRO STATI DISTINTI: OFFLINE · ERRORE · QUERY ZERO · FILTRI STRETTI   */}
            {/* ========================================================================= */}
            {offlineNoCache ? (
                <div
                    role="alert"
                    className="flex flex-col items-center justify-center py-12 px-4 text-center bg-amber-50 dark:bg-amber-950/30 rounded-3xl border border-amber-300 dark:border-amber-700 space-y-4"
                >
                    <div className="w-14 h-14 rounded-2xl bg-amber-100 dark:bg-amber-900/50 flex items-center justify-center text-amber-800 dark:text-amber-300">
                        <WifiOff size={28} aria-hidden="true" />
                    </div>
                    <div className="max-w-md space-y-1.5">
                        <h3 className="text-lg font-black text-amber-950 dark:text-amber-100">
                            Sei offline senza copia salvata
                        </h3>
                        <p className="text-xs sm:text-sm text-amber-900 dark:text-amber-200">
                            Non c'è connessione e il catalogo pubblico non è stato salvato in precedenza su questo dispositivo. I tuoi criteri di ricerca sono stati mantenuti.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => fetchActiveView(applied)}
                        className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-scout-green text-white text-sm font-bold hover:bg-scout-green-dark transition-colors cursor-pointer"
                    >
                        <RefreshCw size={15} aria-hidden="true" />
                        <span>Riprova</span>
                    </button>
                </div>
            ) : loadError ? (
                <div
                    role="alert"
                    className="flex flex-col items-center justify-center py-12 px-4 text-center bg-red-50 dark:bg-red-950/25 rounded-3xl border border-red-300 dark:border-red-700 space-y-4"
                >
                    <div className="w-14 h-14 rounded-2xl bg-red-100 dark:bg-red-900/50 flex items-center justify-center text-red-700 dark:text-red-300">
                        <AlertTriangle size={28} aria-hidden="true" />
                    </div>
                    <div className="max-w-md space-y-1.5">
                        <h3 className="text-lg font-black text-red-950 dark:text-red-100">
                            Errore di connessione al catalogo
                        </h3>
                        <p className="text-xs sm:text-sm text-red-800 dark:text-red-200">
                            {loadError} I tuoi filtri e la ricerca attuale sono rimasti intatti.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => fetchActiveView(applied)}
                        className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-scout-green text-white text-sm font-bold hover:bg-scout-green-dark transition-colors cursor-pointer"
                    >
                        <RefreshCw size={15} aria-hidden="true" />
                        <span>Riprova</span>
                    </button>
                </div>
            ) : isLoading && displayedItems.length === 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {[1, 2, 3, 4, 5, 6].map((idx) => (
                        <div
                            key={idx}
                            className="h-52 rounded-2xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 animate-pulse p-5"
                        />
                    ))}
                </div>
            ) : totalCount === 0 && applied.searchTerm.trim() !== '' ? (
                /* Stato 3: QUERY TESTUALE ZERO RISULTATI */
                <div className="flex flex-col items-center justify-center py-14 px-4 text-center bg-white dark:bg-gray-800 rounded-3xl border border-gray-250 dark:border-gray-700 space-y-4">
                    <div className="w-14 h-14 rounded-2xl bg-gray-100 dark:bg-gray-700 flex items-center justify-center text-gray-600 dark:text-gray-300">
                        <Search size={28} aria-hidden="true" />
                    </div>
                    <div className="max-w-lg space-y-1.5">
                        <h3 className="text-lg font-black text-gray-900 dark:text-white">
                            Nessun luogo trovato per “{applied.searchTerm.trim()}”
                        </h3>
                        <p className="text-xs sm:text-sm text-gray-700 dark:text-gray-300">
                            Verifica l'ortografia o rimuovi solo la parola cercata: zona e altri filtri resteranno selezionati.
                        </p>
                    </div>
                    <div className="flex flex-wrap gap-2.5 justify-center pt-1">
                        <button
                            type="button"
                            onClick={() => {
                                setRawSearchTerm('');
                                setApplied((p) => ({ ...p, searchTerm: '', page: 1 }));
                            }}
                            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-scout-green hover:bg-scout-green-dark text-white text-sm font-bold cursor-pointer"
                        >
                            Cancella la ricerca
                        </button>
                        {!applied.includeCandidates && candidateAvailableCount > 0 && (
                            <button
                                type="button"
                                onClick={() => setApplied((p) => ({ ...p, includeCandidates: true, page: 1 }))}
                                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-100 dark:bg-amber-950/50 text-amber-950 dark:text-amber-200 border border-amber-300 dark:border-amber-700 text-sm font-bold cursor-pointer"
                            >
                                Mostra {candidateAvailableCount} candidati da confermare
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={resetAllFilters}
                            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-100 text-sm font-bold hover:bg-gray-200 dark:hover:bg-gray-600 cursor-pointer"
                        >
                            Azzera tutti i filtri
                        </button>
                    </div>
                </div>
            ) : totalCount === 0 ? (
                /* Stato 4: FILTRI TROPPO STRETTI (con correzioni mirate senza ripartire da capo) */
                <div className="flex flex-col items-center justify-center py-14 px-4 text-center bg-white dark:bg-gray-800 rounded-3xl border border-gray-250 dark:border-gray-700 space-y-4">
                    <div className="w-14 h-14 rounded-2xl bg-amber-100 dark:bg-amber-950/50 flex items-center justify-center text-amber-800 dark:text-amber-300">
                        <SlidersHorizontal size={26} aria-hidden="true" />
                    </div>
                    <div className="max-w-lg space-y-1.5">
                        <h3 className="text-lg font-black text-gray-900 dark:text-white">
                            Nessun luogo corrisponde a tutti i filtri attivi
                        </h3>
                        <p className="text-xs sm:text-sm text-gray-700 dark:text-gray-300">
                            {candidateAvailableCount > 0 && !applied.includeCandidates
                                ? `Esistono ${candidateAvailableCount} strutture compatibili ma con alcuni dati non ancora confermati (es. letti o riscaldamento non indicati).`
                                : 'Prova ad allargare uno specifico requisito senza perdere tutta la ricerca.'}
                        </p>
                    </div>
                    <div className="flex flex-wrap gap-2.5 justify-center pt-1">
                        {!applied.includeCandidates && candidateAvailableCount > 0 && (
                            <button
                                type="button"
                                onClick={() => setApplied((p) => ({ ...p, includeCandidates: true, page: 1 }))}
                                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-scout-green hover:bg-scout-green-dark text-white text-sm font-bold cursor-pointer"
                            >
                                Mostra {candidateAvailableCount} candidati da confermare
                            </button>
                        )}
                        {applied.hasHeating && (
                            <button
                                type="button"
                                onClick={() => setApplied((p) => ({ ...p, hasHeating: false, page: 1 }))}
                                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-gray-100 dark:bg-gray-700 text-gray-900 dark:text-gray-100 border border-gray-300 dark:border-gray-600 text-xs sm:text-sm font-bold cursor-pointer"
                            >
                                Togli “Riscaldamento”
                            </button>
                        )}
                        {applied.hasEquippedKitchen && (
                            <button
                                type="button"
                                onClick={() => setApplied((p) => ({ ...p, hasEquippedKitchen: false, page: 1 }))}
                                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-gray-100 dark:bg-gray-700 text-gray-900 dark:text-gray-100 border border-gray-300 dark:border-gray-600 text-xs sm:text-sm font-bold cursor-pointer"
                            >
                                Togli “Cucina attrezzata”
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => openFiltersModalWithTab('services')}
                            className="min-h-[44px] px-4 py-2.5 rounded-xl border border-scout-green text-scout-green-dark dark:text-emerald-300 text-sm font-bold hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer"
                        >
                            Modifica filtri
                        </button>
                        <button
                            type="button"
                            onClick={resetAllFilters}
                            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-100 text-sm font-bold hover:bg-gray-200 dark:hover:bg-gray-600 cursor-pointer"
                        >
                            Azzera tutti
                        </button>
                    </div>
                </div>
            ) : applied.viewMode === 'list' ? (
                /* CONTENUTO ELENCO PAGINATO */
                <div className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 lg:gap-5 w-full min-w-0 max-w-full">
                        {displayedItems.map((location) => (
                            <LocationCard
                                key={location.id}
                                location={location}
                                unreadModificationsCount={getUnreadCount(location)}
                            />
                        ))}
                    </div>

                    {/* Paginazione Lato Server */}
                    {totalPages > 1 && (
                        <nav
                            aria-label="Paginazione risultati"
                            className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white dark:bg-gray-800 rounded-2xl p-3.5 border border-gray-250 dark:border-gray-700 shadow-2xs"
                        >
                            <div className="text-xs sm:text-sm font-bold text-gray-700 dark:text-gray-300">
                                Pagina {applied.page} di {totalPages} · {totalCount} luoghi totali
                            </div>

                            <div className="flex flex-wrap items-center justify-center gap-2">
                                <button
                                    type="button"
                                    disabled={applied.page <= 1 || isLoading}
                                    onClick={() => goToPage(applied.page - 1)}
                                    className="min-h-[44px] px-3.5 py-2 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-750 text-gray-800 dark:text-gray-100 text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed hover:bg-gray-50 cursor-pointer"
                                >
                                    <ChevronLeft size={16} aria-hidden="true" />
                                    <span>Pagina precedente</span>
                                </button>

                                {totalPages > 4 && (
                                    <label className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-700 dark:text-gray-300">
                                        <span>Vai a:</span>
                                        <select
                                            aria-label="Seleziona pagina risultati"
                                            value={applied.page}
                                            onChange={(e) => goToPage(Number(e.target.value))}
                                            className="min-h-[44px] px-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100 text-xs sm:text-sm font-bold cursor-pointer"
                                        >
                                            {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((pNum) => (
                                                <option key={pNum} value={pNum}>
                                                    Pag. {pNum}
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                )}

                                <button
                                    type="button"
                                    disabled={applied.page >= totalPages || isLoading}
                                    onClick={() => goToPage(applied.page + 1)}
                                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-scout-green hover:bg-scout-green-dark text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                                >
                                    <span>Pagina successiva</span>
                                    <ChevronRight size={16} aria-hidden="true" />
                                </button>
                            </div>
                        </nav>
                    )}
                </div>
            ) : (
                /* CONTENUTO MAPPA CONDIVISO CON GLI STESSI FILTRI E CONTEGGI */
                <InteractiveMap
                    locations={displayedItems}
                    totalMatchingCount={totalCount}
                    mappedVerifiedCount={mappedVerifiedCount}
                    unmappedCount={unmappedCount}
                    onSwitchToList={() => setApplied((p) => ({ ...p, viewMode: 'list' }))}
                />
            )}

            {/* Piè pagina discreto: Proponi luogo + Salvataggio pubblico offline opt-in */}
            <footer className="pt-4 border-t border-gray-200 dark:border-gray-700 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-gray-700 dark:text-gray-300">
                <div className="flex flex-wrap items-center gap-3">
                    <span>Conosci una base scout o un terreno mancante?</span>
                    <Link
                        to="/add"
                        className="font-bold text-scout-green-dark dark:text-emerald-300 underline hover:opacity-80 py-1"
                    >
                        Proponi un nuovo luogo
                    </Link>
                </div>

                {isOnline && (
                    <button
                        type="button"
                        onClick={handleDownloadOfflineCatalog}
                        disabled={savingOffline}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-200 font-bold inline-flex items-center gap-1.5 hover:border-scout-green cursor-pointer"
                    >
                        <Download size={14} aria-hidden="true" />
                        <span>
                            {savingOffline
                                ? 'Salvataggio copia pubblica...'
                                : hasOfflinePublicCache
                                  ? `Aggiorna copia offline${offlineSavedAt ? ` (${offlineSavedAt})` : ''}`
                                  : 'Salva catalogo pubblico offline'}
                        </span>
                    </button>
                )}
            </footer>

            {/* ========================================================================= */}
            {/* DIALOG "ALTRI FILTRI" CON GESTIONE FOCUS, TAB ED ESCAPE                   */}
            {/* ========================================================================= */}
            {showFiltersModal && (
                <div
                    className="fixed inset-0 bg-black/60 z-[70] flex items-center justify-center p-3 sm:p-4 backdrop-blur-xs"
                    onClick={() => closeFiltersModal(true)}
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="filters-dialog-title"
                >
                    <div
                        ref={modalContainerRef}
                        className="bg-white dark:bg-gray-850 rounded-3xl w-full max-w-xl max-h-[90vh] flex flex-col shadow-2xl border border-gray-250 dark:border-gray-700 text-gray-900 dark:text-gray-100 overflow-hidden"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Header Dialog */}
                        <div className="flex justify-between items-center px-5 py-4 border-b border-gray-200 dark:border-gray-700">
                            <div>
                                <h2 id="filters-dialog-title" className="text-lg font-black text-gray-900 dark:text-white">
                                    Altri filtri
                                </h2>
                                <p className="text-xs text-gray-600 dark:text-gray-300 font-medium">
                                    Servizi avanzati, province e criteri aggiuntivi
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => closeFiltersModal(true)}
                                className="min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-gray-100 dark:hover:bg-gray-750 rounded-full text-gray-700 dark:text-gray-200 cursor-pointer"
                                aria-label="Chiudi finestra altri filtri"
                            >
                                <X size={20} aria-hidden="true" />
                            </button>
                        </div>

                        {/* Tab Sezioni Modale */}
                        <div
                            role="tablist"
                            aria-label="Categorie filtri"
                            className="flex overflow-x-auto px-4 pt-2.5 pb-1.5 gap-1.5 border-b border-gray-200 dark:border-gray-700"
                        >
                            {[
                                { id: 'services' as FilterModalTab, label: 'Servizi', icon: Utensils },
                                { id: 'geography' as FilterModalTab, label: 'Zone e Province', icon: MapPin },
                                { id: 'needs' as FilterModalTab, label: 'Pernottamento', icon: BedDouble },
                                { id: 'activities' as FilterModalTab, label: 'Branche', icon: ShieldCheck },
                                { id: 'staleness' as FilterModalTab, label: 'Stato dati', icon: Clock },
                            ].map((t) => (
                                <button
                                    key={t.id}
                                    type="button"
                                    role="tab"
                                    aria-selected={filterModalTab === t.id}
                                    onClick={() => setFilterModalTab(t.id)}
                                    className={cn(
                                        'min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer flex items-center gap-1.5',
                                        filterModalTab === t.id
                                            ? 'bg-scout-green text-white shadow-xs'
                                            : 'text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-750'
                                    )}
                                >
                                    <t.icon size={14} aria-hidden="true" />
                                    <span>{t.label}</span>
                                </button>
                            ))}
                        </div>

                        {/* Corpo Scrollabile */}
                        <div className="flex-1 overflow-y-auto p-5 space-y-5">
                            {/* TAB SERVIZI */}
                            {filterModalTab === 'services' && (
                                <div className="space-y-4">
                                    <h3 className="text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300">
                                        Dotazioni e Servizi della Struttura
                                    </h3>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                        {[
                                            { label: 'Cucina attrezzata', val: draft.hasEquippedKitchen, key: 'hasEquippedKitchen' as const, icon: Utensils },
                                            { label: 'Riscaldamento', val: draft.hasHeating, key: 'hasHeating' as const, icon: Flame },
                                            { label: "Punti d'acqua potabile", val: draft.hasWaterPoints, key: 'hasWaterPoints' as const, icon: Droplets },
                                            { label: 'Spazio verde / Prato', val: draft.hasGreenSpace, key: 'hasGreenSpace' as const, icon: Trees },
                                            { label: 'Accesso disabili', val: draft.hasDisabledAccess, key: 'hasDisabledAccess' as const, icon: Accessibility },
                                            { label: 'Pali da costruzione', val: draft.hasPoles, key: 'hasPoles' as const, icon: ShieldCheck },
                                        ].map((serv) => (
                                            <button
                                                key={serv.label}
                                                type="button"
                                                aria-pressed={Boolean(serv.val)}
                                                onClick={() => setDraft({ ...draft, [serv.key]: !serv.val })}
                                                className={cn(
                                                    'min-h-[44px] p-3 rounded-xl border text-xs sm:text-sm font-bold flex items-center justify-between transition-colors cursor-pointer text-left',
                                                    serv.val
                                                        ? 'bg-emerald-50 dark:bg-emerald-950/50 border-scout-green text-scout-green-dark dark:text-emerald-200'
                                                        : 'bg-white dark:bg-gray-750 border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-100 hover:border-gray-400'
                                                )}
                                            >
                                                <span className="flex items-center gap-2">
                                                    <serv.icon size={16} className="shrink-0" aria-hidden="true" />
                                                    <span>{serv.label}</span>
                                                </span>
                                                {serv.val && <Check size={15} className="text-scout-green-dark dark:text-emerald-300 shrink-0" aria-hidden="true" />}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* TAB GEOGRAFIA MULTIPLA (con province canoniche deduplicate) */}
                            {filterModalTab === 'geography' && (
                                <div className="space-y-4">
                                    <div>
                                        <div className="flex justify-between items-center mb-2">
                                            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300">
                                                Regioni (selezione multipla)
                                            </h3>
                                            {draft.selectedRegions.length > 0 && (
                                                <button
                                                    type="button"
                                                    onClick={() => setDraft({ ...draft, selectedRegions: [] })}
                                                    className="text-xs text-red-700 dark:text-red-300 hover:underline font-bold cursor-pointer"
                                                >
                                                    Deseleziona tutte
                                                </button>
                                            )}
                                        </div>
                                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-44 overflow-y-auto p-1.5 border border-gray-200 dark:border-gray-700 rounded-xl bg-gray-50 dark:bg-gray-800">
                                            {ITALIAN_REGIONS.map((region) => {
                                                const isSelected = draft.selectedRegions.includes(region);
                                                return (
                                                    <button
                                                        key={region}
                                                        type="button"
                                                        aria-pressed={isSelected}
                                                        onClick={() => toggleDraftRegion(region)}
                                                        className={cn(
                                                            'min-h-[38px] flex items-center gap-2 p-2 rounded-lg text-xs font-bold border text-left cursor-pointer',
                                                            isSelected
                                                                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-scout-green text-scout-green-dark dark:text-emerald-200'
                                                                : 'bg-white dark:bg-gray-750 border-gray-250 dark:border-gray-600 text-gray-800 dark:text-gray-200'
                                                        )}
                                                    >
                                                        <span className="truncate">{region}</span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    <div>
                                        <div className="flex justify-between items-center mb-2">
                                            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300">
                                                Province (codice canonico)
                                            </h3>
                                            {draft.selectedProvinces.length > 0 && (
                                                <button
                                                    type="button"
                                                    onClick={() => setDraft({ ...draft, selectedProvinces: [] })}
                                                    className="text-xs text-red-700 dark:text-red-300 hover:underline font-bold cursor-pointer"
                                                >
                                                    Resetta
                                                </button>
                                            )}
                                        </div>
                                        <input
                                            type="text"
                                            aria-label="Cerca provincia per nome o sigla"
                                            placeholder="Cerca provincia o sigla (es. Roma, RM, Bari, BA)..."
                                            value={draftProvinceSearch}
                                            onChange={(e) => setDraftProvinceSearch(e.target.value)}
                                            className="w-full h-10 px-3 mb-2 text-xs rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100"
                                        />
                                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-44 overflow-y-auto p-1.5 border border-gray-200 dark:border-gray-700 rounded-xl bg-gray-50 dark:bg-gray-800">
                                            {filteredDraftProvinces.map((prov) => {
                                                const isSelected = draft.selectedProvinces.includes(prov);
                                                return (
                                                    <button
                                                        key={prov}
                                                        type="button"
                                                        aria-pressed={isSelected}
                                                        onClick={() => {
                                                            const next = isSelected
                                                                ? draft.selectedProvinces.filter((p) => p !== prov)
                                                                : [...draft.selectedProvinces, prov];
                                                            setDraft({ ...draft, selectedProvinces: next });
                                                        }}
                                                        className={cn(
                                                            'min-h-[38px] flex items-center gap-1.5 p-2 rounded-lg text-xs font-bold border text-left cursor-pointer',
                                                            isSelected
                                                                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-scout-green text-scout-green-dark dark:text-emerald-200'
                                                                : 'bg-white dark:bg-gray-750 border-gray-250 dark:border-gray-600 text-gray-800 dark:text-gray-200'
                                                        )}
                                                    >
                                                        <span className="truncate">{formatProvinceLabel(prov)}</span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* TAB PERNOTTAMENTO AVANZATO */}
                            {filterModalTab === 'needs' && (
                                <div className="space-y-4">
                                    <div className="space-y-2">
                                        <label
                                            htmlFor="modal-participants-input"
                                            className="block text-xs font-bold text-gray-800 dark:text-gray-200"
                                        >
                                            Numero minimo partecipanti:
                                        </label>
                                        <input
                                            id="modal-participants-input"
                                            type="number"
                                            min={1}
                                            max={1000}
                                            value={draft.participants ?? ''}
                                            onChange={(e) => {
                                                const val = e.target.value === '' ? null : parseInt(e.target.value, 10);
                                                setDraft({ ...draft, participants: val && val > 0 ? val : null });
                                            }}
                                            placeholder="Es. 24"
                                            className="w-full h-11 px-3 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-300 dark:border-gray-600 text-sm font-bold text-gray-900 dark:text-white"
                                        />
                                    </div>

                                    <div className="grid grid-cols-1 gap-2.5">
                                        {[
                                            { id: 'any' as OvernightMode, title: 'Qualsiasi sistemazione', desc: 'Cerca tra posti letto e spazi al coperto (e tende se non escluso)' },
                                            { id: 'beds' as OvernightMode, title: 'Solo con posti letto', desc: 'Richiede letti con materasso sufficienti per tutti i partecipanti' },
                                            { id: 'accantonamento' as OvernightMode, title: 'Al coperto su stuoino (accantonamento)', desc: 'Richiede capienza al coperto dichiarata sufficiente' },
                                            { id: 'tents' as OvernightMode, title: 'Solo spazio tende', desc: 'Richiede area campeggio per tende (capienza campo da confermare)' },
                                        ].map((opt) => (
                                            <button
                                                key={opt.id}
                                                type="button"
                                                aria-pressed={draft.overnightMode === opt.id}
                                                onClick={() =>
                                                    setDraft({
                                                        ...draft,
                                                        overnightMode: opt.id,
                                                        hasBeds: opt.id === 'beds',
                                                        hasAccantonamento: opt.id === 'accantonamento',
                                                        hasTents: opt.id === 'tents',
                                                    })
                                                }
                                                className={cn(
                                                    'p-3 rounded-xl border text-left cursor-pointer min-h-[54px]',
                                                    draft.overnightMode === opt.id
                                                        ? 'bg-emerald-50 dark:bg-emerald-950/50 border-scout-green text-scout-green-dark dark:text-emerald-200'
                                                        : 'bg-white dark:bg-gray-750 border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-200'
                                                )}
                                            >
                                                <div className="flex items-center justify-between">
                                                    <span className="text-xs sm:text-sm font-bold">{opt.title}</span>
                                                    {draft.overnightMode === opt.id && <Check size={15} aria-hidden="true" />}
                                                </div>
                                                <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5">{opt.desc}</p>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* TAB BRANCHE */}
                            {filterModalTab === 'activities' && (
                                <div className="space-y-4">
                                    <div>
                                        <h3 className="text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300 mb-2">
                                            Branca
                                        </h3>
                                        <div className="flex flex-wrap gap-2">
                                            {Object.keys(BRANCH_ACTIVITIES).map((branch) => {
                                                const isSel = draft.selectedBranches.includes(branch);
                                                return (
                                                    <button
                                                        key={branch}
                                                        type="button"
                                                        aria-pressed={isSel}
                                                        onClick={() => {
                                                            const next = isSel
                                                                ? draft.selectedBranches.filter((b) => b !== branch)
                                                                : [...draft.selectedBranches, branch];
                                                            setDraft({ ...draft, selectedBranches: next });
                                                        }}
                                                        className={cn(
                                                            'min-h-[38px] px-4 py-1.5 rounded-full text-xs font-bold border cursor-pointer',
                                                            isSel
                                                                ? 'bg-scout-green text-white border-scout-green'
                                                                : 'bg-white dark:bg-gray-750 text-gray-800 dark:text-gray-200 border-gray-300 dark:border-gray-600'
                                                        )}
                                                    >
                                                        {branch}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    <div>
                                        <h3 className="text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300 mb-2">
                                            Attività
                                        </h3>
                                        <div className="flex flex-wrap gap-1.5">
                                            {Array.from(new Set(Object.values(BRANCH_ACTIVITIES).flat()))
                                                .sort()
                                                .map((activity) => {
                                                    const isSel = draft.selectedActivities.includes(activity);
                                                    return (
                                                        <button
                                                            key={activity}
                                                            type="button"
                                                            aria-pressed={isSel}
                                                            onClick={() => {
                                                                const next = isSel
                                                                    ? draft.selectedActivities.filter((a) => a !== activity)
                                                                    : [...draft.selectedActivities, activity];
                                                                setDraft({ ...draft, selectedActivities: next });
                                                            }}
                                                            className={cn(
                                                                'min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold border cursor-pointer',
                                                                isSel
                                                                    ? 'bg-scout-blue text-white border-scout-blue'
                                                                    : 'bg-white dark:bg-gray-750 text-gray-800 dark:text-gray-200 border-gray-300 dark:border-gray-600'
                                                            )}
                                                        >
                                                            {activity}
                                                        </button>
                                                    );
                                                })}
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* TAB STATO AGGIORNAMENTO */}
                            {filterModalTab === 'staleness' && (
                                <div className="space-y-3">
                                    <h3 className="text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300">
                                        Data ultima modifica scheda
                                    </h3>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                        {STALENESS_LEVELS.map((s) => {
                                            const isSel = draft.selectedStaleness.includes(s.level);
                                            return (
                                                <button
                                                    key={s.level}
                                                    type="button"
                                                    aria-pressed={isSel}
                                                    onClick={() => {
                                                        const next = isSel
                                                            ? draft.selectedStaleness.filter((x) => x !== s.level)
                                                            : [...draft.selectedStaleness, s.level];
                                                        setDraft({ ...draft, selectedStaleness: next });
                                                    }}
                                                    className={cn(
                                                        'min-h-[44px] flex items-center justify-between p-3 rounded-xl text-xs font-bold border cursor-pointer',
                                                        isSel
                                                            ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900 border-gray-900 dark:border-white'
                                                            : 'bg-white dark:bg-gray-750 text-gray-800 dark:text-gray-200 border-gray-300 dark:border-gray-600'
                                                    )}
                                                >
                                                    <span className="flex items-center gap-2">
                                                        <span className={cn('w-2.5 h-2.5 rounded-full shrink-0', s.color)} aria-hidden="true" />
                                                        <span>{s.label}</span>
                                                    </span>
                                                    {isSel && <Check size={14} aria-hidden="true" />}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {/* Toggle Candidati visibile in qualsiasi tab della modale */}
                            <div className="pt-3 border-t border-gray-200 dark:border-gray-700">
                                <label className="flex items-start gap-2.5 text-xs font-bold text-gray-800 dark:text-gray-100 cursor-pointer p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700">
                                    <input
                                        type="checkbox"
                                        checked={draft.includeCandidates}
                                        onChange={(e) => setDraft({ ...draft, includeCandidates: e.target.checked })}
                                        className="w-4 h-4 mt-0.5 accent-scout-green cursor-pointer"
                                    />
                                    <span>
                                        Mostra anche candidati con dati da confermare
                                        <span className="block font-medium text-gray-700 dark:text-gray-300 mt-0.5">
                                            Non vengono mai mostrati come corrispondenze certe e riportano sempre cosa va verificato.
                                        </span>
                                    </span>
                                </label>
                            </div>
                        </div>

                        {/* Footer Dialog */}
                        <div className="p-4 bg-gray-50 dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700 flex items-center justify-between gap-3">
                            <button
                                type="button"
                                onClick={() => setDraft(createDefaultSearchFilterState(draft.viewMode))}
                                className="min-h-[40px] px-2 text-xs text-red-700 dark:text-red-300 font-bold hover:underline cursor-pointer"
                            >
                                Azzera bozza
                            </button>

                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => closeFiltersModal(true)}
                                    className="min-h-[44px] px-4 py-2 rounded-xl border border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-200 font-bold text-xs hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer"
                                >
                                    Annulla
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setRawSearchTerm(draft.searchTerm);
                                        setRawParticipants(draft.participants ? String(draft.participants) : '');
                                        setApplied({ ...draft, page: 1 });
                                        closeFiltersModal(true);
                                    }}
                                    className="min-h-[44px] px-5 py-2 rounded-xl bg-scout-green hover:bg-scout-green-dark text-white font-bold text-xs sm:text-sm shadow-xs cursor-pointer"
                                >
                                    {draftPreviewCount !== null
                                        ? `Mostra ${draftPreviewCount} ${draftPreviewCount === 1 ? 'luogo' : 'luoghi'}`
                                        : 'Applica filtri'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
