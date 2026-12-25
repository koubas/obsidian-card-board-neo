import { assert, describe, expect, test } from 'vitest';
import {
    defaultSettings,
    type Filter,
    matchesPath,
    move,
    newBoard,
    renameFilters,
    validTag,
} from '../src/settings';
import { decodeSettings, encodeSettings } from '../src/settings-file';

describe('board templates', () => {
    test('uses the seven optional default names without sharing mutable state', () => {
        const { defaultColumnNames } = defaultSettings().globalSettings;
        defaultColumnNames.today = 'Do now';
        const date = newBoard('a', 'Dates', 'date', defaultColumnNames);
        const tag = newBoard('b', 'Tags', 'tag', defaultColumnNames);
        expect(date.columns.map((c) => c.name)).toEqual([
            'Undated',
            'Do now',
            'Tomorrow',
            'Future',
            'Completed',
        ]);
        expect(tag.columns.map((c) => c.name)).toEqual(['Untagged', 'Other Tags', 'Completed']);
        expect(newBoard('c', 'Empty', 'empty', defaultColumnNames).columns).toEqual([]);
        expect(defaultSettings().globalSettings.defaultColumnNames.today).toBe('');
    });

    test('moves in either direction and ignores invalid indices', () => {
        const items = ['a', 'b', 'c'];
        move(items, 0, 2);
        expect(items).toEqual(['b', 'c', 'a']);
        move(items, 2, 1);
        expect(items).toEqual(['b', 'a', 'c']);
        for (const [from, to] of [
            [0, -1],
            [0, 3],
            [Number.NaN, 1],
            [1.5, 0],
        ] as const) {
            move(items, from, to);
            expect(items).toEqual(['b', 'a', 'c']);
        }
    });
});

describe('CardBoard settings files', () => {
    test('round-trips mixed columns, IDs, hidden tags, scoped filters and global settings', () => {
        const settings = defaultSettings();
        const global = settings.globalSettings;
        global.taskCompletionFormat = 'ObsidianDataview';
        global.firstDayOfWeek = 'Mon';
        global.filters.push({ tag: 'pathFilter', data: 'Archive' });
        const board = newBoard('dates', 'My board', 'date', global.defaultColumnNames);
        board.columns.unshift({ kind: 'namedTag', name: 'Work', collapsed: true, tag: 'work/' });
        assert(board.columns[2]);
        board.columns[2].collapsed = true;
        board.filters.push({ tag: 'tagFilter', data: 'later' });
        board.filterPolarity = 'Deny';
        board.filterScope = 'SubTasksOnly';
        board.showColumnTags = false;
        settings.boardConfigs.push(board);
        const encoded = encodeSettings(settings);
        expect(encoded.data.boardConfigs[0]?.columns.at(-1)).toMatchObject({
            tag: 'completed',
            data: { index: 5 },
        });
        const raw: unknown = JSON.parse(JSON.stringify(encoded));
        expect(decodeSettings(raw)).toEqual({ ok: true, version: '0.13.0', settings });
    });

    test('imports pre-0.11 templates with hidden, collapsed and custom tag columns', () => {
        const data = {
            globalSettings: { columnNames: { others: 'Misc' }, taskUpdateFormat: 'ObsidianTasks' },
            boardConfigs: [
                { tag: 'dateBoardConfig', data: { title: 'Due', includeUndated: false, completedCount: 0 } },
                {
                    tag: 'tagBoardConfig',
                    data: {
                        title: 'Team',
                        completedCount: 3,
                        includeOthers: true,
                        includeUntagged: false,
                        columns: [{ tag: '#team/', displayTitle: 'People' }],
                        collapsedColumns: [0, 1],
                    },
                },
            ],
        };
        const input = { version: '0.10.0', data };
        const decoded = decodeSettings(input);
        assert(decoded.ok);
        const { settings } = decoded;
        expect(settings.globalSettings.taskCompletionFormat).toBe('ObsidianTasks');
        expect(settings.boardConfigs[0]?.columns.map((c) => c.name)).toEqual(['Today', 'Tomorrow', 'Future']);
        expect(settings.boardConfigs[0]?.showColumnTags).toBe(false);
        expect(settings.boardConfigs[1]?.columns).toEqual([
            { kind: 'otherTags', name: 'Misc', collapsed: true },
            { kind: 'namedTag', name: 'People', tag: 'team/', collapsed: true },
            { kind: 'completed', name: 'Completed', limit: 3, collapsed: false },
        ]);
        expect(decodeSettings(input)).toEqual(decoded);
        expect(decodeSettings(encodeSettings(settings))).toEqual({ ...decoded, version: '0.13.0' });
    });

    test.each(Array.from({ length: 13 }, (_, i) => i + 1))(
        'accepts the 0.%i.0 board format and applies its timestamp defaults',
        (minor) => {
            const item =
                minor < 11
                    ? {
                          tag: 'dateBoardConfig',
                          data: { title: 'Due', includeUndated: true, completedCount: 5 },
                      }
                    : { name: 'Due', columns: [{ tag: 'completed', data: { name: 'Done', limit: 5 } }] };
            const result = decodeSettings({ version: `0.${minor}.0`, data: { boardConfigs: [item] } });
            assert(result.ok);
            expect(result.settings.globalSettings.taskCompletionInLocalTime).toBe(minor >= 12);
            expect(result.settings.globalSettings.taskCompletionShowUtcOffset).toBe(minor >= 12);
        },
    );

    test('reserves existing IDs before assigning missing and duplicate IDs', () => {
        const board = { name: 'Example', columns: [] };
        const data = {
            boardConfigs: [board, { ...board, id: 'imported-1' }, { ...board, id: 'imported-1' }],
        };
        const result = decodeSettings({ version: '0.13.0', data });
        assert(result.ok);
        expect(result.settings.boardConfigs.map((item) => item.id)).toEqual([
            'imported-2',
            'imported-1',
            'imported-3',
        ]);
    });

    test.each([
        null,
        { version: '0.13.0', data: { boardConfigs: 'wrong' } },
        { version: '0.13.0', data: { boardConfigs: [], globalSettings: { firstDayOfWeek: 3 } } },
        { version: '0.13.0', data: { boardConfigs: [], globalSettings: { taskCompletionFormat: 'bad' } } },
        { version: '0.13.0', data: { boardConfigs: [{ name: 'A', columns: [], filterScope: 'unknown' }] } },
        { version: '0.13.0', data: { boardConfigs: [{ name: 'A', id: 'boards', columns: [] }] } },
        {
            version: '0.13.0',
            data: { boardConfigs: [{ tag: 'dateBoardConfig', data: { title: 'Due', completedCount: 0 } }] },
        },
        {
            version: '0.13.0',
            data: { boardConfigs: [{ name: 'Broken', columns: [{ tag: 'newType', data: {} }] }] },
        },
    ])('rejects malformed or unsupported data %j', (raw) => {
        expect(decodeSettings(raw).ok).toBe(false);
    });

    test('rejects duplicate special columns', () => {
        const col = { tag: 'undated', data: { name: 'Waiting' } };
        const data = { boardConfigs: [{ name: 'Bad', columns: [col, col] }] };
        const result = decodeSettings({ version: '0.13.0', data });
        assert(!result.ok);
        expect(result.error.message).toMatch(/Duplicate undated/);
    });
});

