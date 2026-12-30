import { assert, expect, test, vi } from 'vitest';
import { taskPlacement } from '../src/board';
import { planCardMove } from '../src/card-move';
import { parseTasks } from '../src/markdown';
import { type Column, defaultSettings, newBoard } from '../src/settings';
import { cardDrag } from '../src/ui/card-drag';

const today = '2026-03-26';
const defaults = defaultSettings().globalSettings.defaultColumnNames;
const named = (tag: string): Column => ({ kind: 'namedTag', tag, name: tag, collapsed: false });

function board() {
    const config = newBoard('moves', 'Moves', 'empty', defaults);
    config.columns = [
        named('status/todo'),
        named('status/doing'),
        { kind: 'untagged', name: 'Untagged', collapsed: false },
        named('work'),
        named('STATUS/TODO'),
    ];
    return config;
}

function task(raw: string, tags: string[] = []) {
    const [item] = parseTasks('A.md', raw, { parseYaml: () => ({ tags }) });
    assert(item);
    return item;
}

test('moves an exact nested tag and preserves placement in other columns', () => {
    const config = board();
    const original = task('- [ ] Ship #Status/Todo #work #status/todo/later');
    const plan = planCardMove({ board: config, from: 0, to: 1, today }, original);
    assert(plan.type === 'Ready');
    expect(plan.edit.raw).toBe('- [ ] Ship #status/doing #work #status/todo/later');
    expect(taskPlacement(config, today)(task(plan.edit.raw))).toEqual([1, 3]);
});

test('adds the first tag before a block ID and clears a single tag without confirmation', () => {
    const config = board();
    const raw = '- [ ] Ship  ^ship  ';
    const add = planCardMove({ board: config, from: 2, to: 1, today }, task(raw));
    assert(add.type === 'Ready');
    expect(add.edit.raw).toBe('- [ ] Ship #status/doing  ^ship  ');
    const clear = planCardMove({ board: config, from: 1, to: 2, today }, task(add.edit.raw));
    assert(clear.type === 'Ready');
    expect(clear.edit.raw).toBe(raw);
});

test('lists all removals in source order, including repeated and hidden tags', () => {
    const config = board();
    config.showColumnTags = false;
    config.showFilteredTags = false;
    const plan = planCardMove(
        { board: config, from: 0, to: 2, today },
        task('- [ ] Ship #Status/Todo #work #status/todo #work `#literal`'),
    );
    assert(plan.type === 'NeedsConfirmation');
    expect(plan.removals).toEqual(['#Status/Todo', '#work', '#status/todo', '#work']);
    expect(plan.edit.raw).toBe('- [ ] Ship `#literal`');
});

test('treats the same column and case-equivalent tags as no change', () => {
    const config = board();
    for (const to of [0, 4]) {
        expect(planCardMove({ board: config, from: 0, to, today }, task('- [ ] Ship #status/todo'))).toEqual({
            type: 'NoChange',
        });
    }
});

test.each([
    ...newBoard('dates', 'Dates', 'date', defaults).columns,
    { kind: 'otherTags', name: 'Other Tags', collapsed: false },
    named('status/'),
    { ...named('closed'), collapsed: true },
] satisfies Column[])('rejects $name as either endpoint', (column) => {
    const config = board();
    config.columns.push(column);
    const position = config.columns.length - 1;
    const original = task('- [ ] Ship #status/todo');
    for (const [from, to] of [
        [0, position],
        [position, 0],
    ] as const) {
        const plan = planCardMove({ board: config, from, to, today }, original);
        assert(plan.type === 'Blocked');
        expect(plan.reason).toContain('expanded columns');
    }
});

test('rejects a request whose task does not belong to its source column', () => {
    const plan = planCardMove(
        { board: board(), from: 0, to: 1, today },
        task('- [ ] Ship #status/todo/child'),
    );
    assert(plan.type === 'Blocked');
    expect(plan.reason).toContain('source column');
});

test('explains parent and property overlap and tags supplied by an open subtask', () => {
    const move = { board: board(), from: 0, to: 1, today };
    expect(
        planCardMove(move, task('---\ntags: [status/todo]\n---\n- [ ] Ship #status/todo', ['status/todo'])),
    ).toEqual({ type: 'Blocked', reason: 'The note properties still supply #status/todo.' });
    expect(planCardMove(move, task('- [ ] Ship\n  - [ ] Pack #Status/Todo'))).toEqual({
        type: 'Blocked',
        reason: 'A subtask still supplies #status/todo.',
    });
});

test('cannot clear tags supplied by properties or by a subtask, even when it is done', () => {
    const move = { board: board(), from: 0, to: 2, today };
    expect(
        planCardMove(move, task('---\ntags: [office]\n---\n- [ ] Ship #status/todo #work', ['office'])),
    ).toEqual({ type: 'Blocked', reason: 'The note properties still supply tags.' });
    expect(planCardMove(move, task('- [ ] Ship #status/todo #work\n  - [x] Pack #office'))).toEqual({
        type: 'Blocked',
        reason: 'A subtask still supplies tags.',
    });
});

test('rejects moves hidden by board filters or completed matching subtasks', () => {
    const config = board();
    const move = { board: config, from: 0, to: 1, today };
    expect(planCardMove(move, task('- [ ] Ship #status/todo\n  - [x] Pack #status/doing'))).toEqual({
        type: 'Blocked',
        reason: 'The destination would treat the task as complete.',
    });
    config.filters = [{ tag: 'tagFilter', data: 'status/todo' }];
    expect(planCardMove(move, task('- [ ] Ship #status/todo'))).toEqual({
        type: 'Blocked',
        reason: 'This move would exclude the task under the board filters.',
    });
});

test.each(['mouseup', 'blur'])('keeps the drop target active after %s during a native drag', (event) => {
    const win = Object.assign(new EventTarget(), { Element: EventTarget });
    const element = () =>
        Object.assign(new EventTarget(), {
            ownerDocument: { defaultView: win },
            closest: () => null,
            removeAttribute: vi.fn(),
            setText: vi.fn(),
        }) as unknown as HTMLElement;
    const card = element();
    const classes = new Set<string>();
    const list = Object.assign(element(), {
        addClass: (name: string) => classes.add(name),
        removeClass: (...names: string[]) => names.forEach((name) => classes.delete(name)),
    });
    const source = { task: task('- [ ] Ship #status/todo'), from: 0 };
    const move = vi.fn();
    const drag = cardDrag(
        element(),
        ({ task, from }, to) => planCardMove({ board: board(), from, to, today }, task),
        move,
    );
    drag.card(card, source);
    drag.column(list, 1);
    const types: string[] = [];
    const dataTransfer = { types, setData: (type: string) => types.push(type) };
    const dragEvent = (type: string) =>
        Object.assign(new Event(type, { cancelable: true }), { dataTransfer });

    card.dispatchEvent(Object.assign(new Event('mousedown'), { button: 0 }));
    card.dispatchEvent(dragEvent('dragstart'));
    win.dispatchEvent(new Event(event));
    const over = dragEvent('dragover');
    list.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);
    expect(classes).toContain('cbneo-card-drop-eligible');
    expect(classes).toContain('cbneo-card-drop-hover');
    list.dispatchEvent(dragEvent('drop'));
    expect(move).toHaveBeenCalledExactlyOnceWith(source, 1);
    expect(classes.size).toBe(0);
});
