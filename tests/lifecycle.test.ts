import { expect, onTestFinished, test, vi } from 'vitest';
import { initialModel, update } from '../src/model';
import { createRuntime } from '../src/runtime';
import { testServices } from './services';

test('restored and newly opened views start one shared scan after layout initialization', async () => {
    for (const restored of [true, false]) {
        const services = testServices();
        services.notes.paths = vi.fn(() => ['Tasks.md']);
        const app = createRuntime(services);
        onTestFinished(app.dispose);
        await app.start();
        if (restored) await app.dispatch({ type: 'ViewOpened' });
        expect(services.notes.paths).not.toHaveBeenCalled();
        await app.dispatch({ type: 'LayoutReady', hasViews: restored });
        expect(services.notes.paths).toHaveBeenCalledTimes(restored ? 1 : 0);
        await app.dispatch({ type: 'ViewOpened' });
        await app.dispatch({ type: 'ViewOpened' });
        await app.waitForScan();
        expect(services.notes.paths).toHaveBeenCalledOnce();
        expect(app.model.index.scan.type).toBe('ready');
    }
});

test('the calendar day is an input to update and changing it redraws without rescanning', () => {
    const state = initialModel('2026-03-26');
    expect(update(state, { type: 'DayChecked', today: state.today })).toEqual([state]);
    expect(update(state, { type: 'DayChecked', today: '2026-03-27' })).toEqual([
        { ...state, today: '2026-03-27' },
        { type: 'Redraw' },
    ]);
});

test('a failed settings tab refresh preserves the saved board across subsequent writes', async () => {
    const services = testServices();
    const app = createRuntime(services);
    onTestFinished(app.dispose);
    await app.start();
    const error = new Error('View already closed');
    vi.mocked(services.syncSettings).mockImplementationOnce(() => {
        throw error;
    });
    const first = await app.createBoard('Dates', 'date');
    expect(services.report).toHaveBeenCalledWith(error);
    expect(app.model.storage).toBe('ready');
    expect(app.model.settings.boardConfigs[0]?.id).toBe(first);
    const second = await app.createBoard('Tags', 'tag');
    const saved = vi.mocked(services.settings.save).mock.calls.at(-1)?.[0];
    expect(app.model.settings.boardConfigs.map((board) => board.id)).toEqual([first, second]);
    expect(saved?.data.boardConfigs.map((board) => board.id)).toEqual([first, second]);
});

test('navigation failures reach the caller and leave the saved board available', async () => {
    const services = testServices();
    const app = createRuntime(services);
    onTestFinished(app.dispose);
    await app.start();
    const boardId = await app.createBoard('Dates', 'date');
    const before = structuredClone(app.model);
    vi.mocked(services.navigate).mockRejectedValueOnce(new Error('Note disappeared'));
    await expect(app.dispatch({ type: 'SourceRequested', path: 'Tasks.md', line: 12 })).rejects.toMatchObject(
        {
            _tag: 'NavigationError',
            message: 'Note disappeared',
        },
    );
    expect(app.model).toEqual(before);
    await app.dispatch({ type: 'BoardsRequested', boardId });
    expect(vi.mocked(services.navigate).mock.calls.at(-1)?.[0]).toEqual({ type: 'BoardsRequested', boardId });
});
