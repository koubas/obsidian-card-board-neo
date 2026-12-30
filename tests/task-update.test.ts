import { assert, expect, test, vi } from 'vitest';
import * as Effect from 'effect/Effect';
import { buildBoard } from '../src/board';
import { planCardMove } from '../src/card-move';
import { findCurrentTask, staleCardMove, staleTask } from '../src/edits';
import { readNote } from '../src/index-effects';
import { parseTasks } from '../src/markdown';
import { initialModel, type Input, isPending, update } from '../src/model';
import { createRuntime } from '../src/runtime';
import { type Board, defaultSettings, newBoard } from '../src/settings';
import { encodeSettings } from '../src/settings-file';
import { indexedTasks } from '../src/task-index';
import { deferred, testServices } from './services';

const original = '# Work\r\n- [ ] Ship 📅 2026-03-26 ^ship\r\nNext line';

function click(): Input {
    const [task] = parseTasks('A.md', original);
    assert(task);
    return { type: 'TaskEditRequested', task, edit: { type: 'toggle', line: task.line } };
}

test('a checkbox click describes a single write; success and conflict both clear the pending line', () => {
    const initial = initialModel('2026-03-26');
    const [pending, write] = update(initial, click());
    assert(write?.type === 'WriteTask');
    expect(write.edit).toEqual({ type: 'toggle', line: 1 });
    expect(isPending(pending, 'A.md', 1)).toBe(true);
    expect(initial.pendingEdits).toEqual([]);
    const [saved] = update(pending, { type: 'TaskSaved', target: write.target });
    expect(saved.pendingEdits).toEqual([]);
    const [failed, ...commands] = update(pending, {
        type: 'TaskSaveFailed',
        target: write.target,
        error: staleTask,
    });
    expect(failed.pendingEdits).toEqual([]);
    expect(commands).toContainEqual({ type: 'Reject', error: staleTask });
});

test('indexing and the write callback use the same note parse options', async () => {
    const services = testServices();
    const raw = '---\ntags: [work]\n---\n- [ ] Ship #work';
    const parseYaml = vi.fn(() => ({ tags: ['work'] }));
    services.notes.read = async () => raw;
    services.notes.options = () => ({ parseYaml, fileDate: '2026-03-28' });
    const app = createRuntime(services);
    const settings = app.model.settings.globalSettings;
    const result = await Effect.runPromise(readNote(services.notes, 'A.md', settings));
    assert(result.type === 'NoteRead');
    const [task] = result.tasks;
    assert(task);
    expect(task.propertyTags).toEqual(['work']);
    expect(findCurrentTask(raw, task, services.notes.options(task.path, settings))).toEqual(task);
    parseYaml.mockClear();
    vi.mocked(services.writer.process).mockImplementation(async (_path, transform) => {
        expect(parseYaml).not.toHaveBeenCalled();
        const edited = transform(raw);
        expect(parseYaml).toHaveBeenCalledExactlyOnceWith('tags: [work]');
        expect(edited).toBe(`${raw} @due(none)`);
        return edited;
    });
    await app.dispatch({ type: 'TaskEditRequested', task, edit: { type: 'due', date: null } });
    await app.dispose();
});

