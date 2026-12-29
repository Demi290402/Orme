import React from 'react';

export type ScoutThemeColor =
    | 'emerald'
    | 'sky'
    | 'amber'
    | 'crimson'
    | 'purple'
    | 'wood'
    | 'slate';

export type ScoutCrestType =
    | 'campfire'
    | 'compass'
    | 'wolf_ears'
    | 'tent'
    | 'rover_fork'
    | 'notebook_lily'
    | 'calendar_pennant'
    | 'backpack_rope'
    | 'trophy_flame'
    | 'lantern'
    | 'footprints'
    | 'home_hearth'
    | 'wheat_gift'
    | 'bus_trail';

export type ScoutDrapeType =
    | 'pine'
    | 'rope'
    | 'footprints'
    | 'contours'
    | 'stars'
    | 'checkered';

export interface ThemePalette {
    activeBodyStyle: React.CSSProperties;
    idleFrameCls: string;
    idleTitleCls: string;
    idleSubCls: string;
    activeBadgeCls: string;
    heroFrameCls: string;
    heroEmblemBgCls: string;
    heroBadgeCls: string;
    drapeActiveStroke: string;
    drapeIdleStroke: string;
    drapeActiveFill: string;
    drapeIdleFill: string;
}

export const SCOUT_PALETTES: Record<ScoutThemeColor, ThemePalette> = {
    emerald: {
        activeBodyStyle: {
            background: 'linear-gradient(180deg, #34B368 0%, #1F8A4C 52%, #166A39 100%)',
            borderColor: '#0F4D28',
            boxShadow: '0 4px 0 #0D4222, 0 8px 16px rgba(22, 106, 57, 0.32), inset 0 2px 0 rgba(255,255,255,0.34)',
        },
        idleFrameCls:
            'border-emerald-500/80 dark:border-emerald-600/80 bg-emerald-50/60 dark:bg-emerald-950/35 shadow-[0_3px_0_rgba(16,185,129,0.30)]',
        idleTitleCls: 'text-emerald-950 dark:text-emerald-100',
        idleSubCls: 'text-emerald-800/85 dark:text-emerald-300/85',
        activeBadgeCls: 'bg-amber-300 text-emerald-950',
        heroFrameCls:
            'border-emerald-300/90 dark:border-emerald-800/80 bg-gradient-to-br from-[#F4FBF6] via-[#FAF8F4] to-white dark:from-emerald-950/45 dark:via-gray-850 dark:to-gray-800',
        heroEmblemBgCls:
            'bg-gradient-to-b from-emerald-500 to-emerald-700 border-emerald-900 shadow-[0_4px_0_#0D4222]',
        heroBadgeCls:
            'bg-emerald-100/90 text-emerald-950 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-200 dark:border-emerald-700',
        drapeActiveStroke: '#BBF7D0',
        drapeIdleStroke: '#059669',
        drapeActiveFill: 'rgba(253, 224, 71, 0.22)',
        drapeIdleFill: 'rgba(16, 185, 129, 0.14)',
    },
    sky: {
        activeBodyStyle: {
            background: 'linear-gradient(180deg, #22A8F2 0%, #0284C7 52%, #0369A1 100%)',
            borderColor: '#074A73',
            boxShadow: '0 4px 0 #063E61, 0 8px 16px rgba(2, 132, 199, 0.34), inset 0 2px 0 rgba(255,255,255,0.36)',
        },
        idleFrameCls:
            'border-sky-500/80 dark:border-sky-500/75 bg-sky-50/65 dark:bg-sky-950/40 shadow-[0_3px_0_rgba(14,165,233,0.32)]',
        idleTitleCls: 'text-sky-950 dark:text-sky-100',
        idleSubCls: 'text-sky-800/85 dark:text-sky-300/85',
        activeBadgeCls: 'bg-cyan-200 text-sky-950',
        heroFrameCls:
            'border-sky-300/90 dark:border-sky-800/80 bg-gradient-to-br from-sky-50/90 via-[#FAF8F4] to-white dark:from-sky-950/45 dark:via-gray-850 dark:to-gray-800',
        heroEmblemBgCls:
            'bg-gradient-to-b from-sky-500 to-sky-700 border-sky-950 shadow-[0_4px_0_#063E61]',
        heroBadgeCls:
            'bg-sky-100/90 text-sky-950 border-sky-300 dark:bg-sky-950/70 dark:text-sky-200 dark:border-sky-700',
        drapeActiveStroke: '#FDE68A',
        drapeIdleStroke: '#0284C7',
        drapeActiveFill: 'rgba(186, 230, 253, 0.25)',
        drapeIdleFill: 'rgba(14, 165, 233, 0.14)',
    },
    amber: {
        activeBodyStyle: {
            background: 'linear-gradient(180deg, #F59E0B 0%, #D97706 52%, #B45309 100%)',
            borderColor: '#78350F',
            boxShadow: '0 4px 0 #692D0C, 0 8px 16px rgba(217, 119, 6, 0.34), inset 0 2px 0 rgba(255,255,255,0.38)',
        },
        idleFrameCls:
            'border-amber-500/85 dark:border-amber-500/75 bg-amber-50/70 dark:bg-amber-950/40 shadow-[0_3px_0_rgba(245,158,11,0.32)]',
        idleTitleCls: 'text-amber-950 dark:text-amber-100',
        idleSubCls: 'text-amber-800/85 dark:text-amber-300/85',
        activeBadgeCls: 'bg-amber-100 text-amber-950',
        heroFrameCls:
            'border-amber-300/90 dark:border-amber-800/80 bg-gradient-to-br from-amber-50/90 via-[#FAF8F4] to-white dark:from-amber-950/45 dark:via-gray-850 dark:to-gray-800',
        heroEmblemBgCls:
            'bg-gradient-to-b from-amber-400 to-amber-600 border-amber-900 shadow-[0_4px_0_#692D0C]',
        heroBadgeCls:
            'bg-amber-100/90 text-amber-950 border-amber-300 dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-700',
        drapeActiveStroke: '#FFFBEB',
        drapeIdleStroke: '#D97706',
        drapeActiveFill: 'rgba(254, 243, 199, 0.30)',
        drapeIdleFill: 'rgba(245, 158, 11, 0.16)',
    },
    crimson: {
        activeBodyStyle: {
            background: 'linear-gradient(180deg, #EF4444 0%, #DC2626 52%, #B91C1C 100%)',
            borderColor: '#7F1D1D',
            boxShadow: '0 4px 0 #691515, 0 8px 16px rgba(220, 38, 38, 0.34), inset 0 2px 0 rgba(255,255,255,0.34)',
        },
        idleFrameCls:
            'border-red-500/80 dark:border-red-500/75 bg-red-50/65 dark:bg-red-950/35 shadow-[0_3px_0_rgba(239,68,68,0.28)]',
        idleTitleCls: 'text-red-950 dark:text-red-100',
        idleSubCls: 'text-red-800/80 dark:text-red-300/85',
        activeBadgeCls: 'bg-amber-200 text-red-950',
        heroFrameCls:
            'border-red-300/90 dark:border-red-900/80 bg-gradient-to-br from-red-50/80 via-[#FAF8F4] to-white dark:from-red-950/40 dark:via-gray-850 dark:to-gray-800',
        heroEmblemBgCls:
            'bg-gradient-to-b from-red-500 to-red-700 border-red-950 shadow-[0_4px_0_#691515]',
        heroBadgeCls:
            'bg-red-100/90 text-red-950 border-red-300 dark:bg-red-950/70 dark:text-red-200 dark:border-red-800',
        drapeActiveStroke: '#FECACA',
        drapeIdleStroke: '#DC2626',
        drapeActiveFill: 'rgba(254, 202, 202, 0.25)',
        drapeIdleFill: 'rgba(239, 68, 68, 0.14)',
    },
    purple: {
        activeBodyStyle: {
            background: 'linear-gradient(180deg, #9F5AFD 0%, #7C3AED 52%, #6D28D9 100%)',
            borderColor: '#4C1D95',
            boxShadow: '0 4px 0 #3E167A, 0 8px 16px rgba(124, 58, 237, 0.34), inset 0 2px 0 rgba(255,255,255,0.35)',
        },
        idleFrameCls:
            'border-purple-500/80 dark:border-purple-500/75 bg-purple-50/60 dark:bg-purple-950/35 shadow-[0_3px_0_rgba(147,51,234,0.28)]',
        idleTitleCls: 'text-purple-950 dark:text-purple-100',
        idleSubCls: 'text-purple-800/80 dark:text-purple-300/85',
        activeBadgeCls: 'bg-amber-300 text-purple-950',
        heroFrameCls:
            'border-purple-300/90 dark:border-purple-800/80 bg-gradient-to-br from-purple-50/85 via-[#FAF8F4] to-white dark:from-purple-950/40 dark:via-gray-850 dark:to-gray-800',
        heroEmblemBgCls:
            'bg-gradient-to-b from-purple-500 to-purple-700 border-purple-950 shadow-[0_4px_0_#3E167A]',
        heroBadgeCls:
            'bg-purple-100/90 text-purple-950 border-purple-300 dark:bg-purple-950/70 dark:text-purple-200 dark:border-purple-800',
        drapeActiveStroke: '#FDE047',
        drapeIdleStroke: '#9333EA',
        drapeActiveFill: 'rgba(233, 213, 255, 0.25)',
        drapeIdleFill: 'rgba(168, 85, 247, 0.14)',
    },
    wood: {
        activeBodyStyle: {
            background: 'linear-gradient(180deg, #B4691E 0%, #8B4513 54%, #6D340C 100%)',
            borderColor: '#451A03',
            boxShadow: '0 4px 0 #3B1602, 0 8px 16px rgba(120, 53, 15, 0.34), inset 0 2px 0 rgba(255,255,255,0.30)',
        },
        idleFrameCls:
            'border-amber-700/70 dark:border-amber-700/75 bg-[#FAF4EB] dark:bg-amber-950/35 shadow-[0_3px_0_rgba(139,69,19,0.28)]',
        idleTitleCls: 'text-amber-950 dark:text-amber-100',
        idleSubCls: 'text-amber-900/75 dark:text-amber-300/80',
        activeBadgeCls: 'bg-amber-300 text-amber-950',
        heroFrameCls:
            'border-amber-400/80 dark:border-amber-800/80 bg-gradient-to-br from-[#FBF5EC] via-[#FAF8F4] to-white dark:from-amber-950/50 dark:via-gray-850 dark:to-gray-800',
        heroEmblemBgCls:
            'bg-gradient-to-b from-[#A65E1B] to-[#6D340C] border-[#3B1602] shadow-[0_4px_0_#3B1602]',
        heroBadgeCls:
            'bg-amber-100 text-amber-950 border-amber-300 dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-700',
        drapeActiveStroke: '#FDE68A',
        drapeIdleStroke: '#92400E',
        drapeActiveFill: 'rgba(254, 243, 199, 0.24)',
        drapeIdleFill: 'rgba(180, 83, 9, 0.14)',
    },
    slate: {
        activeBodyStyle: {
            background: 'linear-gradient(180deg, #52637A 0%, #334155 54%, #1E293B 100%)',
            borderColor: '#0F172A',
            boxShadow: '0 4px 0 #0F172A, 0 7px 14px rgba(15, 23, 42, 0.30), inset 0 2px 0 rgba(255,255,255,0.22)',
        },
        idleFrameCls:
            'border-slate-300 dark:border-slate-600 bg-white dark:bg-gray-800 shadow-[0_3px_0_rgba(100,116,139,0.24)]',
        idleTitleCls: 'text-slate-800 dark:text-slate-100',
        idleSubCls: 'text-slate-500 dark:text-slate-400',
        activeBadgeCls: 'bg-slate-200 text-slate-900',
        heroFrameCls:
            'border-slate-300 dark:border-slate-700 bg-gradient-to-br from-slate-50 via-[#FAF8F4] to-white dark:from-gray-850 dark:via-gray-800 dark:to-gray-800',
        heroEmblemBgCls:
            'bg-gradient-to-b from-slate-600 to-slate-800 border-slate-950 shadow-[0_4px_0_#0F172A]',
        heroBadgeCls:
            'bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600',
        drapeActiveStroke: '#E2E8F0',
        drapeIdleStroke: '#64748B',
        drapeActiveFill: 'rgba(226, 232, 240, 0.20)',
        drapeIdleFill: 'rgba(100, 116, 139, 0.12)',
    },
};

export function getBrancaScoutTheme(branca?: string): {
    color: ScoutThemeColor;
    crest: ScoutCrestType;
    drape: ScoutDrapeType;
} {
    const norm = (branca || '').toUpperCase();
    if (norm.includes('L/C') || norm === 'LC') {
        return { color: 'amber', crest: 'wolf_ears', drape: 'footprints' };
    }
    if (norm.includes('E/G') || norm === 'EG') {
        return { color: 'emerald', crest: 'tent', drape: 'pine' };
    }
    if (norm.includes('R/S') || norm === 'RS') {
        return { color: 'crimson', crest: 'rover_fork', drape: 'contours' };
    }
    if (norm.includes('COCA') || norm.includes('CO.CA')) {
        return { color: 'purple', crest: 'notebook_lily', drape: 'stars' };
    }
    return { color: 'sky', crest: 'campfire', drape: 'rope' };
}
