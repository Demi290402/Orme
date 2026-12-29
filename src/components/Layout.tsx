import { useState, useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
    Trophy,
    HelpCircle,
    FileText,
    CalendarDays,
    LogIn,
    Archive,
    Settings,
    Package,
    X,
    ChevronRight,
    ChevronDown,
    CookingPot,
    Clock,
    WifiOff,
    RefreshCw,
    Share2,
    Bus,
    Search,
    Users,
    Sun,
    Moon,
    User as UserIcon,
    Sparkles,
    PlusCircle,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import Logo from '@/components/Logo';
import PWAInstallPrompt from './PWAInstallPrompt';
import { User as UserType } from '@/types';
import { getUser, getAllUsers, getCachedCurrentUser, isActiveGroupMember } from '@/lib/data';
import UserAvatar from '@/components/UserAvatar';
import NotificationBell from '@/components/NotificationBell';
import { isOnline as checkOnline, getOfflineQueue, syncOfflineQueue } from '@/lib/offline';
import AkelaAssistant from './AkelaAssistant';
import ShareAppModal from '@/components/ShareAppModal';
import TransportModal from '@/components/TransportModal';
import { useSmartwatch } from '@/hooks/useSmartwatch';
import { useTheme } from '@/context/ThemeContext';
import { isAkelaFeatureEnabled } from '@/lib/ai';
import {
    Scout3DChoiceButton,
    Scout3DCtaButton,
    ScoutCrestSvg,
    type ScoutCrestType,
    type ScoutDrapeType,
    type ScoutThemeColor,
} from '@/components/ui/ScoutTactile';
import { SCOUT_PALETTES } from '@/components/ui/scoutTactileTokens';

interface GroupMenuItem {
    icon: React.ElementType;
    label: string;
    path: string;
    description: string;
    color: ScoutThemeColor;
    crest: ScoutCrestType;
    drape: ScoutDrapeType;
    action?: () => void;
    badgeCount?: number;
}

export default function Layout({ children }: { children: React.ReactNode }) {
    const { isSmartwatch } = useSmartwatch();
    const { theme, toggleTheme } = useTheme();
    const location = useLocation();
    const [currentUser, setCurrentUser] = useState<UserType | null>(() => getCachedCurrentUser());
    const [pendingRequestsCount, setPendingRequestsCount] = useState(0);
    const [showGroupMenu, setShowGroupMenu] = useState(false);
    const [showShareModal, setShowShareModal] = useState(false);
    const [showTransportModal, setShowTransportModal] = useState(false);
    const [online, setOnline] = useState(checkOnline());
    const [queueLength, setQueueLength] = useState<number>(() => getOfflineQueue().length);
    const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'error' | 'done'>('idle');

    const groupMenuTriggerDesktopRef = useRef<HTMLButtonElement>(null);
    const groupMenuTriggerMobileRef = useRef<HTMLButtonElement>(null);

    const isActiveMember = isActiveGroupMember(currentUser);
    const isCatalogActive = location.pathname === '/' || location.pathname === '/mappa';
    const isGuideActive = location.pathname === '/guide' || location.pathname === '/come-funziona';

    useEffect(() => {
        getUser()
            .then((u) => {
                setCurrentUser(u);
                if (isActiveGroupMember(u)) {
                    getAllUsers()
                        .then((users) => {
                            const pending = users.filter((usr) => usr.membershipStatus === 'in_attesa');
                            setPendingRequestsCount(pending.length);
                        })
                        .catch(() => setPendingRequestsCount(0));
                } else {
                    setPendingRequestsCount(0);
                }
            })
            .catch(() => {
                setCurrentUser(null);
                setPendingRequestsCount(0);
            });
    }, [location.pathname]);

    useEffect(() => {
        const handleOnline = () => setOnline(true);
        const handleOffline = () => setOnline(false);
        const handleQueue = () => setQueueLength(getOfflineQueue().length);
        const handleSyncStatus = (e: Event) => {
            const status = (e as CustomEvent).detail;
            setSyncStatus(status);
            if (status === 'done') {
                setTimeout(() => setSyncStatus('idle'), 3000);
            }
        };

        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);
        window.addEventListener('offline_queue_changed', handleQueue);
        window.addEventListener('offline_sync_status', handleSyncStatus);

        return () => {
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
            window.removeEventListener('offline_queue_changed', handleQueue);
            window.removeEventListener('offline_sync_status', handleSyncStatus);
        };
    }, []);

    // Close menu with Escape & restore focus cleanly
    const closeGroupMenu = (restoreFocus = false) => {
        setShowGroupMenu(false);
        if (restoreFocus) {
            requestAnimationFrame(() => {
                if (window.innerWidth >= 768) {
                    groupMenuTriggerDesktopRef.current?.focus();
                } else {
                    groupMenuTriggerMobileRef.current?.focus();
                }
            });
        }
    };

    useEffect(() => {
        if (!showGroupMenu) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                closeGroupMenu(true);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [showGroupMenu]);

    // Riservato ESCLUSIVAMENTE a membri attivi del proprio gruppo
    const activeGroupItems: GroupMenuItem[] = [
        {
            icon: FileText,
            label: 'Verbali & Membri',
            path: '/verbali',
            description: 'Diario Co.Ca. e censimento',
            color: 'wood',
            crest: 'notebook_lily',
            drape: 'stars',
            badgeCount: pendingRequestsCount,
        },
        {
            icon: CalendarDays,
            label: 'Calendario',
            path: '/calendario',
            description: 'Uscite, campi ed eventi',
            color: 'emerald',
            crest: 'calendar_pennant',
            drape: 'pine',
        },
        {
            icon: CookingPot,
            label: 'Cambusa',
            path: '/cambusa',
            description: 'Menu, portate e spesa',
            color: 'emerald',
            crest: 'campfire',
            drape: 'pine',
        },
        {
            icon: Package,
            label: 'Inventario',
            path: '/inventario',
            description: 'Tende, casse e materiali',
            color: 'sky',
            crest: 'tent',
            drape: 'rope',
        },
        {
            icon: Clock,
            label: "Lista d'Attesa",
            path: '/lista-attesa',
            description: 'Iscrizioni e famiglie',
            color: 'amber',
            crest: 'wolf_ears',
            drape: 'footprints',
        },
        {
            icon: Archive,
            label: 'Storico',
            path: '/storico',
            description: 'Memorie di campi e route',
            color: 'sky',
            crest: 'compass',
            drape: 'contours',
        },
        {
            icon: Bus,
            label: 'Pullman e Trasporti',
            path: '#trasporti',
            description: 'Ditte pullman e preventivi',
            color: 'amber',
            crest: 'bus_trail',
            drape: 'checkered',
            action: () => setShowTransportModal(true),
        },
        {
            icon: PlusCircle,
            label: 'Proponi un luogo',
            path: '/add',
            description: 'Aggiungi base al catalogo',
            color: 'emerald',
            crest: 'footprints',
            drape: 'pine',
        },
        {
            icon: Trophy,
            label: 'Punti & Badge',
            path: '/leaderboard',
            description: 'Classifica e specialità',
            color: 'purple',
            crest: 'trophy_flame',
            drape: 'stars',
        },
        ...(isAkelaFeatureEnabled()
            ? [
                  {
                      icon: Sparkles,
                      label: 'Chiedi ad Akela (AI)',
                      path: '#akela',
                      description: 'Consigli luoghi catalogo',
                      color: 'purple' as ScoutThemeColor,
                      crest: 'lantern' as ScoutCrestType,
                      drape: 'stars' as ScoutDrapeType,
                      action: () => window.dispatchEvent(new CustomEvent('open-akela')),
                  },
              ]
            : []),
    ];

    const isGroupRouteActive =
        location.pathname.startsWith('/verbali') ||
        location.pathname === '/calendario' ||
        location.pathname === '/inventario' ||
        location.pathname.startsWith('/cambusa') ||
        location.pathname.startsWith('/lista-attesa') ||
        location.pathname === '/storico' ||
        location.pathname === '/leaderboard';

    return (
        <div className="min-h-screen bg-scout-beige-light dark:bg-gray-900 font-sans text-gray-900 dark:text-gray-100 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pb-8 w-full overflow-x-clip">
            {/* Skip Link per tastiera e screen reader */}
            <a
                href="#main-content"
                className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[120] focus:px-4 focus:py-2.5 focus:rounded-xl focus:bg-scout-green focus:text-white focus:font-bold focus:text-sm focus:shadow-lg"
            >
                Vai al contenuto principale
            </a>

            <PWAInstallPrompt />

            {/* Smartwatch Quick Bar */}
            {isSmartwatch && (
                <div className="bg-black text-white px-3 py-1.5 flex items-center justify-between text-xs sticky top-0 z-[60] border-b border-emerald-500/30">
                    <span className="text-[10px] font-bold text-emerald-400">⌚ Vista Smartwatch Ottimizzata</span>
                    <Link to="/watch" className="bg-emerald-700 hover:bg-emerald-600 text-white px-2.5 py-1 rounded text-[11px] font-bold">
                        Apri
                    </Link>
                </div>
            )}

            {/* Header Principale */}
            <header className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 py-2.5 sm:py-3 shadow-xs sticky top-0 z-50">
                <div className="max-w-7xl 2xl:max-w-[1600px] mx-auto px-3 sm:px-4 lg:px-8 flex justify-between items-center gap-1.5 lg:gap-2 min-w-0">
                    <Link
                        to="/"
                        className="flex items-center space-x-1.5 shrink-0 min-h-[44px] rounded-xl"
                        aria-label="Orme — Trova un luogo"
                    >
                        <Logo className="h-7 sm:h-7 lg:h-12 w-auto transition-all" />
                    </Link>

                    {/* Navigazione Desktop 3D Tattile */}
                    <nav className="hidden md:flex items-center gap-1.5 lg:gap-2.5 shrink-0" aria-label="Navigazione principale">
                        <Scout3DChoiceButton
                            to="/"
                            active={isCatalogActive}
                            color="emerald"
                            drape="contours"
                            size="sm"
                            icon={<Search size={16} className="shrink-0" aria-hidden="true" />}
                            title="Trova un luogo"
                            ariaCurrent={isCatalogActive ? 'page' : undefined}
                        />

                        <Scout3DChoiceButton
                            to="/guide"
                            active={isGuideActive}
                            color="amber"
                            drape="stars"
                            size="sm"
                            icon={<HelpCircle size={16} className="shrink-0" aria-hidden="true" />}
                            title="Come funziona"
                            ariaCurrent={isGuideActive ? 'page' : undefined}
                        />

                        {/* Separazione visiva per "Il mio gruppo" (SOLO utenti autenticati; MAI esposto come moduli ospite) */}
                        {currentUser && !isActiveMember && (
                            <Scout3DChoiceButton
                                to="/verbali"
                                active={isGroupRouteActive}
                                color="sky"
                                drape="rope"
                                size="sm"
                                icon={<Users size={16} className="shrink-0" aria-hidden="true" />}
                                title="Il mio gruppo"
                            />
                        )}

                        {currentUser && isActiveMember && (
                            <div className="relative pl-1.5 lg:pl-2.5 border-l border-gray-200 dark:border-gray-700 shrink-0">
                                <button
                                    ref={groupMenuTriggerDesktopRef}
                                    type="button"
                                    onClick={() => setShowGroupMenu((prev) => !prev)}
                                    aria-expanded={showGroupMenu}
                                    aria-haspopup="menu"
                                    style={isGroupRouteActive || showGroupMenu ? SCOUT_PALETTES.emerald.activeBodyStyle : undefined}
                                    className={cn(
                                        'orme-3d-btn relative overflow-visible min-h-[44px] px-2.5 lg:px-3.5 py-1.5 rounded-xl border-2 text-xs lg:text-sm font-black flex items-center gap-1.5 lg:gap-2 cursor-pointer whitespace-nowrap',
                                        isGroupRouteActive || showGroupMenu
                                            ? 'text-white'
                                            : SCOUT_PALETTES.emerald.idleFrameCls
                                    )}
                                >
                                    {(isGroupRouteActive || showGroupMenu) && (
                                        <span
                                            aria-hidden="true"
                                            className="pointer-events-none absolute inset-x-0 top-0 h-[48%] rounded-t-[10px]"
                                            style={{
                                                background: 'linear-gradient(180deg, rgba(255,255,255,0.28) 0%, rgba(255,255,255,0.06) 100%)',
                                            }}
                                        />
                                    )}
                                    <Users
                                        size={16}
                                        className={cn(
                                            'relative z-10 shrink-0',
                                            isGroupRouteActive || showGroupMenu
                                                ? 'text-white'
                                                : 'text-scout-green dark:text-emerald-400'
                                        )}
                                        aria-hidden="true"
                                    />
                                    <span className="relative z-10 flex flex-col items-start leading-tight text-left">
                                        <span
                                            className={cn(
                                                isGroupRouteActive || showGroupMenu
                                                    ? 'text-white'
                                                    : 'text-emerald-950 dark:text-emerald-100'
                                            )}
                                        >
                                            Il mio gruppo
                                        </span>
                                        {currentUser.groupName && (
                                            <span
                                                className={cn(
                                                    'hidden lg:inline text-[10px] font-bold max-w-[140px] truncate',
                                                    isGroupRouteActive || showGroupMenu
                                                        ? 'text-white/90'
                                                        : 'text-emerald-800/80 dark:text-emerald-300/80'
                                                )}
                                            >
                                                {currentUser.groupName}
                                            </span>
                                        )}
                                    </span>
                                    {pendingRequestsCount > 0 && (
                                        <span className="relative z-10 w-5 h-5 bg-amber-400 text-gray-950 border border-white rounded-full text-[11px] font-black flex items-center justify-center">
                                            {pendingRequestsCount}
                                        </span>
                                    )}
                                    <ChevronDown
                                        size={15}
                                        className={cn(
                                            'relative z-10 transition-transform',
                                            showGroupMenu && 'rotate-180',
                                            isGroupRouteActive || showGroupMenu ? 'text-white' : 'text-emerald-900 dark:text-emerald-200'
                                        )}
                                        aria-hidden="true"
                                    />
                                </button>

                                {showGroupMenu && (
                                    <>
                                        <div className="fixed inset-0 z-40" onClick={() => closeGroupMenu(false)} />
                                        <div
                                            role="menu"
                                            aria-label={`Strumenti gruppo ${currentUser.groupName || ''}`}
                                            className="orme-3d-panel absolute right-0 mt-2.5 w-[22rem] sm:w-[27rem] bg-[#FAF8F4] dark:bg-gray-850 border-2 border-emerald-300 dark:border-emerald-800 rounded-3xl shadow-2xl z-50 p-3.5 space-y-3 max-h-[82vh] overflow-y-auto"
                                        >
                                            <div className="px-2 pb-2.5 border-b border-emerald-200/80 dark:border-gray-700 flex items-center justify-between gap-2">
                                                <div className="min-w-0">
                                                    <p className="text-[10px] font-black uppercase tracking-wider text-scout-green-dark dark:text-emerald-300">
                                                        Bacheca Strumenti Co.Ca.
                                                    </p>
                                                    <p className="text-sm font-black text-gray-900 dark:text-white truncate">
                                                        {currentUser.groupName || 'Gruppo attivo'}
                                                    </p>
                                                </div>
                                                <ScoutCrestSvg type="campfire" active={true} className="w-9 h-5.5 shrink-0" />
                                            </div>
                                            <div className="grid grid-cols-2 gap-x-2.5 gap-y-4 pt-2">
                                                {activeGroupItems.map((item) => {
                                                    const isItemActive =
                                                        !item.action &&
                                                        (location.pathname === item.path ||
                                                            (item.path !== '/' &&
                                                                !item.path.startsWith('#') &&
                                                                location.pathname.startsWith(`${item.path}/`)));
                                                    return (
                                                        <Scout3DChoiceButton
                                                            key={item.label}
                                                            role="menuitem"
                                                            active={isItemActive}
                                                            color={item.color}
                                                            crest={item.crest}
                                                            drape={item.drape}
                                                            size="lg"
                                                            badgeCount={item.badgeCount}
                                                            to={item.action ? undefined : item.path}
                                                            title={item.label}
                                                            subtitle={item.description}
                                                            onClick={() => {
                                                                closeGroupMenu(false);
                                                                item.action?.();
                                                            }}
                                                        />
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    </>
                                )}
                            </div>
                        )}
                    </nav>

                    {/* Azioni Utility Desktop + Mobile Top Right */}
                    <div className="flex items-center gap-0.5 lg:gap-2 shrink-0">
                        {/* Stato Offline / Sync */}
                        {!online ? (
                            <div
                                className="flex items-center gap-1.5 px-2.5 py-1.5 bg-amber-100 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 rounded-full border border-amber-300 dark:border-amber-700 text-xs font-bold"
                                role="status"
                                title="Modalità Offline - Consulta la proiezione pubblica salvata sul dispositivo"
                            >
                                <WifiOff size={15} className="shrink-0" aria-hidden="true" />
                                <span className="hidden sm:inline">Offline</span>
                                {queueLength > 0 && (
                                    <span className="ml-0.5 bg-amber-700 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                                        {queueLength}
                                    </span>
                                )}
                            </div>
                        ) : queueLength > 0 || syncStatus === 'syncing' ? (
                            <button
                                type="button"
                                onClick={() => syncOfflineQueue()}
                                className="flex items-center gap-1.5 px-2.5 py-1.5 bg-scout-green/10 text-scout-green-dark dark:text-emerald-300 rounded-full border border-scout-green/30 text-xs font-bold cursor-pointer min-h-[36px]"
                                title="Sincronizzazione modifiche in corso"
                            >
                                <RefreshCw size={15} className="animate-spin shrink-0" aria-hidden="true" />
                                <span className="hidden sm:inline">Sincronizzo ({queueLength})</span>
                            </button>
                        ) : null}

                        {/* Selettore Tema Chiaro / Scuro accessibile a tutti (inclusi ospiti) */}
                        <button
                            type="button"
                            onClick={toggleTheme}
                            className="min-w-[44px] min-h-[44px] p-2.5 text-gray-700 dark:text-gray-200 hover:text-scout-green-dark dark:hover:text-emerald-300 hover:bg-gray-100 dark:hover:bg-gray-700/60 rounded-xl transition-colors flex items-center justify-center cursor-pointer"
                            aria-label={theme === 'dark' ? 'Passa al tema chiaro' : 'Passa al tema scuro'}
                            title={theme === 'dark' ? 'Passa al tema chiaro' : 'Passa al tema scuro'}
                        >
                            {theme === 'dark' ? <Sun size={19} aria-hidden="true" /> : <Moon size={19} aria-hidden="true" />}
                        </button>

                        {currentUser && (
                            <>
                                <Link
                                    to="/settings"
                                    className={cn(
                                        'min-w-[44px] min-h-[44px] p-2.5 text-gray-700 dark:text-gray-200 hover:text-scout-green-dark dark:hover:text-emerald-300 hover:bg-gray-100 dark:hover:bg-gray-700/60 rounded-xl transition-colors flex items-center justify-center',
                                        location.pathname === '/settings' && 'text-scout-green-dark dark:text-emerald-300 bg-scout-green/10'
                                    )}
                                    aria-label="Impostazioni"
                                    title="Impostazioni"
                                >
                                    <Settings size={19} aria-hidden="true" />
                                </Link>
                                <NotificationBell />
                                <button
                                    type="button"
                                    onClick={() => setShowShareModal(true)}
                                    className="hidden sm:flex min-w-[44px] min-h-[44px] items-center justify-center p-2.5 text-gray-700 dark:text-gray-200 hover:text-scout-green-dark hover:bg-gray-100 dark:hover:bg-gray-700/60 rounded-xl transition-colors cursor-pointer"
                                    aria-label="Invita un Capo Scout su Orme"
                                    title="Invita un Capo Scout su Orme"
                                >
                                    <Share2 size={19} aria-hidden="true" />
                                </button>
                                <Link
                                    to="/profile"
                                    className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full ring-2 ring-transparent hover:ring-scout-green transition-all"
                                    aria-label={`Profilo di ${currentUser.firstName}`}
                                    title="Il tuo profilo"
                                >
                                    <UserAvatar user={currentUser} size="sm" disablePreview={true} />
                                </Link>
                            </>
                        )}

                        {/* Bottone ACCEDI 3D scritto chiaramente per l'ospite */}
                        {!currentUser && (
                            <Scout3DCtaButton
                                to="/login"
                                color="emerald"
                                size="sm"
                                drape="pine"
                                icon={<LogIn size={16} aria-hidden="true" />}
                                className="whitespace-nowrap"
                            >
                                Accedi
                            </Scout3DCtaButton>
                        )}
                    </div>
                </div>
            </header>

            {/* Contenuto Principale */}
            <main
                id="main-content"
                tabIndex={-1}
                className="max-w-7xl 2xl:max-w-[1600px] mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 md:py-8 w-full min-w-0 focus:outline-none"
            >
                {children}
            </main>

            {/* Navigazione Mobile Inferiore 3D Tattile */}
            <nav
                className="md:hidden fixed bottom-0 left-0 right-0 bg-[#FAF8F4]/96 dark:bg-gray-850/96 backdrop-blur-md border-t-2 border-emerald-200/90 dark:border-gray-700 z-[50] pb-safe shadow-[0_-4px_12px_rgba(0,0,0,0.08)]"
                aria-label="Navigazione mobile"
            >
                {!currentUser ? (
                    <div className="flex justify-around items-center h-16 px-1.5 gap-1">
                        <Link
                            to="/"
                            className={cn(
                                'flex flex-col items-center justify-center flex-1 min-h-[48px] rounded-xl py-1 text-[11px] font-black transition-all',
                                isCatalogActive
                                    ? 'bg-gradient-to-b from-emerald-500 to-emerald-700 text-white shadow-[0_3px_0_#0D4222] border border-emerald-900'
                                    : 'text-gray-700 dark:text-gray-300'
                            )}
                            aria-current={isCatalogActive ? 'page' : undefined}
                        >
                            <Search size={19} aria-hidden="true" />
                            <span className="mt-0.5 leading-none">Trova luogo</span>
                        </Link>
                        <Link
                            to="/guide"
                            className={cn(
                                'flex flex-col items-center justify-center flex-1 min-h-[48px] rounded-xl py-1 text-[11px] font-black transition-all',
                                isGuideActive
                                    ? 'bg-gradient-to-b from-amber-500 to-amber-600 text-white shadow-[0_3px_0_#692D0C] border border-amber-900'
                                    : 'text-gray-700 dark:text-gray-300'
                            )}
                            aria-current={isGuideActive ? 'page' : undefined}
                        >
                            <HelpCircle size={19} aria-hidden="true" />
                            <span className="mt-0.5 leading-none">Come funziona</span>
                        </Link>
                        <Link
                            to="/login"
                            className={cn(
                                'flex flex-col items-center justify-center flex-1 min-h-[48px] rounded-xl py-1 text-[11px] font-black transition-all',
                                location.pathname === '/login'
                                    ? 'bg-gradient-to-b from-emerald-500 to-emerald-700 text-white shadow-[0_3px_0_#0D4222] border border-emerald-900'
                                    : 'text-scout-green-dark dark:text-emerald-300'
                            )}
                        >
                            <LogIn size={19} aria-hidden="true" />
                            <span className="mt-0.5 leading-none">Accedi</span>
                        </Link>
                    </div>
                ) : !isActiveMember ? (
                    <div className="flex justify-around items-center h-16 px-1.5 gap-1">
                        <Link
                            to="/"
                            className={cn(
                                'flex flex-col items-center justify-center flex-1 min-h-[48px] rounded-xl py-1 text-[11px] font-black transition-all',
                                isCatalogActive
                                    ? 'bg-gradient-to-b from-emerald-500 to-emerald-700 text-white shadow-[0_3px_0_#0D4222] border border-emerald-900'
                                    : 'text-gray-700 dark:text-gray-300'
                            )}
                        >
                            <Search size={19} aria-hidden="true" />
                            <span className="mt-0.5 leading-none">Trova luogo</span>
                        </Link>
                        <Link
                            to="/verbali"
                            className={cn(
                                'flex flex-col items-center justify-center flex-1 min-h-[48px] rounded-xl py-1 text-[11px] font-black transition-all',
                                isGroupRouteActive
                                    ? 'bg-gradient-to-b from-sky-500 to-sky-700 text-white shadow-[0_3px_0_#063E61] border border-sky-950'
                                    : 'text-gray-700 dark:text-gray-300'
                            )}
                        >
                            <Users size={19} aria-hidden="true" />
                            <span className="mt-0.5 leading-none">Il mio gruppo</span>
                        </Link>
                        <Link
                            to="/guide"
                            className={cn(
                                'flex flex-col items-center justify-center flex-1 min-h-[48px] rounded-xl py-1 text-[11px] font-black transition-all',
                                isGuideActive
                                    ? 'bg-gradient-to-b from-amber-500 to-amber-600 text-white shadow-[0_3px_0_#692D0C] border border-amber-900'
                                    : 'text-gray-700 dark:text-gray-300'
                            )}
                        >
                            <HelpCircle size={19} aria-hidden="true" />
                            <span className="mt-0.5 leading-none">Aiuto</span>
                        </Link>
                        <Link
                            to="/profile"
                            className={cn(
                                'flex flex-col items-center justify-center flex-1 min-h-[48px] rounded-xl py-1 text-[11px] font-black transition-all',
                                location.pathname === '/profile'
                                    ? 'bg-gradient-to-b from-purple-500 to-purple-700 text-white shadow-[0_3px_0_#3E167A] border border-purple-950'
                                    : 'text-gray-700 dark:text-gray-300'
                            )}
                        >
                            <UserIcon size={19} aria-hidden="true" />
                            <span className="mt-0.5 leading-none">Profilo</span>
                        </Link>
                    </div>
                ) : (
                    <div className="flex justify-around items-center h-16 px-1.5 gap-1">
                        <Link
                            to="/"
                            className={cn(
                                'flex flex-col items-center justify-center flex-1 min-h-[48px] rounded-xl py-1 text-[11px] font-black transition-all',
                                isCatalogActive
                                    ? 'bg-gradient-to-b from-emerald-500 to-emerald-700 text-white shadow-[0_3px_0_#0D4222] border border-emerald-900'
                                    : 'text-gray-700 dark:text-gray-300'
                            )}
                        >
                            <Search size={19} aria-hidden="true" />
                            <span className="mt-0.5 leading-none">Trova luogo</span>
                        </Link>
                        <button
                            ref={groupMenuTriggerMobileRef}
                            type="button"
                            onClick={() => setShowGroupMenu(true)}
                            aria-expanded={showGroupMenu}
                            className={cn(
                                'flex flex-col items-center justify-center flex-1 min-h-[48px] rounded-xl py-1 text-[11px] font-black cursor-pointer relative transition-all',
                                isGroupRouteActive || showGroupMenu
                                    ? 'bg-gradient-to-b from-emerald-500 to-emerald-700 text-white shadow-[0_3px_0_#0D4222] border border-emerald-900'
                                    : 'text-gray-700 dark:text-gray-300'
                            )}
                        >
                            <div className="relative">
                                <Users size={19} aria-hidden="true" />
                                {pendingRequestsCount > 0 && (
                                    <span className="absolute -top-1.5 -right-2.5 w-4 h-4 bg-amber-400 text-gray-950 border border-white rounded-full text-[9px] font-black flex items-center justify-center">
                                        {pendingRequestsCount}
                                    </span>
                                )}
                            </div>
                            <span className="mt-0.5 leading-none">Il mio gruppo</span>
                        </button>
                        <Link
                            to="/guide"
                            className={cn(
                                'flex flex-col items-center justify-center flex-1 min-h-[48px] rounded-xl py-1 text-[11px] font-black transition-all',
                                isGuideActive
                                    ? 'bg-gradient-to-b from-amber-500 to-amber-600 text-white shadow-[0_3px_0_#692D0C] border border-amber-900'
                                    : 'text-gray-700 dark:text-gray-300'
                            )}
                        >
                            <HelpCircle size={19} aria-hidden="true" />
                            <span className="mt-0.5 leading-none">Aiuto</span>
                        </Link>
                        <Link
                            to="/profile"
                            className={cn(
                                'flex flex-col items-center justify-center flex-1 min-h-[48px] rounded-xl py-1 text-[11px] font-black transition-all',
                                location.pathname === '/profile'
                                    ? 'bg-gradient-to-b from-purple-500 to-purple-700 text-white shadow-[0_3px_0_#3E167A] border border-purple-950'
                                    : 'text-gray-700 dark:text-gray-300'
                            )}
                        >
                            <UserIcon size={19} aria-hidden="true" />
                            <span className="mt-0.5 leading-none">Profilo</span>
                        </Link>
                    </div>
                )}
            </nav>

            {/* Foglio Mobile 3D Illustrato "Il mio gruppo" (SOLO per membri attivi) */}
            {showGroupMenu && isActiveMember && (
                <div
                    className="md:hidden fixed inset-0 z-[60] flex items-end justify-center"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="mobile-group-sheet-title"
                >
                    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs" onClick={() => closeGroupMenu(true)} />
                    <div className="bg-[#FAF8F4] dark:bg-gray-850 w-full max-h-[86vh] overflow-y-auto rounded-t-[2rem] border-t-2 border-emerald-300 dark:border-emerald-800 p-5 pb-[calc(2.5rem+env(safe-area-inset-bottom,0px))] z-[70] shadow-2xl space-y-4">
                        <div className="w-12 h-1.5 bg-emerald-300 dark:bg-gray-600 rounded-full mx-auto mb-1 shrink-0" />

                        <div className="flex justify-between items-center pb-2.5 border-b border-emerald-200/80 dark:border-gray-700">
                            <div className="flex items-center gap-2.5">
                                <ScoutCrestSvg type="campfire" active={true} className="w-10 h-6" />
                                <div>
                                    <h3 id="mobile-group-sheet-title" className="font-black text-gray-900 dark:text-white text-base leading-tight">
                                        Il mio gruppo
                                    </h3>
                                    {currentUser?.groupName && (
                                        <p className="text-xs font-extrabold text-scout-green-dark dark:text-emerald-300">
                                            {currentUser.groupName}
                                        </p>
                                    )}
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => closeGroupMenu(true)}
                                className="min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-gray-200/70 dark:hover:bg-gray-700 rounded-full text-gray-700 dark:text-gray-300 cursor-pointer"
                                aria-label="Chiudi menu Il mio gruppo"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <div className="grid grid-cols-2 gap-x-2.5 gap-y-4 pt-2">
                            {activeGroupItems.map((item) => {
                                const isActive =
                                    !item.action &&
                                    (location.pathname === item.path ||
                                        (item.path !== '/' && !item.path.startsWith('#') && location.pathname.startsWith(`${item.path}/`)));
                                return (
                                    <Scout3DChoiceButton
                                        key={item.label}
                                        active={isActive}
                                        color={item.color}
                                        crest={item.crest}
                                        drape={item.drape}
                                        size="lg"
                                        badgeCount={item.badgeCount}
                                        to={item.action ? undefined : item.path}
                                        title={item.label}
                                        subtitle={item.description}
                                        onClick={() => {
                                            closeGroupMenu(false);
                                            item.action?.();
                                        }}
                                    />
                                );
                            })}
                        </div>

                        <div className="pt-1">
                            <Scout3DCtaButton
                                color="emerald"
                                variant="surface"
                                size="md"
                                drape="pine"
                                icon={<Share2 size={17} aria-hidden="true" />}
                                trailingIcon={<ChevronRight size={15} aria-hidden="true" />}
                                onClick={() => {
                                    closeGroupMenu(false);
                                    setShowShareModal(true);
                                }}
                                className="w-full"
                            >
                                Invita un Capo Scout su Orme
                            </Scout3DCtaButton>
                        </div>
                    </div>
                </div>
            )}

            {/* Share App Modal */}
            <ShareAppModal
                isOpen={showShareModal}
                onClose={() => setShowShareModal(false)}
                inviterName={currentUser ? `${currentUser.firstName} ${currentUser.lastName}` : undefined}
                inviterGroup={currentUser?.groupName}
            />

            {/* Transport Directory Modal — solo membri gruppo attivo */}
            {showTransportModal && isActiveMember && (
                <TransportModal onClose={() => setShowTransportModal(false)} />
            )}

            {/* Akela AI — solo su richiesta da menu gruppo per membri attivi */}
            {isActiveMember && <AkelaAssistant />}
        </div>
    );
}
