const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface CivilDateParts {
    year: number;
    month: number; // 1..12
    day: number;   // 1..31
}

/**
 * Analizza una data civile locale YYYY-MM-DD senza conversioni UTC soggette a fuso o ora legale.
 */
export function parseLocalDate(ymd: string): CivilDateParts {
    const m = YMD_RE.exec(String(ymd || '').trim());
    if (!m) {
        throw new Error(`Data civile non valida: ${ymd}`);
    }
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const probe = new Date(Date.UTC(year, month - 1, day));
    if (
        probe.getUTCFullYear() !== year ||
        probe.getUTCMonth() + 1 !== month ||
        probe.getUTCDate() !== day
    ) {
        throw new Error(`Data di calendario inesistente: ${ymd}`);
    }
    return { year, month, day };
}

export function formatLocalDate(parts: CivilDateParts): string {
    return `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

export function addDaysLocal(ymd: string, deltaDays: number): string {
    const { year, month, day } = parseLocalDate(ymd);
    const utcMs = Date.UTC(year, month - 1, day + deltaDays);
    const d = new Date(utcMs);
    return formatLocalDate({
        year: d.getUTCFullYear(),
        month: d.getUTCMonth() + 1,
        day: d.getUTCDate(),
    });
}

export function daysBetweenLocal(startYmd: string, endYmd: string): number {
    const s = parseLocalDate(startYmd);
    const e = parseLocalDate(endYmd);
    const msS = Date.UTC(s.year, s.month - 1, s.day);
    const msE = Date.UTC(e.year, e.month - 1, e.day);
    return Math.round((msE - msS) / 86_400_000);
}

/**
 * Enumera tutte le date civili inclusive tra startYmd e endYmd (massimo 60 giorni per sicurezza).
 */
export function enumerateLocalDatesInclusive(startYmd: string, endYmd: string): string[] {
    const diff = daysBetweenLocal(startYmd, endYmd);
    if (diff < 0) return [];
    const capped = Math.min(diff, 60);
    const dates: string[] = [];
    for (let i = 0; i <= capped; i++) {
        dates.push(addDaysLocal(startYmd, i));
    }
    return dates;
}

const MESI_BREVE = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const GIORNI_SETTIMANA = ['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'];

export function getWeekdayLabelIt(ymd: string): string {
    const { year, month, day } = parseLocalDate(ymd);
    const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    return GIORNI_SETTIMANA[dow] || '';
}

export function formatShortDateIt(ymd: string): string {
    const { year, month, day } = parseLocalDate(ymd);
    return `${day} ${MESI_BREVE[month - 1]} ${year}`;
}

export function formatCompactDateIt(ymd: string): string {
    const { month, day } = parseLocalDate(ymd);
    return `${day} ${MESI_BREVE[month - 1]}`;
}

export function formatDateRangeIt(startYmd: string, endYmd: string): string {
    const s = parseLocalDate(startYmd);
    const e = parseLocalDate(endYmd);
    if (startYmd === endYmd) {
        return `${s.day} ${MESI_BREVE[s.month - 1]} ${s.year}`;
    }
    if (s.year === e.year && s.month === e.month) {
        return `${s.day}–${e.day} ${MESI_BREVE[s.month - 1]} ${s.year}`;
    }
    if (s.year === e.year) {
        return `${s.day} ${MESI_BREVE[s.month - 1]} – ${e.day} ${MESI_BREVE[e.month - 1]} ${s.year}`;
    }
    return `${s.day} ${MESI_BREVE[s.month - 1]} ${s.year} – ${e.day} ${MESI_BREVE[e.month - 1]} ${e.year}`;
}

export function todayLocalYmd(now: Date = new Date()): string {
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
