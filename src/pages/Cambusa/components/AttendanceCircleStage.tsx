import { BrancaType } from '@/types';
import { BRANCA_COLORS } from '@/lib/constants';
import { cn } from '@/lib/utils';

interface TokenGroup {
    key: string;
    label: string;
    short: string;
    count: number;
    bg: string;
    fg: string;
}

interface AttendanceCircleStageProps {
    branca: BrancaType;
    totalPeople: number;
    portionsEstimate: number;
    groups: TokenGroup[];
}

/**
 * Palco animato "Chi c'è in cerchio / a tavola?" (ispirato allo step presenze del video):
 * ogni persona aggiunta compare istantaneamente come pedina colorata intorno alla gavetta Orme.
 */
export function AttendanceCircleStage({
    branca,
    totalPeople,
    portionsEstimate,
    groups,
}: AttendanceCircleStageProps) {
    const branchBg = BRANCA_COLORS[branca] || BRANCA_COLORS.Gruppo;
    const branchFg = branca === 'L/C' ? '#1F2937' : '#FFFFFF';

    // Mostra fino a 28 pedine animate visibili per mantenere ordine su mobile; oltre mostra "+N"
    const expandedTokens: Array<{ id: string; short: string; bg: string; fg: string }> = [];
    for (const grp of groups) {
        for (let i = 0; i < grp.count; i++) {
            expandedTokens.push({
                id: `${grp.key}_${i}`,
                short: grp.short,
                bg: grp.bg,
                fg: grp.fg,
            });
        }
    }
    const maxVisible = 28;
    const visibleTokens = expandedTokens.slice(0, maxVisible);
    const overflowCount = Math.max(0, expandedTokens.length - maxVisible);

    return (
        <div className="rounded-3xl bg-[#FAF8F4] dark:bg-gray-900/60 border border-amber-200/80 dark:border-gray-700 p-4 sm:p-5 space-y-3 text-center">
            <div className="flex flex-wrap items-baseline justify-center gap-x-3 gap-y-1">
                <span className="text-4xl sm:text-5xl font-black text-scout-green-dark dark:text-emerald-300 tabular-nums leading-none">
                    {totalPeople}
                </span>
                <span className="text-sm font-extrabold text-gray-700 dark:text-gray-200">
                    {totalPeople === 1 ? 'persona a tavola' : 'persone a tavola'} · {portionsEstimate} porz. stimate
                </span>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 min-h-[68px] px-2 py-2">
                {/* Mascot centrale */}
                <div
                    className="w-12 h-12 rounded-2xl overflow-hidden bg-white border-2 shadow-xs shrink-0"
                    style={{ borderColor: branchBg }}
                    title={`Branca ${branca}`}
                >
                    <img
                        src="/images/cambusa/mascot-sacca.jpg"
                        alt=""
                        className="w-full h-full object-cover scale-110"
                    />
                </div>

                {visibleTokens.length === 0 ? (
                    <span className="text-xs font-bold text-gray-500 px-3">
                        Usa i pulsanti + qui sotto per aggiungere chi partecipa
                    </span>
                ) : (
                    visibleTokens.map((tok) => (
                        <span
                            key={tok.id}
                            className="w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-black shadow-xs border-2 border-white dark:border-gray-800 cambusa-pop-in select-none"
                            style={{ backgroundColor: tok.bg, color: tok.fg }}
                            aria-hidden="true"
                        >
                            {tok.short}
                        </span>
                    ))
                )}

                {overflowCount > 0 && (
                    <span
                        className="h-8 px-2.5 rounded-full flex items-center justify-center text-xs font-black border-2 border-white dark:border-gray-800 shadow-xs"
                        style={{ backgroundColor: branchBg, color: branchFg }}
                    >
                        +{overflowCount}
                    </span>
                )}
            </div>

            {/* Legenda compatta dei colori attivi */}
            <div className="flex flex-wrap justify-center gap-2 pt-1">
                {groups
                    .filter((g) => g.count > 0)
                    .map((g) => (
                        <span
                            key={g.key}
                            className={cn(
                                'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-200'
                            )}
                        >
                            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: g.bg }} />
                            {g.label}: {g.count}
                        </span>
                    ))}
            </div>
        </div>
    );
}
