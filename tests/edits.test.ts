import { assert, describe, expect, test } from 'vitest';
import { planCardMove } from '../src/card-move';
import { completionMarker, type Edit, editMarkdown } from '../src/edits';
import { parseTasks, type Task } from '../src/markdown';
import { type CompletionFormat, defaultSettings, type GlobalSettings, newBoard } from '../src/settings';
import { defaultDataview } from '../src/task-line';

const now = new Date('2026-03-24T11:35:12Z');
const settings = { ...defaultSettings().globalSettings, taskCompletionInLocalTime: false };

function apply(
    markdown: string,
    snapshot: Task | undefined,
    edit: Edit,
    config: GlobalSettings,
    dataview = defaultDataview,
) {
    assert(snapshot);
    const result = editMarkdown(markdown, snapshot, edit, config, now, dataview);
    assert(result.ok);
    return result.markdown;
}

describe('checkbox updates', () => {
    test.each<[CompletionFormat, string]>([
        ['ObsidianCardBoard', ' @completed(2026-03-24T11:35:12Z)'],
        ['ObsidianTasks', ' ✅ 2026-03-24'],
        ['ObsidianDataview', ' [completion:: 2026-03-24]'],
        ['NoCompletion', ''],
    ])('completes and reopens without losing other text (%s)', (format, suffix) => {
        const config = { ...settings, taskCompletionFormat: format };
        const content = '# Plan\r\n+ [ ] Finish  **now** #tag @due(2026-03-25) ^anchor-2  \r\n\nLast';
        const [task] = parseTasks('A.md', content);
        const change = { type: 'toggle', line: 1 } as const;
        const done = apply(content, task, change, config);
        expect(done).toBe(
            `# Plan\r\n+ [x] Finish  **now** #tag @due(2026-03-25)${suffix} ^anchor-2  \r\n\nLast`,
        );
        expect(apply(done, parseTasks('A.md', done)[0], change, config)).toBe(content);
    });

    test('follows Dataview completion preferences', () => {
        const config = { ...settings, taskCompletionFormat: 'ObsidianDataview' } as const;
        const custom = { ...defaultDataview, field: 'finished' };
        expect(completionMarker(now, config, custom)).toBe('[finished:: 2026-03-24]');
        expect(completionMarker(now, config, { ...custom, emoji: true })).toBe('✅ 2026-03-24');
        expect(completionMarker(now, config, { ...custom, tracking: false })).toBe('');
    });

    test('removes all recognized completion markers, leaving due dates and code untouched', () => {
        const raw =
            '* [X] Finish `✅ 2026-03-01` @completed(2026-03-10) ✅ 2026-03-11 [done:: 2026-03-12] 📅 2026-04-02';
        const [task] = parseTasks('A.md', raw, { completionField: 'done' });
        expect(
            apply(raw, task, { type: 'toggle', line: 0 }, settings, {
                ...defaultDataview,
                field: 'done',
            }),
        ).toBe('* [ ] Finish `✅ 2026-03-01` 📅 2026-04-02');
    });

    test('completes and reopens before a continued Obsidian comment', () => {
        const raw = '- [ ] Ship `<!--` %% private\r\n  details %%';
        const toggle = { type: 'toggle', line: 0 } as const;
        const done = apply(raw, parseTasks('A.md', raw)[0], toggle, settings);
        expect(done).toBe('- [x] Ship `<!--` @completed(2026-03-24T11:35:12Z) %% private\r\n  details %%');
        const [task] = parseTasks('A.md', done);
        expect(task?.completedAt).toBe(now.getTime());
        expect(apply(done, task, toggle, settings)).toBe(raw);
    });

    test('checks the parent exactly when the last subtask completes with autocomplete enabled', () => {
        const raw = '- [ ] Main @autocomplete(true)\r\n  + [ ] One\r\n\t* [ ] Two ^abc';
        const [task] = parseTasks('A.md', raw);
        const config = { ...settings, taskCompletionFormat: 'ObsidianTasks' } as const;
        const first = apply(raw, task, { type: 'toggle', line: 1 }, config);
        expect(first).toBe(raw.replace('+ [ ] One', '+ [x] One ✅ 2026-03-24'));
        const last = apply(first, task, { type: 'toggle', line: 2 }, config);
        expect(last).toBe(
            '- [x] Main @autocomplete(true) ✅ 2026-03-24\r\n  + [x] One ✅ 2026-03-24\r\n\t* [x] Two ✅ 2026-03-24 ^abc',
        );
        const again = apply(last, parseTasks('A.md', last)[0], { type: 'toggle', line: 2 }, config);
        expect(again).toBe(last.replace('* [x] Two ✅ 2026-03-24', '* [ ] Two'));
    });

    test('does not auto-complete a parent if another subtask was added in the meantime', () => {
        const raw = '- [ ] Main @autocomplete(true)\n  - [ ] One';
        const result = apply(
            `${raw}\n  - [ ] Two`,
            parseTasks('A.md', raw)[0],
            { type: 'toggle', line: 1 },
            settings,
        );
        expect(result).toMatch(/^- \[ \] Main/);
    });
});

