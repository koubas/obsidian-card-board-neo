import * as Effect from 'effect/Effect';
import { assert, expect, test, vi } from 'vitest';
import { staleTask } from '../src/edits';
import { parseTasks } from '../src/markdown';
import { initialModel, isPending, type Msg, update } from '../src/model';
import { createRuntime } from '../src/runtime';
import { deferred, testServices } from './services';

const original = '# Work\r\n- [ ] Ship 📅 2026-03-26 ^ship\r\nNext line';

function click(): Msg {
    const [task] = parseTasks('A.md', original);
    assert(task);
    return { type: 'TaskEditRequested', task, edit: { type: 'toggle', line: task.line } };
}

test('a checkbox click describes a single write; success and conflict both clear the pending line', () => {
    const initial = initialModel();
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
    const first = Effect.runPromise(app.dispatch(click()));
    await expect(Effect.runPromise(app.dispatch(click()))).rejects.toMatchObject({ _tag: 'EditInProgress' });
    expect(services.writer.process).toHaveBeenCalledOnce();
    gate.resolve();
    await first;
    expect(text).toMatch(/^# Work\r\n- \[x\] Ship 📅 2026-03-26 @completed\([^)]+\) \^ship\r\nNext line$/);
    expect(app.model.pendingEdits).toEqual([]);
});

test('stale, missing, and unwritable notes are distinct errors; a retry uses the current note', async () => {
    const services = testServices();
    const disk = vi.mocked(services.writer.process);
    let text = original.replace('Ship', 'Review');
    const edit = async (_path: string, transform: (markdown: string) => string) => {
        text = transform(text);
        return text;
    };
    disk.mockImplementationOnce(edit)
        .mockResolvedValueOnce(null)
        .mockRejectedValueOnce(new Error('disk full'))
        .mockImplementation(edit);
    const app = createRuntime(services);
    for (const _tag of ['StaleTask', 'MissingNote', 'TaskWriteError']) {
        await expect(Effect.runPromise(app.dispatch(click()))).rejects.toMatchObject({ _tag });
        expect(text).toBe(original.replace('Ship', 'Review'));
        expect(app.model.pendingEdits).toEqual([]);
    }
    text = original;
    await Effect.runPromise(app.dispatch(click()));
    expect(text).toContain('- [x] Ship');
});
