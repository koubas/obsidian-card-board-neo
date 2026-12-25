import { assert, expect, onTestFinished, test, vi } from 'vitest';
import { buildBoard } from '../src/board';
import { createRuntime } from '../src/runtime';
import { defaultSettings, newBoard } from '../src/settings';
import { encodeSettings } from '../src/settings-file';
import { indexedTasks } from '../src/task-index';
import { deferred, testServices } from './services';

async function setup() {
    const contents = new Map([
        ['A.md', '- [ ] One'],
        ['B.md', '- [ ] Two'],
        ['C.txt', '- [ ] Three'],
    ]);
    const settings = defaultSettings();
    settings.globalSettings.filters = [{ tag: 'fileFilter', data: 'B.md' }];
    const services = testServices();
    services.settings.load = () => Promise.resolve(encodeSettings(settings));
    const read = vi.fn((path: string) => Promise.resolve(contents.get(path) ?? null));
    services.notes.paths = () => [...contents.keys()];
    services.notes.read = read;
    const app = createRuntime(services);
    onTestFinished(app.dispose);
    await app.dispatch({ type: 'SettingsRequested' });
    const scan = async (force = false) => {
        await app.dispatch({ type: 'ScanRequested', force });
        await app.waitForScan();
    };
    const change = (path: string) => app.dispatch({ type: 'FileChanged', path });
    const remove = (path: string) => app.dispatch({ type: 'FileDeleted', path });
    const titles = () => [...indexedTasks(app.model.index)].map((task) => task.title);
    return { app, contents, services, read, scan, change, remove, titles };
}

test('indexes allowed Markdown on demand and rescans when saved exclusions change', async () => {
    const { app, contents, read, scan, change, remove, titles } = await setup();
    await change('A.md');
    expect(read).not.toHaveBeenCalled();
    await scan();
    await scan();
    expect(read).toHaveBeenCalledExactlyOnceWith('A.md');
    expect(titles()).toEqual(['One']);
    const previous = app.model.index;
    contents.set('A.md', '- [x] New title');
    await change('A.md');
    expect(titles()).toEqual(['New title']);
    expect([...indexedTasks(previous)][0]?.title).toBe('One');
    contents.set('A.md', 'No tasks');
    await change('A.md');
    expect(titles()).toEqual([]);
    const before = app.model.settings.globalSettings;
    await app.dispatch({
        type: 'SettingsChangeRequested',
        change: {
            type: 'SaveGlobalSettings',
            before,
            settings: { ...before, filters: [] },
        },
    });
    await app.waitForScan();
    expect(titles()).toEqual(['Two']);
    await remove('B.md');
    expect(titles()).toEqual([]);
});

test('a late read cannot overwrite a more recent edit or undo deletion', async () => {
    const { read, scan, change, remove, titles } = await setup();
    await scan();
    const pending = deferred<string>();
    read.mockReturnValueOnce(pending.promise).mockReturnValueOnce(pending.promise);
    const older = change('A.md');
    const removed = change('Deleted.md');
    await remove('Deleted.md');
    await change('A.md');
    pending.resolve('- [ ] Obsolete');
    await Promise.all([older, removed]);
    expect(titles()).toEqual(['One']);
});

test('skips irrelevant notes and avoids redrawing for unrelated text outside the card', async () => {
    const { app, services, contents, scan, change, titles } = await setup();
    services.notes.options = vi.fn(() => ({}));
    for (let i = 0; i < 300; i++) contents.set(`Notes/${i}.md`, i % 2 ? `- [ ] Task ${i}` : 'No tasks');
    await scan();
    expect(titles()).toHaveLength(151);
    expect(services.notes.options).toHaveBeenCalledTimes(151);
    await app.waitForRedraw();
    vi.mocked(services.redraw).mockClear();
    contents.set('A.md', '- [ ] One\n\nSome new text');
    await change('A.md');
    await app.waitForRedraw();
    expect(services.redraw).not.toHaveBeenCalled();
    contents.set('A.md', 'New heading\n- [ ] One');
    await change('A.md');
    await app.waitForRedraw();
    expect(services.redraw).toHaveBeenCalledOnce();
});