test('a second click during a slow write cannot toggle the same line twice', async () => {
    const services = testServices();
    const gate = deferred<void>();
    let text = original;
    vi.mocked(services.writer.process).mockImplementation(async (_path, transform) => {
        await gate.promise;
        text = transform(text);
        return text;
    });
    const app = createRuntime(services);
    const first = app.dispatch(click());
    await expect(app.dispatch(click())).rejects.toMatchObject({ _tag: 'EditInProgress' });
    expect(services.writer.process).toHaveBeenCalledOnce();
    gate.resolve();
    await first;
    expect(text).toMatch(/^# Work\r\n- \[x\] Ship 📅 2026-03-26 @completed\([^)]+\) \^ship\r\nNext line$/);
    expect(app.model.pendingEdits).toEqual([]);
});

test('a process callback queued by the host cannot edit the note after unload', async () => {
    const services = testServices();
    const gate = deferred<void>();
    let text = original;
    let queued: Promise<string> | undefined;
    services.writer.process = (_path, transform) => {
        queued = gate.promise.then(() => {
            text = transform(text);
            return text;
        });
        return queued;
    };
    const app = createRuntime(services);
    const outcome = app.dispatch(click()).then(
        () => 'saved',
        () => 'cancelled',
    );
    await app.dispose();
    expect(await outcome).toBe('cancelled');
    gate.resolve();
    await expect(queued).rejects.toBeDefined();
    expect(text).toBe(original);
});

test('a failed write reports TaskWriteError and allows the same line to be retried', async () => {
    const services = testServices();
    let text = original;
    vi.mocked(services.writer.process)
        .mockRejectedValueOnce(new Error('disk full'))
        .mockImplementationOnce(async (_path, transform) => {
            text = transform(text);
            return text;
        });
    const app = createRuntime(services);
    await expect(app.dispatch(click())).rejects.toMatchObject({ _tag: 'TaskWriteError' });
    await app.dispatch(click());
    expect(text).toContain('- [x] Ship');
});

const moveText = '---\ntags: []\n---\n- [ ] Ship #todo #work\n  - [ ] Pack\n- [ ] Alpha #doing';
const movePath = 'Move.md';
const parseOptions = {
    parseYaml: (yaml: string) => ({ tags: yaml === 'tags: [todo]' ? ['todo'] : [] }),
};

function moveSettings() {
    const config = defaultSettings();
    const defaults = config.globalSettings.defaultColumnNames;
    const first = newBoard('moves', 'Moves', 'empty', defaults);
    first.columns.push(
        { kind: 'namedTag', tag: 'todo', name: 'Todo', collapsed: false },
        { kind: 'namedTag', tag: 'doing', name: 'Doing', collapsed: false },
        { kind: 'untagged', name: 'Untagged', collapsed: false },
    );
    const second = newBoard('work', 'Work', 'empty', defaults);
    second.columns.push(
        { kind: 'namedTag', tag: 'work', name: 'Work', collapsed: false },
        { kind: 'namedTag', tag: 'doing', name: 'In progress', collapsed: false },
    );
    config.boardConfigs.push(first, second);
    return config;
}

function moveRequest(board: Board | undefined, today: string, text = moveText, to = 1): Input {
    const [task] = parseTasks(movePath, text, parseOptions);
    assert(board && task);
    const plan = planCardMove({ board, from: 0, to, today }, task);
    assert(plan.type === 'Ready' || plan.type === 'NeedsConfirmation');
    const edit =
        plan.type === 'NeedsConfirmation' ? { ...plan.edit, approvedRemovals: plan.removals } : plan.edit;
    return { type: 'TaskEditRequested', task, edit };
}

async function moveRuntime(text = moveText) {
    const services = testServices();
    const settings = moveSettings();
    vi.mocked(services.settings.load).mockResolvedValue(encodeSettings(settings));
    const note = { text };
    services.notes.paths = () => [movePath];
    services.notes.read = vi.fn(async () => note.text);
    services.notes.options = () => parseOptions;
    vi.mocked(services.writer.process).mockImplementation(async (_path, transform) => {
        note.text = transform(note.text);
        return note.text;
    });
    const app = createRuntime(services);
    await app.start();
    await app.dispatch({ type: 'LayoutReady', hasViews: true });
    await app.waitForScan();
    const [board] = app.model.settings.boardConfigs;
    return { app, services, note, board };
}

test('update checks the board snapshot and reserves the parent line for one move write', () => {
    const model = { ...initialModel('2026-03-26'), settings: moveSettings() };
    const [board] = model.settings.boardConfigs;
    assert(board);
    const msg = moveRequest(structuredClone(board), model.today);
    const [pending, ...commands] = update(model, msg);
    expect(commands).toHaveLength(1);
    expect(commands[0]).toMatchObject({ type: 'WriteTask', target: { path: movePath, line: 3 } });
    expect(isPending(pending, movePath, 3)).toBe(true);
    expect(update(pending, msg)[1]).toMatchObject({ type: 'Reject', error: { _tag: 'EditInProgress' } });

    const changed = structuredClone(model);
    const target = changed.settings.boardConfigs[0]?.columns[1];
    assert(target?.kind === 'namedTag');
    target.tag = 'current';
    expect(update(changed, msg)).toEqual([changed, { type: 'Reject', error: staleCardMove }]);
});

test.each([
    ['new parent tag', moveText.replace('#todo #work', '#todo #work #urgent'), 'StaleTask', 2],
    ['new property tag', moveText.replace('tags: []', 'tags: [todo]'), 'StaleCardMove', 1],
    ['new source tag on child', moveText.replace('Pack', 'Pack #todo'), 'StaleCardMove', 1],
    ['completed matching child', moveText.replace('[ ] Pack', '[x] Pack #doing'), 'StaleCardMove', 1],
] as const)(
    'rejects a stale move with a %s without changing current Markdown',
    async (_title, current, tag, to) => {
        const { app, services, note, board } = await moveRuntime();
        try {
            const request = moveRequest(board, app.model.today, moveText, to);
            note.text = current;
            await expect(app.dispatch(request)).rejects.toMatchObject({ _tag: tag });
            expect(services.writer.process).toHaveBeenCalledOnce();
            expect(note.text).toBe(current);
        } finally {
            await app.dispose();
        }
    },
);

test('a delayed failed move rejects duplicates, refreshes the note, and accepts a retry', async () => {
    const { app, services, note, board } = await moveRuntime();
    const gate = deferred<void>();
    try {
        vi.mocked(services.writer.process).mockImplementationOnce(async () => {
            await gate.promise;
            throw new Error('disk full');
        });
        const request = moveRequest(board, app.model.today);
        const first = app.dispatch(request);
        const failed = expect(first).rejects.toMatchObject({ _tag: 'TaskWriteError' });
        await expect(app.dispatch(request)).rejects.toMatchObject({ _tag: 'EditInProgress' });
        expect(services.writer.process).toHaveBeenCalledOnce();
        gate.resolve();
        await failed;
        expect(services.notes.read).toHaveBeenCalledTimes(2);
        expect(note.text).toBe(moveText);
        await app.dispatch(request);
        expect(note.text).toBe(moveText.replace('#todo', '#doing'));
    } finally {
        gate.resolve();
        await app.dispose();
    }
});

test('a queued move callback cannot edit the note after unload', async () => {
    const { app, services, note, board } = await moveRuntime();
    const gate = deferred<void>();
    let queued: Promise<string> | undefined;
    vi.mocked(services.writer.process).mockImplementation((_path, transform) => {
        queued = gate.promise.then(() => {
            note.text = transform(note.text);
            return note.text;
        });
        return queued;
    });
    const outcome = app.dispatch(moveRequest(board, app.model.today)).then(
        () => 'saved',
        () => 'cancelled',
    );
    await app.dispose();
    expect(await outcome).toBe('cancelled');
    gate.resolve();
    await expect(queued).rejects.toBeDefined();
    expect(note.text).toBe(moveText);
});

test('a move round-trips the note once and updates both boards in automatic order', async () => {
    const { app, services, note, board } = await moveRuntime();
    try {
        await app.dispatch(moveRequest(board, app.model.today));
        expect(services.writer.process).toHaveBeenCalledOnce();
        expect(services.settings.save).not.toHaveBeenCalled();
        expect(note.text).toBe(moveText.replace('#todo', '#doing'));
        const tasks = [...indexedTasks(app.model.index)];
        expect(tasks).toEqual(parseTasks(movePath, note.text, parseOptions));
        const columns = app.model.settings.boardConfigs.map((config) =>
            Object.fromEntries(
                buildBoard(config, tasks, app.model.today).map(({ column, tasks }) => [
                    column.name,
                    tasks.map((task) => task.title),
                ]),
            ),
        );
        expect(columns).toEqual([
            { Todo: [], Doing: ['Alpha', 'Ship'], Untagged: [] },
            { Work: ['Ship'], 'In progress': ['Alpha', 'Ship'] },
        ]);
    } finally {
        await app.dispose();
    }
});
