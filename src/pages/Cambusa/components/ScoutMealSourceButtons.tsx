import { Check } from 'lucide-react';
import { MealSource } from '@/lib/cambusa/types';
import { cn } from '@/lib/utils';

interface ScoutMealSourceButtonsProps {
    activeSource: MealSource;
    mealLabel: string;
    onSelect: (source: MealSource) => void;
}

interface SourceVisualTheme {
    id: MealSource;
    title: string;
    subtitle: string;
    group: 'spesa' | 'zero_spesa';
    /** Stili inline 3D per corpo attivo (glossy + bordo + lip 3D inferiore) */
    activeBodyStyle: React.CSSProperties;
    /** Stili inline 3D per stato inattivo (incavo scavato ma con cornice tematica ben riconoscibile!) */
    idleFrameCls: string;
    idleTitleCls: string;
    idleSubCls: string;
    activeAccentBadgeCls: string;
}

const THEMES: SourceVisualTheme[] = [
    {
        id: 'cucina_noi',
        title: 'Cuciniamo noi',
        subtitle: 'Pentola & spesa nostra',
        group: 'spesa',
        activeBodyStyle: {
            background: 'linear-gradient(180deg, #34B368 0%, #1F8A4C 52%, #166A39 100%)',
            borderColor: '#0F4D28',
            boxShadow: '0 4px 0 #0D4222, 0 8px 16px rgba(22, 106, 57, 0.34), inset 0 2px 0 rgba(255,255,255,0.35)',
        },
        idleFrameCls:
            'border-emerald-500/80 dark:border-emerald-600/80 bg-emerald-50/55 dark:bg-emerald-950/35 shadow-[0_3px_0_rgba(16,185,129,0.32)]',
        idleTitleCls: 'text-emerald-950 dark:text-emerald-100',
        idleSubCls: 'text-emerald-800/80 dark:text-emerald-300/80',
        activeAccentBadgeCls: 'bg-amber-300 text-emerald-950',
    },
    {
        id: 'sacco_nostro',
        title: 'Sacco Cambusa',
        subtitle: 'Panini comprati da noi',
        group: 'spesa',
        activeBodyStyle: {
            background: 'linear-gradient(180deg, #22A8F2 0%, #0284C7 52%, #0369A1 100%)',
            borderColor: '#074A73',
            boxShadow: '0 4px 0 #063E61, 0 8px 16px rgba(2, 132, 199, 0.36), inset 0 2px 0 rgba(255,255,255,0.38)',
        },
        idleFrameCls:
            'border-sky-500/85 dark:border-sky-500/80 bg-sky-50/65 dark:bg-sky-950/40 shadow-[0_3px_0_rgba(14,165,233,0.35)]',
        idleTitleCls: 'text-sky-950 dark:text-sky-100',
        idleSubCls: 'text-sky-800/85 dark:text-sky-300/85',
        activeAccentBadgeCls: 'bg-cyan-200 text-sky-950',
    },
    {
        id: 'portato_casa',
        title: 'Portato da Casa',
        subtitle: 'Già nello zainetto · 0\u00A0€',
        group: 'zero_spesa',
        activeBodyStyle: {
            background: 'linear-gradient(180deg, #F59E0B 0%, #D97706 52%, #B45309 100%)',
            borderColor: '#78350F',
            boxShadow: '0 4px 0 #692D0C, 0 8px 16px rgba(217, 119, 6, 0.36), inset 0 2px 0 rgba(255,255,255,0.38)',
        },
        idleFrameCls:
            'border-amber-500/85 dark:border-amber-500/80 bg-amber-50/70 dark:bg-amber-950/40 shadow-[0_3px_0_rgba(245,158,11,0.35)]',
        idleTitleCls: 'text-amber-950 dark:text-amber-100',
        idleSubCls: 'text-amber-800/85 dark:text-amber-300/85',
        activeAccentBadgeCls: 'bg-amber-100 text-amber-950',
    },
    {
        id: 'struttura',
        title: 'Offerto / Posto',
        subtitle: 'Sponsor, dono o mensa · 0\u00A0€',
        group: 'zero_spesa',
        activeBodyStyle: {
            background: 'linear-gradient(180deg, #9F5AFD 0%, #7C3AED 52%, #6D28D9 100%)',
            borderColor: '#4C1D95',
            boxShadow: '0 4px 0 #3E167A, 0 8px 16px rgba(124, 58, 237, 0.35), inset 0 2px 0 rgba(255,255,255,0.35)',
        },
        idleFrameCls:
            'border-purple-500/80 dark:border-purple-500/75 bg-purple-50/60 dark:bg-purple-950/35 shadow-[0_3px_0_rgba(147,51,234,0.30)]',
        idleTitleCls: 'text-purple-950 dark:text-purple-100',
        idleSubCls: 'text-purple-800/80 dark:text-purple-300/80',
        activeAccentBadgeCls: 'bg-amber-300 text-purple-950',
    },
    {
        id: 'nessun_pasto',
        title: 'Fuori Orario',
        subtitle: 'Nessun pasto previsto',
        group: 'zero_spesa',
        activeBodyStyle: {
            background: 'linear-gradient(180deg, #52637A 0%, #334155 54%, #1E293B 100%)',
            borderColor: '#0F172A',
            boxShadow: '0 4px 0 #0F172A, 0 7px 14px rgba(15, 23, 42, 0.34), inset 0 2px 0 rgba(255,255,255,0.22)',
        },
        idleFrameCls:
            'border-slate-300 dark:border-slate-600 bg-slate-100/75 dark:bg-slate-900/65 shadow-[0_3px_0_rgba(100,116,139,0.25)]',
        idleTitleCls: 'text-slate-800 dark:text-slate-200',
        idleSubCls: 'text-slate-500 dark:text-slate-400',
        activeAccentBadgeCls: 'bg-slate-200 text-slate-900',
    },
];