test('a rename moves filters and refreshes the new file even when saving the next rename fails', async () => {
    const { app, services, scan, contents, titles } = await setup();
    await scan();
    contents.delete('B.md');
    contents.set('Moved.md', '- [ ] Moved');
    await app.dispatch({ type: 'PathRenamed', from: 'B.md', to: 'Moved.md', folder: false });
    await app.waitForScan();
    expect(app.model.settings.globalSettings.filters[0]?.data).toBe('Moved.md');
    expect(titles()).toEqual(['One']);
    vi.mocked(services.settings.save).mockRejectedValueOnce(new Error('disk full'));
    contents.delete('Moved.md');
    contents.set('New.md', '- [ ] New');
    await expect(
        app.dispatch({ type: 'PathRenamed', from: 'Moved.md', to: 'New.md', folder: false }),
    ).rejects.toMatchObject({ _tag: 'WriteSettingsError' });
    expect(app.model.settings.globalSettings.filters[0]?.data).toBe('Moved.md');
    expect(titles()).toEqual(['One', 'New']);
});

test('a full scan preserves events that arrive while it is reading the vault', async () => {
    const { app, read, contents, change, remove, titles } = await setup();
    contents.set('D.md', '- [ ] Delete');
    const slow = deferred<string>();
    read.mockReturnValueOnce(slow.promise);
    await app.dispatch({ type: 'ScanRequested' });
    expect(app.model.index.scan.type).toBe('loading');
    contents.set('A.md', '- [ ] New');
    await change('A.md');
    await remove('D.md');
    const newer = deferred<string>();
    read.mockReturnValueOnce(newer.promise);
    const pending = change('New.md');
    slow.resolve('- [ ] Old');
    await app.waitForScan();
    expect(titles()).toEqual(['New']);
    newer.resolve('- [ ] Created');
    await pending;
    expect(titles()).toEqual(['New', 'Created']);
});

test('a rescan supersedes pending work and unload prevents late updates', async () => {
    const { app, contents, read, scan, services, titles } = await setup();
    const pending = deferred<string>();
    read.mockReturnValueOnce(pending.promise);
    await app.dispatch({ type: 'ScanRequested' });
    contents.set('A.md', '- [ ] Replacement');
    await scan(true);
    expect(titles()).toEqual(['Replacement']);
    read.mockReturnValueOnce(pending.promise);
    await app.dispatch({ type: 'ScanRequested', force: true });
    await app.dispose();
    vi.mocked(services.redraw).mockClear();
    pending.resolve('- [ ] Late');
    await pending.promise;
    expect(services.redraw).not.toHaveBeenCalled();
    expect(app.model.index.scan.type).toBe('idle');
    expect(titles()).toEqual([]);
});

test('isolates read failures, recovers on change and lets the user retry a failed listing', async () => {
    const { app, contents, read, services, scan, change, titles } = await setup();
    contents.set('D.md', '- [ ] Four');
    read.mockRejectedValueOnce(new Error('Unavailable note'));
    await scan();
    expect(titles()).toEqual(['Four']);
    expect(app.model.index.errors.get('A.md')?._tag).toBe('NoteReadError');
    await change('A.md');
    expect(app.model.index.errors.size).toBe(0);
    expect(titles()).toEqual(['Four', 'One']);
    const paths = services.notes.paths;
    services.notes.paths = () => {
        throw new Error('Vault unavailable');
    };
    await scan(true);
    expect(app.model.index.scan).toMatchObject({ type: 'failed', error: { _tag: 'ScanError' } });
    services.notes.paths = paths;
    await scan(true);
    expect(app.model.index.scan.type).toBe('ready');
    expect(titles()).toEqual(['One', 'Four']);
});

test('one click updates the note and board; a stale click refreshes from disk without overwriting it', async () => {
    const { app, services, contents, scan, titles } = await setup();
    services.writer.process = async (path, transform) => {
        const markdown = contents.get(path);
        if (markdown === undefined) return null;
        const next = transform(markdown);
        contents.set(path, next);
        return next;
    };
    await scan();
    const [task] = indexedTasks(app.model.index);
    assert(task);
    const msg = { type: 'TaskEditRequested', task, edit: { type: 'toggle', line: 0 } } as const;
    await app.dispatch(msg);
    expect(contents.get('A.md')).toContain('- [x] One');
    const board = newBoard('date', 'Dates', 'date', app.model.settings.globalSettings.defaultColumnNames);
    const lanes = buildBoard(board, indexedTasks(app.model.index), '2026-03-26');
    expect(lanes.find((lane) => lane.column.kind === 'completed')?.tasks[0]?.title).toBe('One');
    contents.set('A.md', '- [ ] Edited elsewhere');
    await expect(app.dispatch(msg)).rejects.toMatchObject({ _tag: 'StaleTask' });
    expect(contents.get('A.md')).toBe('- [ ] Edited elsewhere');
    expect(titles()).toEqual(['Edited elsewhere']);
    contents.delete('A.md');
    await expect(app.dispatch(msg)).rejects.toMatchObject({ _tag: 'MissingNote' });
    expect(titles()).toEqual([]);
    expect(app.model.pendingEdits).toEqual([]);
});