describe('paths and tags', () => {
    test('matches full file names and folder boundaries relative to the vault', () => {
        const folder: Filter = { tag: 'pathFilter', data: '\\Work\\Projects\\' };
        expect(matchesPath('Work/Projects/2026/A.md', folder)).toBe(true);
        expect(matchesPath('Work/Projects X/A.md', folder)).toBe(false);
        expect(matchesPath('Old/Work/Projects/A.md', folder)).toBe(false);
        expect(matchesPath('Old/A.md', { tag: 'fileFilter', data: 'A.md' })).toBe(false);
        expect(matchesPath('A.md', { tag: 'pathFilter', data: '/' })).toBe(true);
    });

    test('updates only affected exclusions and board filters on rename', () => {
        const settings = defaultSettings();
        const board = newBoard('test', 'Board', 'empty', settings.globalSettings.defaultColumnNames);
        settings.boardConfigs.push(board);
        settings.globalSettings.filters.push({ tag: 'pathFilter', data: 'Old' });
        board.filters.push(
            { tag: 'fileFilter', data: 'Old/File.md' },
            { tag: 'pathFilter', data: 'Oldest' },
            { tag: 'tagFilter', data: 'Old' },
        );
        expect(renameFilters(settings, 'Old', 'New')).toBe(true);
        expect(settings.globalSettings.filters[0]?.data).toBe('New');
        expect(board.filters.map((f) => f.data)).toEqual(['New/File.md', 'Oldest', 'Old']);
        expect(renameFilters(settings, 'Old', 'New')).toBe(false);
    });

    test('allows nested and Unicode tags, including a trailing slash wildcard', () => {
        for (const tag of ['a', 'status/🔥Active', 'café/tea-party/', 'task_2'])
            expect(validTag(tag)).toBe(true);
        for (const tag of ['', ' ', '#', '123', 'a b', 'a//b']) expect(validTag(tag)).toBe(false);
    });
});