/**
 * Decorazioni SVG sporgenti sul bordo superiore sinistro e nell'angolo destro
 * in puro stile Orme / Scout / Lupetti / Campo (ispirate a bottoni tattili illustrati).
 */
function TopLeftScoutCrest({ id, active }: { id: MealSource; active: boolean }) {
    if (id === 'cucina_noi') {
        // Falò bivacco scout con ceppi incrociati, fiamma viva e vapore gavetta
        return (
            <svg
                viewBox="0 0 44 26"
                className="w-10 h-6 overflow-visible drop-shadow-xs"
                aria-hidden="true"
            >
                {/* Ceppi legna */}
                <rect x="6" y="18" width="22" height="4.5" rx="2" transform="rotate(-11 17 20)" fill="#78350F" stroke="#451A03" strokeWidth="1" />
                <rect x="6" y="18" width="22" height="4.5" rx="2" transform="rotate(11 17 20)" fill="#92400E" stroke="#451A03" strokeWidth="1" />
                {/* Fiamma esterna ed interna */}
                <g className={active ? 'cambusa-flame-live' : ''}>
                    <path
                        d="M17 2 C22 7 24 12 22 17 C20 20 14 20 12 17 C10 12 12 7 17 2 Z"
                        fill="#F97316"
                        stroke="#7C2D12"
                        strokeWidth="1"
                    />
                    <path
                        d="M17 7 C19.8 10 20.5 13.5 19.2 16.5 C18 18.2 16 18.2 14.8 16.5 C13.5 13.5 14.2 10 17 7 Z"
                        fill="#FDE047"
                    />
                </g>
                {/* Sbuffi di vapore */}
                {active && (
                    <>
                        <path d="M30 15 Q32 10 29 6" stroke="#FEF08A" strokeWidth="1.8" strokeLinecap="round" fill="none" className="cambusa-steam-1" />
                        <path d="M35 16 Q37 11 34 7" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" fill="none" className="cambusa-steam-2" />
                    </>
                )}
            </svg>
        );
    }

    if (id === 'sacco_nostro') {
        // Bussola d'orientamento scout + bandierina di pista per uscita/hike (spesa nostra!)
        return (
            <svg
                viewBox="0 0 46 26"
                className="w-11 h-6 overflow-visible drop-shadow-xs"
                aria-hidden="true"
            >
                {/* Bandierina segnavia scout */}
                <line x1="31" y1="4" x2="31" y2="22" stroke="#78350F" strokeWidth="2.2" strokeLinecap="round" />
                <path d="M32 5 L44 9.5 L32 14 Z" fill="#FACC15" stroke="#854D0E" strokeWidth="1" />
                {/* Corpo bussola */}
                <circle cx="18" cy="15" r="9.5" fill="#F0F9FF" stroke="#0C4A6E" strokeWidth="2" />
                <circle cx="18" cy="15" r="7" fill="#E0F2FE" stroke="#0284C7" strokeWidth="1" />
                {/* Ago magnetico animato */}
                <g className={active ? 'cambusa-compass-needle' : ''}>
                    <polygon points="18,8 20.4,15 18,14 15.6,15" fill="#EF4444" />
                    <polygon points="18,22 20.4,15 18,16 15.6,15" fill="#0369A1" />
                </g>
                <circle cx="18" cy="15" r="1.5" fill="#0F172A" />
            </svg>
        );
    }

    if (id === 'portato_casa') {
        // Tetto caldo di casa con comignolo + sagoma orecchie da Lupetto (Tana / Famiglia -> 0 €!)
        return (
            <svg
                viewBox="0 0 48 26"
                className="w-11 h-6 overflow-visible drop-shadow-xs"
                aria-hidden="true"
            >
                {/* Sbuffi comignolo casa */}
                {active && (
                    <>
                        <circle cx="25" cy="5" r="2.2" fill="#FEF3C7" className="cambusa-chimney-puff-1" />
                        <circle cx="29" cy="3" r="1.7" fill="#FFFBEB" className="cambusa-chimney-puff-2" />
                    </>
                )}
                {/* Comignolo */}
                <rect x="22" y="7" width="4.5" height="8" rx="1" fill="#9A3412" stroke="#431407" strokeWidth="1" />
                {/* Casetta famiglia */}
                <path d="M5 17 L17 7 L29 17 Z" fill="#EA580C" stroke="#431407" strokeWidth="1.4" strokeLinejoin="round" />
                <rect x="9" y="16.5" width="16" height="7.5" rx="1.5" fill="#FEF3C7" stroke="#78350F" strokeWidth="1.2" />
                <rect x="15" y="19" width="4" height="5" rx="1" fill="#B45309" />
                {/* Sagoma orecchie Lupetto amichevole */}
                <path
                    d="M33 23 L34.5 12 L38.5 17 L42.5 12 L44 23 Z"
                    fill="#78350F"
                    stroke="#FEF3C7"
                    strokeWidth="1.1"
                    strokeLinejoin="round"
                />
            </svg>
        );
    }

    if (id === 'struttura') {
        // Spiga di grano dorata + tarallo artigianale / pane offerto dallo sponsor o struttura (0 €!)
        return (
            <svg
                viewBox="0 0 48 26"
                className="w-11 h-6 overflow-visible drop-shadow-xs"
                aria-hidden="true"
            >
                {/* Spiga di grano dorata */}
                <path d="M8 22 Q12 13 18 5" stroke="#B45309" strokeWidth="1.8" fill="none" strokeLinecap="round" />
                <ellipse cx="12" cy="15" rx="3" ry="1.7" transform="rotate(-35 12 15)" fill="#FACC15" stroke="#92400E" strokeWidth="0.9" />
                <ellipse cx="15" cy="11" rx="3" ry="1.7" transform="rotate(-35 15 11)" fill="#FDE047" stroke="#92400E" strokeWidth="0.9" />
                <ellipse cx="18" cy="7" rx="2.8" ry="1.6" transform="rotate(-25 18 7)" fill="#FEF08A" stroke="#92400E" strokeWidth="0.9" />
                {/* Tarallo dorato intrecciato (omaggio agli sponsor/forni locali!) */}
                <circle cx="29" cy="15.5" r="6.8" fill="none" stroke="#92400E" strokeWidth="5.2" />
                <circle cx="29" cy="15.5" r="6.8" fill="none" stroke="#F59E0B" strokeWidth="3.6" />
                <circle cx="29" cy="15.5" r="6.8" fill="none" stroke="#FDE68A" strokeWidth="1.3" strokeDasharray="3 2.5" />
                {/* Stellina dono */}
                <path
                    d="M41 5 L42.2 8 L45.2 9.2 L42.2 10.4 L41 13.4 L39.8 10.4 L36.8 9.2 L39.8 8 Z"
                    fill="#FDE047"
                    className={active ? 'cambusa-star-live-1' : ''}
                />
            </svg>
        );
    }

    // nessun_pasto: Tendina canadese scout di notte + falce di luna
    return (
        <svg
            viewBox="0 0 46 26"
            className="w-11 h-6 overflow-visible drop-shadow-xs"
            aria-hidden="true"
        >
            {/* Tendina canadese */}
            <path d="M5 23 L16 8 L27 23 Z" fill="#475569" stroke="#0F172A" strokeWidth="1.4" strokeLinejoin="round" />
            <path d="M16 8 L16 23 L21 23 Z" fill="#1E293B" />
            {/* Falce di luna */}
            <path
                d="M36 6 A6.5 6.5 0 1 0 42 15.5 A5.2 5.2 0 1 1 36 6 Z"
                fill="#FDE047"
                stroke="#CA8A04"
                strokeWidth="0.8"
            />
        </svg>
    );
}

