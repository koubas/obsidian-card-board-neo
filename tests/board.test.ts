import { assert, describe, expect, test } from 'vitest';
import { allTags, buildBoard, hiddenTags, highlight, matchesTag, taskPlacement } from '../src/board';
import { parseTasks, type Task } from '../src/markdown';
import { type Board, type Column, defaultSettings, newBoard, type Preset } from '../src/settings';

const today = '2026-03-26';

function board(preset: Preset = 'empty', tags: string[] = []): Board {
    const result = newBoard('test', 'Test', preset, defaultSettings().globalSettings.defaultColumnNames);
    const tagColumns = tags.map((tag): Column => ({ kind: 'namedTag', tag, name: tag, collapsed: false }));
    const completed = { kind: 'completed', name: 'Done', limit: 3, collapsed: false } as const;
    if (preset === 'empty') result.columns.push(...tagColumns, completed);
    else result.columns.unshift(...tagColumns);
    return result;
}

function titles(config: Board, tasks: Task[]): Record<string, string[]> {
    return Object.fromEntries(
        buildBoard(config, tasks, today).map((lane) => [
            lane.column.name,
            lane.tasks.map((task) => task.title),
        ]),
    );
}

describe('date columns', () => {
    test('sorts overdue tasks before today, then alphabetically within each day', () => {
        const tasks = parseTasks(
            'Plan.md',
            [
                '- [ ] No deadline',
                '- [ ] Zulu @due(2026-03-26)',
                '- [ ] alpha 📅 2026-03-26',
                '- [x] Already done',
                '- [ ] Yesterday [due:: 2026-03-25]',
                '- [ ] Soon @due(2026-03-27)',
                '- [ ] Later @due(2026-03-28)',
            ].join('\n'),
        );
        expect(titles(board('date'), tasks)).toEqual({
            Undated: ['No deadline'],
            Today: ['Yesterday', 'alpha', 'Zulu'],
            Tomorrow: ['Soon'],
            Future: ['Later'],
            Completed: ['Already done'],
        });
    });

    test('allows overlapping date and tag columns, even when collapsed', () => {
        const config = board('date', ['travel']);
        config.columns.push({
            kind: 'dated',
            collapsed: true,
            name: 'Overdue',
            range: { tag: 'before', data: 0 },
        });
        const result = titles(config, parseTasks('Plan.md', '- [ ] Ticket #travel @due(2026-03-18)'));
        expect(result.Today).toEqual(['Ticket']);
        expect(result.Overdue).toEqual(['Ticket']);
        expect(result.travel).toEqual(['Ticket']);
    });

    test('sets the correct highlight and clears it for completed or undated cards', () => {
        const tasks = parseTasks(
            'Plan.md',
            [
                '- [ ] Late @due(2026-03-25)',
                '- [ ] Today @due(2026-03-26)',
                '- [ ] Later @due(2026-03-27)',
                '- [ ] Someday',
                '- [x] Done @due(2026-03-25)',
            ].join('\n'),
        );
        expect(tasks.map((task) => highlight(task, today))).toEqual([
            'critical',
            'important',
            'good',
            '',
            '',
        ]);
    });
});

