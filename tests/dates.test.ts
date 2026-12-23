import { describe, expect, test } from 'vitest';
import { addDays, completionTime, inRange, isDate, localDay, monthGrid, timestamp } from '../src/dates';
import { defaultSettings } from '../src/settings';

describe('calendar dates', () => {
    test('rejects impossible dates and malformed timestamps', () => {
        expect(isDate('2024-02-29')).toBe(true);
        for (const day of ['2025-02-29', '2024-04-31', '2024-3-1', 'invalid', '2026-03-01T10:00']) {
            expect(isDate(day)).toBe(false);
        }
        expect(completionTime('2025-02-29T12:15:00Z')).toBeNull();
        expect(completionTime('2025-01-01T25:30:00Z')).toBeNull();
        expect(completionTime('2026-03-01T10:25+01:00')).toBe(Date.parse('2026-03-01T09:25Z'));
    });

    test('relative date ranges use exclusive before/after, inclusive between and calendar days', () => {
        const today = '2026-03-29';
        expect(addDays('2025-12-31', 1)).toBe('2026-01-01');
        expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
        expect(inRange(today, today, { tag: 'before', data: 0 })).toBe(false);
        expect(inRange(today, today, { tag: 'after', data: 0 })).toBe(false);
        expect(inRange('2026-03-30', today, { tag: 'after', data: 0 })).toBe(true);
        for (const delta of [-2, -1, 0, 1, 2]) {
            expect(inRange(addDays(today, delta), today, { tag: 'between', data: { from: 1, to: -1 } })).toBe(
                Math.abs(delta) <= 1,
            );
        }
    });

    test('builds a whole number of weeks starting on the configured weekday', () => {
        const leap = monthGrid('2024-02-10', 1);
        expect(leap[0]).toBe('2024-01-29');
        expect(leap.at(-1)).toBe('2024-03-03');
        expect(leap).toContain('2024-02-29');
        expect(monthGrid('2026-02-20', 0)).toHaveLength(28);
    });

    test('writes UTC, local and offset-free timestamps across midnight', () => {
        const settings = defaultSettings().globalSettings;
        const now = new Date('2026-01-01T00:10:30.123Z');
        now.getTimezoneOffset = () => 210;
        expect(localDay(now)).toBe('2025-12-31');
        expect(timestamp(now, settings)).toBe('2025-12-31T20:40:30-03:30');
        now.getTimezoneOffset = () => -345;
        expect(timestamp(now, settings)).toBe('2026-01-01T05:55:30+05:45');
        settings.taskCompletionInLocalTime = false;
        expect(timestamp(now, settings)).toBe('2026-01-01T00:10:30Z');
        settings.taskCompletionShowUtcOffset = false;
        expect(timestamp(now, settings)).toBe('2026-01-01T00:10:30');
    });
});
