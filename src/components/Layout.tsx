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

interface GroupMenuItem {
    icon: React.ElementType;
    label: string;
    path: string;
    description: string;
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
            description: 'Riunioni di staff/Co.Ca., verbali e approvazione membri',
            badgeCount: pendingRequestsCount,
        },
        {
            icon: CalendarDays,
            label: 'Calendario',
            path: '/calendario',
            description: 'Uscite di branca, campi ed eventi di gruppo',
        },
        {
            icon: Package,
            label: 'Inventario',
            path: '/inventario',
            description: 'Materiali, tende e attrezzature del gruppo',
        },
        {
            icon: Clock,
            label: "Lista d'Attesa",
            path: '/lista-attesa',
            description: 'Gestione iscrizioni e richieste delle famiglie',
        },
        {
            icon: CookingPot,
            label: 'Cambusa',
            path: '/cambusa',
            description: 'Menu e spesa per uscite, campi e route',
        },
        {
            icon: Archive,
            label: 'Storico',
            path: '/storico',
            description: 'Cronologia delle attività e uscite passate',
        },
        {
            icon: Bus,
            label: 'Pullman e Trasporti',
            path: '#trasporti',
            description: 'Rubrica ditte pullman e preventivi riservati',
            action: () => setShowTransportModal(true),
        },
        {
            icon: PlusCircle,
            label: 'Proponi un luogo',
            path: '/add',
            description: 'Segnala una nuova base scout o terreno al catalogo',
        },
        {
            icon: Trophy,
            label: 'Punti & Badge',
            path: '/leaderboard',
            description: 'Contributi e riconoscimenti del gruppo',
        },
        ...(isAkelaFeatureEnabled()
            ? [
                  {
                      icon: Sparkles,
                      label: 'Chiedi ad Akela (AI)',
                      path: '#akela',
                      description: 'Assistente testuale sul catalogo luoghi pubblici',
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

                    {/* Navigazione Desktop */}
                    <nav className="hidden md:flex items-center gap-0.5 lg:gap-3 shrink-0" aria-label="Navigazione principale">
                        <Link
                            to="/"
                            className={cn(
                                'min-h-[44px] px-1.5 lg:px-3 py-2 rounded-xl flex items-center gap-1 lg:gap-1.5 text-xs lg:text-sm font-bold transition-colors whitespace-nowrap shrink-0',
                                isCatalogActive
                                    ? 'bg-scout-green/10 text-scout-green-dark dark:bg-emerald-950/50 dark:text-emerald-300'
                                    : 'text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700/60'
                            )}
                            aria-current={isCatalogActive ? 'page' : undefined}
                        >
                            <Search size={17} className="shrink-0" aria-hidden="true" />
                            <span>Trova un luogo</span>
                        </Link>

                        <Link
                            to="/guide"
                            className={cn(
                                'min-h-[44px] px-1.5 lg:px-3 py-2 rounded-xl flex items-center gap-1 lg:gap-1.5 text-xs lg:text-sm font-bold transition-colors whitespace-nowrap shrink-0',
                                isGuideActive
                                    ? 'bg-scout-green/10 text-scout-green-dark dark:bg-emerald-950/50 dark:text-emerald-300'
                                    : 'text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700/60'
                            )}
                            aria-current={isGuideActive ? 'page' : undefined}
                        >
                            <HelpCircle size={17} className="shrink-0" aria-hidden="true" />
                            <span>Come funziona</span>
                        </Link>

                        {/* Separazione visiva per "Il mio gruppo" (SOLO utenti autenticati; MAI esposto come moduli ospite) */}
                        {currentUser && !isActiveMember && (
                            <Link
                                to="/verbali"
                                className={cn(
                                    'min-h-[44px] px-3 py-2 rounded-xl flex items-center gap-1.5 text-sm font-bold border border-gray-200 dark:border-gray-600 transition-colors',
                                    isGroupRouteActive
                                        ? 'bg-scout-green/10 border-scout-green text-scout-green-dark dark:text-emerald-300'
                                        : 'text-gray-700 dark:text-gray-200 hover:border-scout-green'
                                )}
                            >
                                <Users size={17} className="shrink-0" aria-hidden="true" />
                                <span>Il mio gruppo</span>
                            </Link>
                        )}

                        {currentUser && isActiveMember && (
                            <div className="relative pl-1.5 lg:pl-2 border-l border-gray-200 dark:border-gray-700 shrink-0">
                                <button
                                    ref={groupMenuTriggerDesktopRef}
                                    type="button"
                                    onClick={() => setShowGroupMenu((prev) => !prev)}
                                    aria-expanded={showGroupMenu}
                                    aria-haspopup="menu"
                                    className={cn(
                                        'min-h-[44px] px-2 lg:px-3.5 py-2 rounded-xl border text-xs lg:text-sm font-bold flex items-center gap-1 lg:gap-2 transition-colors cursor-pointer whitespace-nowrap',
                                        isGroupRouteActive || showGroupMenu
                                            ? 'bg-scout-green/10 border-scout-green text-scout-green-dark dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-500'
                                            : 'bg-gray-50 dark:bg-gray-750 border-gray-200 dark:border-gray-600 text-gray-800 dark:text-gray-100 hover:border-scout-green'
                                    )}
                                >
                                    <Users size={17} className="shrink-0 text-scout-green dark:text-emerald-400" aria-hidden="true" />
                                    <span className="flex flex-col items-start leading-tight text-left">
                                        <span>Il mio gruppo</span>
                                        {currentUser.groupName && (
                                            <span className="hidden lg:inline text-[10px] font-semibold text-gray-600 dark:text-gray-300 max-w-[140px] truncate">
                                                {currentUser.groupName}
                                            </span>
                                        )}
                                    </span>
                                    {pendingRequestsCount > 0 && (
                                        <span className="w-5 h-5 bg-amber-600 text-white rounded-full text-[11px] font-black flex items-center justify-center">
                                            {pendingRequestsCount}
                                        </span>
                                    )}
                                    <ChevronDown size={15} className={cn('transition-transform', showGroupMenu && 'rotate-180')} aria-hidden="true" />
                                </button>

                                {showGroupMenu && (
                                    <>
                                        <div className="fixed inset-0 z-40" onClick={() => closeGroupMenu(false)} />
                                        <div
                                            role="menu"
                                            aria-label={`Strumenti gruppo ${currentUser.groupName || ''}`}
                                            className="absolute right-0 mt-2 w-72 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl shadow-xl z-50 p-2 space-y-1 max-h-[80vh] overflow-y-auto"
                                        >
                                            <div className="px-3 py-2 border-b border-gray-100 dark:border-gray-700 mb-1">
                                                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600 dark:text-gray-400">
                                                    Area Riservata Gruppo
                                                </p>
                                                <p className="text-xs font-extrabold text-gray-900 dark:text-white truncate">
                                                    {currentUser.groupName || 'Gruppo attivo'}
                                                </p>
                                            </div>
                                            {activeGroupItems.map((item) =>
                                                item.action ? (
                                                    <button
                                                        key={item.label}
                                                        type="button"
                                                        role="menuitem"
                                                        onClick={() => {
                                                            closeGroupMenu(false);
                                                            item.action?.();
                                                        }}
                                                        className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors w-full text-gray-800 dark:text-gray-200 font-semibold cursor-pointer text-left min-h-[40px]"
                                                    >
                                                        <item.icon size={16} className="shrink-0 text-scout-green dark:text-emerald-400" aria-hidden="true" />
                                                        <span className="flex-1 min-w-0">
                                                            <span className="block">{item.label}</span>
                                                            {item.description && (
                                                                <span className="block text-[10px] font-normal text-gray-500 dark:text-gray-400 truncate">
                                                                    {item.description}
                                                                </span>
                                                            )}
                                                        </span>
                                                    </button>
                                                ) : (
                                                    <Link
                                                        key={item.path}
                                                        to={item.path}
                                                        role="menuitem"
                                                        onClick={() => closeGroupMenu(false)}
                                                        className={cn(
                                                            'flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors w-full min-h-[44px]',
                                                            location.pathname === item.path ||
                                                            (item.path !== '/' && !item.path.startsWith('#') && location.pathname.startsWith(`${item.path}/`))
                                                                ? 'text-scout-green-dark dark:text-emerald-300 font-bold bg-scout-green/10 dark:bg-emerald-950/30'
                                                                : 'text-gray-800 dark:text-gray-200 font-semibold'
                                                        )}
                                                    >
                                                        <item.icon size={16} className="shrink-0 text-scout-green dark:text-emerald-400" aria-hidden="true" />
                                                        <span className="flex-1 min-w-0">
                                                            <span className="block">{item.label}</span>
                                                            {item.description && (
                                                                <span className="block text-[10px] font-normal text-gray-500 dark:text-gray-400 truncate">
                                                                    {item.description}
                                                                </span>
                                                            )}
                                                        </span>
                                                        {item.badgeCount ? (
                                                            <span className="px-1.5 py-0.5 bg-amber-600 text-white rounded-full text-[10px] font-black">
                                                                {item.badgeCount}
                                                            </span>
                                                        ) : null}
                                                    </Link>
                                                )
                                            )}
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

                        {/* Bottone ACCEDI scritto chiaramente per l'ospite */}
                        {!currentUser && (
                            <Link
                                to="/login"
                                className="min-h-[44px] px-3.5 sm:px-4 py-2 bg-scout-green hover:bg-scout-green-dark text-white rounded-xl font-bold text-xs sm:text-sm inline-flex items-center gap-1.5 shadow-xs transition-colors whitespace-nowrap"
                            >
                                <LogIn size={17} aria-hidden="true" />
                                <span>Accedi</span>
                            </Link>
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

            {/* Navigazione Mobile Inferiore */}
            <nav
                className="md:hidden fixed bottom-0 left-0 right-0 bg-white/95 dark:bg-gray-800/95 backdrop-blur-md border-t border-gray-200 dark:border-gray-700 z-[50] pb-safe shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)]"
                aria-label="Navigazione mobile"
            >
                {!currentUser ? (
                    <div className="flex justify-around items-center h-16 px-1">
                        <Link
                            to="/"
                            className={cn(
                                'flex flex-col items-center justify-center flex-1 h-full min-h-[48px] text-[11px] font-bold',
                                isCatalogActive ? 'text-scout-green-dark dark:text-emerald-300' : 'text-gray-600 dark:text-gray-300'
                            )}
                            aria-current={isCatalogActive ? 'page' : undefined}
                        >
                            <Search size={20} aria-hidden="true" />
                            <span className="mt-0.5 leading-none">Trova un luogo</span>
                        </Link>
                        <Link
                            to="/guide"
                            className={cn(
                                'flex flex-col items-center justify-center flex-1 h-full min-h-[48px] text-[11px] font-bold',
                                isGuideActive ? 'text-scout-green-dark dark:text-emerald-300' : 'text-gray-600 dark:text-gray-300'
                            )}
                            aria-current={isGuideActive ? 'page' : undefined}
                        >
                            <HelpCircle size={20} aria-hidden="true" />
                            <span className="mt-0.5 leading-none">Come funziona</span>
                        </Link>
                        <Link
                            to="/login"
                            className={cn(
                                'flex flex-col items-center justify-center flex-1 h-full min-h-[48px] text-[11px] font-bold',
                                location.pathname === '/login' ? 'text-scout-green-dark dark:text-emerald-300' : 'text-scout-green-dark dark:text-emerald-400'
                            )}
                        >
                            <LogIn size={20} aria-hidden="true" />
                            <span className="mt-0.5 leading-none">Accedi</span>
                        </Link>
                    </div>
                ) : !isActiveMember ? (
                    <div className="flex justify-around items-center h-16 px-1">
                        <Link
                            to="/"
                            className={cn(
                                'flex flex-col items-center justify-center flex-1 h-full min-h-[48px] text-[11px] font-bold',
                                isCatalogActive ? 'text-scout-green-dark dark:text-emerald-300' : 'text-gray-600 dark:text-gray-300'
                            )}
                        >
                            <Search size={20} aria-hidden="true" />
                            <span className="mt-0.5 leading-none">Trova un luogo</span>
                        </Link>
                        <Link
                            to="/verbali"
                            className={cn(
                                'flex flex-col items-center justify-center flex-1 h-full min-h-[48px] text-[11px] font-bold',
                                isGroupRouteActive ? 'text-scout-green-dark dark:text-emerald-300' : 'text-gray-600 dark:text-gray-300'
                            )}
                        >
                            <Users size={20} aria-hidden="true" />
                            <span className="mt-0.5 leading-none">Il mio gruppo</span>
                        </Link>
                        <Link
                            to="/guide"
                            className={cn(
                                'flex flex-col items-center justify-center flex-1 h-full min-h-[48px] text-[11px] font-bold',
                                isGuideActive ? 'text-scout-green-dark dark:text-emerald-300' : 'text-gray-600 dark:text-gray-300'
                            )}
                        >
                            <HelpCircle size={20} aria-hidden="true" />
                            <span className="mt-0.5 leading-none">Come funziona</span>
                        </Link>
                        <Link
                            to="/profile"
                            className={cn(
                                'flex flex-col items-center justify-center flex-1 h-full min-h-[48px] text-[11px] font-bold',
                                location.pathname === '/profile' ? 'text-scout-green-dark dark:text-emerald-300' : 'text-gray-600 dark:text-gray-300'
                            )}
                        >
                            <UserIcon size={20} aria-hidden="true" />
                            <span className="mt-0.5 leading-none">Profilo</span>
                        </Link>
                    </div>
                ) : (
                    <div className="flex justify-around items-center h-16 px-1">
                        <Link
                            to="/"
                            className={cn(
                                'flex flex-col items-center justify-center flex-1 h-full min-h-[48px] text-[11px] font-bold',
                                isCatalogActive ? 'text-scout-green-dark dark:text-emerald-300' : 'text-gray-600 dark:text-gray-300'
                            )}
                        >
                            <Search size={20} aria-hidden="true" />
                            <span className="mt-0.5 leading-none">Trova luogo</span>
                        </Link>
                        <button
                            ref={groupMenuTriggerMobileRef}
                            type="button"
                            onClick={() => setShowGroupMenu(true)}
                            aria-expanded={showGroupMenu}
                            className={cn(
                                'flex flex-col items-center justify-center flex-1 h-full min-h-[48px] text-[11px] font-bold cursor-pointer relative',
                                isGroupRouteActive || showGroupMenu ? 'text-scout-green-dark dark:text-emerald-300' : 'text-gray-600 dark:text-gray-300'
                            )}
                        >
                            <div className="relative">
                                <Users size={20} aria-hidden="true" />
                                {pendingRequestsCount > 0 && (
                                    <span className="absolute -top-1.5 -right-2 w-4 h-4 bg-amber-600 text-white rounded-full text-[9px] font-black flex items-center justify-center">
                                        {pendingRequestsCount}
                                    </span>
                                )}
                            </div>
                            <span className="mt-0.5 leading-none">Il mio gruppo</span>
                        </button>
                        <Link
                            to="/guide"
                            className={cn(
                                'flex flex-col items-center justify-center flex-1 h-full min-h-[48px] text-[11px] font-bold',
                                isGuideActive ? 'text-scout-green-dark dark:text-emerald-300' : 'text-gray-600 dark:text-gray-300'
                            )}
                        >
                            <HelpCircle size={20} aria-hidden="true" />
                            <span className="mt-0.5 leading-none">Aiuto</span>
                        </Link>
                        <Link
                            to="/profile"
                            className={cn(
                                'flex flex-col items-center justify-center flex-1 h-full min-h-[48px] text-[11px] font-bold',
                                location.pathname === '/profile' ? 'text-scout-green-dark dark:text-emerald-300' : 'text-gray-600 dark:text-gray-300'
                            )}
                        >
                            <UserIcon size={20} aria-hidden="true" />
                            <span className="mt-0.5 leading-none">Profilo</span>
                        </Link>
                    </div>
                )}
            </nav>

            {/* Foglio Mobile "Il mio gruppo" (SOLO per membri attivi) */}
            {showGroupMenu && isActiveMember && (
                <div
                    className="md:hidden fixed inset-0 z-[60] flex items-end justify-center"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="mobile-group-sheet-title"
                >
                    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs" onClick={() => closeGroupMenu(true)} />
                    <div className="bg-white dark:bg-gray-800 w-full max-h-[85vh] overflow-y-auto rounded-t-[2rem] border-t border-gray-200 dark:border-gray-700 p-5 pb-[calc(2.5rem+env(safe-area-inset-bottom,0px))] z-[70] shadow-2xl space-y-4">
                        <div className="w-12 h-1 bg-gray-300 dark:bg-gray-600 rounded-full mx-auto mb-1 shrink-0" />

                        <div className="flex justify-between items-center pb-2 border-b border-gray-100 dark:border-gray-700">
                            <div>
                                <h3 id="mobile-group-sheet-title" className="font-extrabold text-gray-900 dark:text-white text-base">
                                    Il mio gruppo
                                </h3>
                                {currentUser?.groupName && (
                                    <p className="text-xs font-bold text-scout-green-dark dark:text-emerald-300">
                                        {currentUser.groupName}
                                    </p>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={() => closeGroupMenu(true)}
                                className="min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full text-gray-600 dark:text-gray-300 cursor-pointer"
                                aria-label="Chiudi menu Il mio gruppo"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <div className="space-y-2 py-1">
                            {activeGroupItems.map((item) => {
                                const isActive =
                                    location.pathname === item.path ||
                                    (item.path !== '/' && !item.path.startsWith('#') && location.pathname.startsWith(`${item.path}/`));
                                if (item.action) {
                                    return (
                                        <button
                                            key={item.label}
                                            type="button"
                                            onClick={() => {
                                                closeGroupMenu(false);
                                                item.action?.();
                                            }}
                                            className="w-full flex items-center justify-between p-3.5 rounded-2xl border bg-gray-50 dark:bg-gray-900/50 border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer text-left min-h-[56px]"
                                        >
                                            <div className="flex items-center gap-3.5">
                                                <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-gray-200/70 dark:bg-gray-700 text-gray-700 dark:text-gray-200">
                                                    <item.icon size={20} aria-hidden="true" />
                                                </div>
                                                <div className="flex flex-col text-left">
                                                    <span className="text-sm font-bold leading-none">{item.label}</span>
                                                    <span className="text-xs text-gray-600 dark:text-gray-300 mt-1 font-medium leading-tight">
                                                        {item.description}
                                                    </span>
                                                </div>
                                            </div>
                                            <ChevronRight size={16} className="text-gray-500 shrink-0" aria-hidden="true" />
                                        </button>
                                    );
                                }
                                return (
                                    <Link
                                        key={item.path}
                                        to={item.path}
                                        onClick={() => closeGroupMenu(false)}
                                        className={cn(
                                            'flex items-center justify-between p-3.5 rounded-2xl border min-h-[56px]',
                                            isActive
                                                ? 'bg-scout-green/10 dark:bg-emerald-950/30 border-scout-green text-scout-green-dark dark:text-emerald-300 font-extrabold'
                                                : 'bg-gray-50 dark:bg-gray-900/50 border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800'
                                        )}
                                    >
                                        <div className="flex items-center gap-3.5">
                                            <div
                                                className={cn(
                                                    'w-10 h-10 rounded-xl flex items-center justify-center shrink-0',
                                                    isActive ? 'bg-scout-green text-white' : 'bg-gray-200/70 dark:bg-gray-700 text-gray-700 dark:text-gray-200'
                                                )}
                                            >
                                                <item.icon size={20} aria-hidden="true" />
                                            </div>
                                            <div className="flex flex-col text-left">
                                                <span className="text-sm font-bold leading-none flex items-center gap-2">
                                                    {item.label}
                                                    {item.badgeCount ? (
                                                        <span className="px-1.5 py-0.5 bg-amber-600 text-white rounded-full text-[10px] font-black">
                                                            {item.badgeCount}
                                                        </span>
                                                    ) : null}
                                                </span>
                                                <span className="text-xs text-gray-600 dark:text-gray-300 mt-1 font-medium leading-tight">
                                                    {item.description}
                                                </span>
                                            </div>
                                        </div>
                                        <ChevronRight size={16} className={cn('shrink-0', isActive ? 'text-scout-green' : 'text-gray-500')} aria-hidden="true" />
                                    </Link>
                                );
                            })}

                            <button
                                type="button"
                                onClick={() => {
                                    closeGroupMenu(false);
                                    setShowShareModal(true);
                                }}
                                className="w-full flex items-center justify-between p-3.5 rounded-2xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/50 text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer text-left min-h-[56px]"
                            >
                                <div className="flex items-center gap-3.5">
                                    <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950/40 text-scout-green-dark dark:text-emerald-300 flex items-center justify-center shrink-0">
                                        <Share2 size={20} aria-hidden="true" />
                                    </div>
                                    <div className="flex flex-col text-left">
                                        <span className="text-sm font-bold leading-none">Invita un Capo Scout</span>
                                        <span className="text-xs text-gray-600 dark:text-gray-300 mt-1 font-medium leading-tight">
                                            Condividi Orme con capi di qualsiasi associazione
                                        </span>
                                    </div>
                                </div>
                                <ChevronRight size={16} className="text-gray-500 shrink-0" aria-hidden="true" />
                            </button>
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