describe('tags and completion', () => {
    test('treats a trailing slash as a case-insensitive match for a tag and its descendants', () => {
        expect(matchesTag('Work', '#work/')).toBe(true);
        expect(matchesTag('work/active/sub', 'WORK/')).toBe(true);
        expect(matchesTag('work/active', 'work')).toBe(false);
        expect(matchesTag('workshop', 'work/')).toBe(false);
    });

    test('puts mixed tags in multiple columns and untagged tasks in their own column', () => {
        const tasks = parseTasks(
            'Note.md',
            [
                '- [ ] Nothing',
                '- [ ] Both #work/active #home',
                '- [ ] Only work #Work',
                '- [ ] From child',
                '  - [ ] Something #home',
                '- [ ] Later #home 📅 2026-03-26',
            ].join('\n'),
        );
        expect(titles(board('tag', ['work/']), tasks)).toEqual({
            'work/': ['Both', 'Only work'],
            'Other Tags': ['Both', 'From child', 'Later'],
            Untagged: ['Nothing'],
            Completed: [],
        });
    });

    test('moves a parent to Completed only when all matching columns are complete', () => {
        const config = board('empty', ['people/amy', 'people/bob']);
        const raw = '- [ ] Plan\n  - [x] Ask #people/amy\n  - [ ] Ask #people/bob\n  - [ ] Other #unrelated';
        const tasks = parseTasks('A.md', raw);
        expect(titles(config, tasks)).toEqual({ 'people/amy': [], 'people/bob': ['Plan'], Done: [] });
        const bob = tasks[0]?.subtasks[1];
        assert(bob);
        bob.done = true;
        expect(titles(config, tasks)).toEqual({ 'people/amy': [], 'people/bob': [], Done: ['Plan'] });
        config.columns.unshift({ kind: 'otherTags', name: 'Other', collapsed: false });
        expect(titles(config, tasks)).toMatchObject({ Other: ['Plan'], Done: [] });
    });

    test('limits recent completions to tasks belonging on the board, including subtask dates', () => {
        const tasks = parseTasks(
            'Plan.md',
            [
                '- [x] Unrelated #other ✅ 2026-03-25',
                '- [x] No timestamp #work',
                '- [x] Older #work ✅ 2026-02-20',
                '- [x] Beta #work ✅ 2026-03-24',
                '- [x] Alpha #work ✅ 2026-03-24',
                '- [ ] Newest',
                '  - [x] Child #work ✅ 2026-03-25',
            ].join('\n'),
        );
        expect(titles(board('empty', ['work']), tasks).Done).toEqual(['Newest', 'Alpha', 'Beta']);
        expect(titles(board(), tasks).Done).toEqual([]);
    });

    test('hides only exact configured tags and keeps all tags available for styling', () => {
        const config = board('empty', ['hidden', 'work/']);
        config.filters = [{ tag: 'tagFilter', data: 'filter' }];
        const tasks = parseTasks('A.md', '- [ ] Task #hidden #filter\n  - [ ] More #work/active');
        expect(hiddenTags(config).size).toBe(0);
        config.showColumnTags = false;
        config.showFilteredTags = false;
        const hidden = hiddenTags(config);
        assert(tasks[0]);
        expect(allTags(tasks[0]).filter((tag) => !hidden.has(tag))).toEqual(['work/active']);
        expect(titles(config, tasks).hidden).toEqual(['Task']);
        expect(allTags(tasks[0])).toContain('hidden');
    });
});

describe('board filters', () => {
    const tasks = [
        ...parseTasks('Work/A.md', '- [ ] A #show\n- [ ] B'),
        ...parseTasks('Home/B.md', '- [ ] C #show/sub\n- [ ] D'),
        ...parseTasks('Other/C.md', '- [ ] E #show\n- [ ] F'),
    ];

    test.each([
        ['Allow', ['A', 'C']],
        ['Deny', ['F']],
    ] as const)('combines filesystem and tag groups with %s polarity', (polarity, expected) => {
        const config = board('date');
        config.filters = [
            { tag: 'fileFilter', data: 'Home/B.md' },
            { tag: 'pathFilter', data: 'Work' },
            { tag: 'tagFilter', data: 'show/' },
            { tag: 'tagFilter', data: 'another' },
        ];
        config.filterPolarity = polarity;
        expect(titles(config, tasks).Undated).toEqual(expected);
    });

    test.each([
        ['TopLevelOnly', ['Parent']],
        ['SubTasksOnly', ['Child']],
        ['Both', ['Child', 'Parent']],
    ] as const)('uses %s scope for tag filters', (scope, expected) => {
        const config = board('date');
        config.filters = [{ tag: 'tagFilter', data: 'show' }];
        config.filterScope = scope;
        const items = parseTasks(
            'A.md',
            '- [ ] Parent #show\n- [ ] Child\n  - [ ] Task #show\n- [ ] Neither',
        );
        expect(titles(config, items).Undated).toEqual(expected);
    });
});

test('single-task placement includes overlapping columns and applies filters and completion', () => {
    const config = board('date', ['team', 'team/']);
    config.filters = [{ tag: 'tagFilter', data: 'team/' }];
    const tasks = parseTasks(
        'A.md',
        '- [ ] Both #team @due(2026-03-26)\n- [ ] Finished\n  - [x] Child #team\n- [ ] Excluded',
    );
    expect(tasks.map(taskPlacement(config, today))).toEqual([[0, 1, 3], [2], []]);
    config.columns.splice(2, 1); // Without Undated, the matching subtasks put Finished in Completed.
    expect(tasks.map(taskPlacement(config, today))).toEqual([[0, 1, 2], [5], []]);
});