describe('due date updates', () => {
    test.each<[CompletionFormat, string]>([
        ['ObsidianCardBoard', '@due(2026-04-01)'],
        ['ObsidianTasks', '📅 2026-04-01'],
        ['ObsidianDataview', '[due:: 2026-04-01]'],
        ['NoCompletion', '@due(2026-04-01)'],
    ])('replaces mixed due markers using %s', (format, expected) => {
        const raw = '- [ ] Task 📅 2025-01-02 [due:: 2025-01-04] @due(none) @due(2025-01-03) ^test';
        const [task] = parseTasks('A.md', raw);
        const result = apply(
            raw,
            task,
            { type: 'due', date: '2026-04-01' },
            { ...settings, taskCompletionFormat: format },
        );
        expect(result).toBe(`- [ ] Task ${expected} ^test`);
    });

    test('clears inline dates and suppresses inherited dates only on daily notes', () => {
        const raw = '- [ ] Task [due:: 2026-04-03] #work';
        const clear = { type: 'due', date: null } as const;
        const daily = parseTasks('2026-03-25.md', raw, { fileDate: '2026-03-25' })[0];
        expect(apply(raw, daily, clear, settings)).toBe('- [ ] Task #work @due(none)');
        expect(apply(raw, parseTasks('A.md', raw)[0], clear, settings)).toBe('- [ ] Task #work');
    });

    test('keeps a replacement deadline outside a continued HTML comment', () => {
        const raw = '- [ ] Ship @due(2026-03-26) <!-- private\n  comment -->';
        const date = '2026-12-01';
        const edited = apply(raw, parseTasks('A.md', raw)[0], { type: 'due', date }, settings);
        expect(edited).toBe(raw.replace('2026-03-26', date));
        expect(parseTasks('A.md', edited)[0]?.due).toBe(date);
    });

    test('rejects invalid dates', () => {
        const raw = '- [ ] Task';
        const [task] = parseTasks('A.md', raw);
        assert(task);
        expect(editMarkdown(raw, task, { type: 'due', date: '2025-02-29' }, settings, now)).toMatchObject({
            ok: false,
            error: { _tag: 'InvalidDueDate' },
        });
    });
});

describe('safe editing', () => {
    test('preserves malformed markers and date-like Markdown links during a date change', () => {
        const raw =
            '- [ ] Check @due(not-2026-03-26) [due:: 2026-03-27](https://example.net/2026-03-27) @due(2026-03-28)';
        const [task] = parseTasks('A.md', raw);
        assert(task);
        const result = apply(raw, task, { type: 'due', date: null }, settings);
        expect(result).toBe(raw.slice(0, raw.lastIndexOf(' @due')));
        expect(task.title).toBe(result.slice(6));
    });

    test('soft deletion wraps just the parent line', () => {
        const raw = '- [ ] Parent\n  - [ ] One\n- [ ] Next';
        const updated = apply(raw, parseTasks('A.md', raw)[0], { type: 'delete' }, settings);
        expect(updated).toBe('<del>- [ ] Parent</del>\n  - [ ] One\n- [ ] Next');
        expect(parseTasks('A.md', updated).map((t) => t.title)).toEqual(['Next']);
    });

    test.each(['- [ ] Task with new words', '\n- [ ] Task', ''])('rejects stale cards (%j)', (actual) => {
        const [snapshot] = parseTasks('A.md', '- [ ] Task');
        assert(snapshot);
        expect(editMarkdown(actual, snapshot, { type: 'delete' }, settings, now)).toMatchObject({
            ok: false,
            error: { _tag: 'StaleTask' },
        });
    });

    test('rejects a stale subtask or a line no longer in the parent', () => {
        const raw = '- [ ] Parent\n  - [ ] Child';
        const [snapshot] = parseTasks('A.md', raw);
        assert(snapshot);
        for (const changed of [raw.replace('Child', 'Updated'), raw.replace('  -', '-')]) {
            expect(editMarkdown(changed, snapshot, { type: 'toggle', line: 1 }, settings, now)).toMatchObject(
                {
                    ok: false,
                    error: { _tag: 'StaleTask' },
                },
            );
        }
    });
});

