import { assert, expect, test, vi } from 'vitest';
import * as Effect from 'effect/Effect';
import { findCurrentTask, staleTask } from '../src/edits';
import { readNote } from '../src/index-effects';
import { parseTasks } from '../src/markdown';
import { initialModel, type Input, isPending, update } from '../src/model';
import { createRuntime } from '../src/runtime';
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
