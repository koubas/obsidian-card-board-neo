import { assert, expect, test, vi } from 'vitest';
import { staleTask } from '../src/edits';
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
        await expect(app.dispatch(click())).rejects.toMatchObject({ _tag });
        expect(text).toBe(original.replace('Ship', 'Review'));
        expect(app.model.pendingEdits).toEqual([]);
    }
    text = original;
    await app.dispatch(click());
    expect(text).toContain('- [x] Ship');
});