describe('moving inline tags', () => {
    const board = newBoard('moves', 'Moves', 'tag', settings.defaultColumnNames);
    board.columns.push(
        { kind: 'namedTag', tag: 'todo', name: 'Todo', collapsed: false },
        { kind: 'namedTag', tag: 'doing', name: 'Doing', collapsed: false },
    );
    const move = { board, from: 3, to: 4, today: '2026-03-26' };

    test('replaces only real tags, preserving literal Markdown, metadata and mixed line endings', () => {
        const prefix =
            '# Work\r\n- [ ] Ship  `#todo` [[Page|#todo]] [read #todo](https://a/b) %% #todo %% <!-- #todo -->';
        const suffix =
            ' @due(2026-03-01) 📅 2026-03-02 [due:: 2026-03-03]  ^ship  \n  - [ ] Child #other\r\nNext';
        const raw = `${prefix}\t#ToDo  #work #TODO${suffix}`;
        const [task] = parseTasks('A.md', raw);
        assert(task);
        const plan = planCardMove(move, task);
        assert(plan.type === 'Ready');
        expect(apply(raw, task, plan.edit, settings)).toBe(`${prefix}\t#doing  #work${suffix}`);
    });

    test('preserves reference links, link titles after parenthesized URLs and continued comments', () => {
        const tail = ' [read #todo][guide] [read](https://a/b(c) "guide #todo") <!-- #todo\ncontinued -->';
        const raw = `- [ ] Ship #todo${tail}\n\n[guide]: https://a/b`;
        const [task] = parseTasks('A.md', raw);
        assert(task);
        const plan = planCardMove(move, task);
        assert(plan.type === 'Ready');
        expect(apply(raw, task, plan.edit, settings)).toBe(raw.replace('Ship #todo', 'Ship #doing'));
    });

    test('preserves a link label when the destination contains nested parentheses', () => {
        const title = 'Read [Guide #todo](https://example.com/a(b(c)))';
        const raw = `- [ ] ${title} #todo`;
        const [task] = parseTasks('A.md', raw);
        assert(task);
        expect(task.title).toBe(title);
        const plan = planCardMove(move, task);
        assert(plan.type === 'Ready');
        const edited = apply(raw, task, plan.edit, settings);
        expect(edited).toBe(`- [ ] ${title} #doing`);
        expect(parseTasks('A.md', edited)[0]?.inlineTags).toEqual(['doing']);
    });

    test.each([
        ['@due(2026-03-26)', '#todo', '', 0],
        ['[due:: 2026-03-26]', '#todo', ' #Doing', 4],
        ['📅 2026-03-26', '#todo #TODO', ' #Doing', 4],
    ] as const)('preserves the deadline before a punctuated tag (%s)', (due, tags, tail, to) => {
        const raw = `- [ ] Ship ${due} ${tags}.${tail}`;
        const [task] = parseTasks('A.md', raw);
        assert(task);
        const plan = planCardMove({ ...move, to }, task);
        assert(plan.type === 'Ready');
        const edited = apply(raw, task, plan.edit, settings);
        expect(edited).toBe(`- [ ] Ship ${due} .${tail}`);
        expect(parseTasks('A.md', edited)[0]?.due).toBe('2026-03-26');
    });

    test('adds the first tag before a continued comment even without a preceding space', () => {
        const raw = '- [ ] Ship<!-- private #todo\n  details -->';
        const [task] = parseTasks('A.md', raw);
        assert(task);
        const plan = planCardMove({ ...move, from: 0 }, task);
        assert(plan.type === 'Ready');
        const edited = apply(raw, task, plan.edit, settings);
        expect(edited).toBe('- [ ] Ship #doing <!-- private #todo\n  details -->');
        expect(parseTasks('A.md', edited)[0]?.inlineTags).toEqual(['doing']);
    });

    test.each([
        ['- [ ] Ship #todo #Doing #TODO', '- [ ] Ship #Doing'],
        ['- [ ] #TODO Ship #Doing', '- [ ] Ship #Doing'],
        ['- [ ] #todo, Ship #Doing', '- [ ] , Ship #Doing'],
    ])('retains the original destination token and only removes the source (%s)', (raw, expected) => {
        const [task] = parseTasks('A.md', raw);
        assert(task);
        const plan = planCardMove(move, task);
        assert(plan.type === 'Ready');
        expect(apply(raw, task, plan.edit, settings)).toBe(expected);
    });

    test('requires approval for exactly the repeated removals in order', () => {
        const raw = '- [ ] Ship #todo #work #TODO ^ship';
        const [task] = parseTasks('A.md', raw);
        assert(task);
        const plan = planCardMove({ ...move, to: 0 }, task);
        assert(plan.type === 'NeedsConfirmation');
        for (const approvedRemovals of [undefined, ['#todo', '#work'], ['#TODO', '#work', '#todo']]) {
            expect(editMarkdown(raw, task, { ...plan.edit, approvedRemovals }, settings, now)).toMatchObject({
                ok: false,
                error: { _tag: 'StaleCardMove' },
            });
        }
        expect(apply(raw, task, { ...plan.edit, approvedRemovals: plan.removals }, settings)).toBe(
            '- [ ] Ship ^ship',
        );
    });
});