/**
 * Decorazione d'angolo in alto a destra (cordino scout, fronde bosco, tovaglietta casa, giglio, stelle)
 * drappeggiata sull'angolo del pulsante come nelle immagini di riferimento.
 */
function TopRightCornerDrape({ id, active }: { id: MealSource; active: boolean }) {
    if (id === 'cucina_noi') {
        // Fronde di pino del campo + piccola impronta Orme
        return (
            <svg viewBox="0 0 54 34" className="w-12 h-8" aria-hidden="true">
                <path
                    d="M16 0 C26 1 38 4 54 15 L54 0 Z"
                    fill={active ? 'rgba(253, 224, 71, 0.24)' : 'rgba(16, 185, 129, 0.16)'}
                />
                <path
                    d="M26 2 Q38 6 51 18 M34 2 Q42 8 46 16 M41 2 Q47 6 51 11"
                    stroke={active ? '#BBF7D0' : '#059669'}
                    strokeWidth="2"
                    strokeLinecap="round"
                    fill="none"
                    opacity={active ? 0.85 : 0.45}
                />
            </svg>
        );
    }

    if (id === 'sacco_nostro') {
        // Cordino scout con nodo piano drappeggiato sull'angolo destro
        return (
            <svg viewBox="0 0 54 34" className="w-12 h-8" aria-hidden="true">
                <path
                    d="M18 0 Q36 14 54 22"
                    stroke={active ? '#FDE68A' : '#0284C7'}
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeDasharray="4 2"
                    fill="none"
                    opacity={active ? 0.9 : 0.45}
                />
                <circle
                    cx="39"
                    cy="12"
                    r="4"
                    fill="none"
                    stroke={active ? '#FEF08A' : '#0369A1'}
                    strokeWidth="2.2"
                    opacity={active ? 0.95 : 0.5}
                />
            </svg>
        );
    }

    if (id === 'portato_casa') {
        // Angolo tovaglietta da picnic di famiglia a quadretti caldi
        return (
            <svg viewBox="0 0 54 34" className="w-12 h-8" aria-hidden="true">
                <path
                    d="M20 0 L54 0 L54 26 Q38 18 20 0 Z"
                    fill={active ? 'rgba(254, 243, 199, 0.32)' : 'rgba(245, 158, 11, 0.18)'}
                />
                <path
                    d="M32 0 L54 18 M42 0 L54 10 M28 6 L48 0"
                    stroke={active ? '#FFFBEB' : '#D97706'}
                    strokeWidth="1.6"
                    opacity={active ? 0.75 : 0.4}
                />
            </svg>
        );
    }

    if (id === 'struttura') {
        // Stelline brillanti e petali giglio nell'angolo destro
        return (
            <svg viewBox="0 0 54 34" className="w-12 h-8" aria-hidden="true">
                <path
                    d="M42 5 L43.2 8.2 L46.4 9.4 L43.2 10.6 L42 13.8 L40.8 10.6 L37.6 9.4 L40.8 8.2 Z"
                    fill={active ? '#FDE047' : '#9333EA'}
                    opacity={active ? 0.95 : 0.45}
                    className={active ? 'cambusa-star-live-2' : ''}
                />
                <circle
                    cx="32"
                    cy="7"
                    r="1.8"
                    fill={active ? '#FEF08A' : '#A855F7'}
                    opacity={active ? 0.85 : 0.4}
                />
            </svg>
        );
    }

    // nessun_pasto: Costellazione notturna nell'angolo
    return (
        <svg viewBox="0 0 54 34" className="w-12 h-8" aria-hidden="true">
            <circle
                cx="43"
                cy="9"
                r="1.8"
                fill={active ? '#FDE047' : '#64748B'}
                className={active ? 'cambusa-star-live-1' : ''}
            />
            <circle
                cx="33"
                cy="6"
                r="1.3"
                fill={active ? '#E2E8F0' : '#94A3B8'}
                className={active ? 'cambusa-star-live-2' : ''}
            />
            <circle cx="47" cy="17" r="1.2" fill={active ? '#BAE6FD' : '#64748B'} />
        </svg>
    );
}

