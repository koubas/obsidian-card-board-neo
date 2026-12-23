import type { DateRange, GlobalSettings } from './settings';

// Date-only values stay in ISO form. Use UTC for arithmetic on calendar days so
// the distance between two local dates is independent of daylight-saving time.
export function isDate(value: string): boolean {
    if (!/^\d{4}-\d\d-\d\d$/.test(value)) return false;
    const date = new Date(value);
    return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
}

export function localDay(now: Date): string {
    return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

export function addDays(day: string, offset: number): string {
    const date = new Date(day);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
}

export function inRange(due: string, today: string, range: DateRange): boolean {
    const days = (Date.parse(due) - Date.parse(today)) / 86_400_000;
    if (range.tag === 'between') {
        const { from, to } = range.data;
        return days >= Math.min(from, to) && days <= Math.max(from, to);
    }
    return range.tag === 'before' ? days < range.data : days > range.data;
}

export function completionTime(value: string): number | null {
    if (!isDate(value.slice(0, 10))) return null;
    if (
        !/^\d{4}-\d\d-\d\d(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?)?$/.test(
            value,
        )
    )
        return null;
    const time = Date.parse(value);
    return Number.isFinite(time) ? time : null;
}

function pad(value: number): string {
    return String(value).padStart(2, '0');
}

export function timestamp(now: Date, settings: GlobalSettings): string {
    const local = settings.taskCompletionInLocalTime;
    const offset = local ? -now.getTimezoneOffset() : 0;
    const date = new Date(now.getTime() + offset * 60_000).toISOString().slice(0, 19);
    if (!settings.taskCompletionShowUtcOffset) return date;
    if (!local) return `${date}Z`;
    const minutes = Math.abs(offset);
    return `${date}${offset < 0 ? '-' : '+'}${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

export function monthGrid(month: string, firstWeekday: number): string[] {
    const start = `${month.slice(0, 7)}-01`;
    const lead = (new Date(start).getUTCDay() - firstWeekday + 7) % 7;
    const dates: string[] = [];
    for (let i = -lead; i <= 30; i++) {
        const day = addDays(start, i);
        if (i > 27 && day.slice(0, 7) !== start.slice(0, 7)) break;
        dates.push(day);
    }
    while (dates.length % 7) dates.push(addDays(start, dates.length - lead));
    return dates;
}