export function ScoutMealSourceButtons({
    activeSource,
    mealLabel,
    onSelect,
}: ScoutMealSourceButtonsProps) {
    return (
        <div
            role="group"
            aria-label={`Chi pensa a ${mealLabel}?`}
            className="grid grid-cols-2 lg:grid-cols-5 gap-x-2.5 gap-y-3.5 pt-2.5"
        >
            {THEMES.map((theme) => {
                const isSelected = activeSource === theme.id;
                const isLastOddMobile = theme.id === 'nessun_pasto';

                return (
                    <button
                        key={theme.id}
                        type="button"
                        onClick={() => onSelect(theme.id)}
                        aria-pressed={isSelected}
                        style={isSelected ? theme.activeBodyStyle : undefined}
                        className={cn(
                            'cambusa-scout-btn relative overflow-visible rounded-2xl border-2 px-3 pt-3 pb-2.5 text-left cursor-pointer select-none min-h-[58px] flex flex-col justify-center',
                            isLastOddMobile ? 'col-span-2 lg:col-span-1' : '',
                            isSelected
                                ? 'cambusa-scout-btn-active text-white'
                                : cn('hover:scale-[1.01]', theme.idleFrameCls)
                        )}
                    >
                        {/* Strato interno ritagliato: riflesso glossy curvo + chevron di sentiero animati */}
                        <span
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 overflow-hidden rounded-[14px]"
                        >
                            {/* Arco lucido superiore (stile bottoni illustrati di riferimento) */}
                            {isSelected && (
                                <span
                                    className="absolute inset-x-0 top-0 h-[48%]"
                                    style={{
                                        background:
                                            'linear-gradient(180deg, rgba(255,255,255,0.28) 0%, rgba(255,255,255,0.07) 100%)',
                                        borderBottomLeftRadius: '60% 28%',
                                        borderBottomRightRadius: '60% 28%',
                                    }}
                                />
                            )}

                            {/* Chevron di pista in movimento per "Sacco Cambusa" (ispirato all'immagine 2!) */}
                            {theme.id === 'sacco_nostro' && (
                                <svg
                                    viewBox="0 0 220 64"
                                    preserveAspectRatio="none"
                                    className={cn(
                                        'absolute inset-0 w-[calc(100%+32px)] h-full',
                                        isSelected ? 'opacity-22 cambusa-chevron-flow' : 'opacity-10'
                                    )}
                                >
                                    {[-28, 0, 28, 56, 84, 112, 140, 168, 196].map((x) => (
                                        <polygon
                                            key={x}
                                            points={`${x},0 ${x + 14},0 ${x + 28},32 ${x + 14},64 ${x},64 ${x + 14},32`}
                                            fill={isSelected ? '#FFFFFF' : '#0284C7'}
                                        />
                                    ))}
                                </svg>
                            )}

                            {/* Tacche decorative stile legno/cornice scout lungo il bordo */}
                            <span
                                className={cn(
                                    'absolute bottom-1 left-4 w-1.5 h-1 rounded-full',
                                    isSelected ? 'bg-black/20' : 'bg-current opacity-15'
                                )}
                            />
                            <span
                                className={cn(
                                    'absolute top-1 left-1/2 w-2 h-0.5 rounded-full',
                                    isSelected ? 'bg-white/40' : 'bg-current opacity-15'
                                )}
                            />

                            {/* Decorazione drappeggiata sull'angolo destro */}
                            <span className="absolute top-0 right-0">
                                <TopRightCornerDrape id={theme.id} active={isSelected} />
                            </span>
                        </span>

                        {/* Stemma Scout / Lupetti sporgente sopra il bordo superiore sinistro */}
                        <span className="pointer-events-none absolute -top-3.5 left-2 z-10">
                            <TopLeftScoutCrest id={theme.id} active={isSelected} />
                        </span>

                        {/* Indicatore spunta attiva nell'angolo superiore destro */}
                        {isSelected && (
                            <span
                                className={cn(
                                    'pointer-events-none absolute -top-2 right-2 z-10 w-5 h-5 rounded-full flex items-center justify-center shadow-sm border border-white',
                                    theme.activeAccentBadgeCls
                                )}
                            >
                                <Check size={12} strokeWidth={3.2} aria-hidden="true" />
                            </span>
                        )}

                        {/* Testo ad altissima leggibilità */}
                        <div className="relative z-10 pl-0.5 pr-1">
                            <p
                                className={cn(
                                    'text-xs sm:text-[13px] font-black leading-tight tracking-tight',
                                    isSelected
                                        ? 'text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.35)]'
                                        : theme.idleTitleCls
                                )}
                            >
                                {theme.title}
                            </p>
                            <p
                                className={cn(
                                    'text-[10px] sm:text-[11px] font-bold leading-tight mt-0.5',
                                    isSelected ? 'text-white/90' : theme.idleSubCls
                                )}
                            >
                                {theme.subtitle}
                            </p>
                        </div>
                    </button>
                );
            })}
        </div>
    );
}
