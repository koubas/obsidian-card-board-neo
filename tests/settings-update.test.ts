import * as Effect from 'effect/Effect';
import { assert, describe, expect, test, vi } from 'vitest';
import { initialModel, type Msg, update } from '../src/model';
import { createRuntime } from '../src/runtime';
import { defaultSettings, newBoard } from '../src/settings';
import { changeSettings, type SettingsChange } from '../src/settings-change';
import { encodeSettings } from '../src/settings-file';
import { deferred, testServices } from './services';

const load = { type: 'SettingsRequested' } as const;
const request = (change: SettingsChange): Msg => ({ type: 'SettingsChangeRequested', change });
const create = (id: string) => request({ type: 'CreateBoard', id, name: id, preset: 'date' });

describe('settings update', () => {
    test('only publishes the proposed settings on a successful result message', () => {
        const [ready] = update(initialModel(), { type: 'SettingsLoaded', settings: defaultSettings() });
        const [saving, command] = update(ready, create('work'));
        assert(command?.type === 'SaveSettings');
        expect(saving.storage).toBe('saving');
        expect(saving.settings).toBe(ready.settings);
        expect(ready.settings.boardConfigs).toEqual([]);
        const [saved] = update(saving, { type: 'SettingsSaved', settings: command.settings });
        expect(saved.settings.boardConfigs[0]?.id).toBe('work');
        const [failed, rejection] = update(saving, {
            type: 'SettingsSaveFailed',
            error: { _tag: 'WriteSettingsError', message: 'Disk full', cause: null },
        });
        expect(failed).toEqual(ready);
        expect(rejection?.type).toBe('Reject');
    });

    test('refuses to mutate a different board or column after a concurrent edit', () => {
        const current = defaultSettings();
        const board = newBoard('work', 'Work', 'date', current.globalSettings.defaultColumnNames);
        current.boardConfigs.push(board);
        const before = structuredClone(current);
        const renamed = { ...board, name: 'New' };
        const result = changeSettings(current, { type: 'SaveBoard', before: board, board: renamed });
        assert(result.ok);
        expect(current).toEqual(before);
        expect(changeSettings(result.settings, { type: 'DeleteBoard', before: board })).toMatchObject({
            ok: false,
            error: { _tag: 'SettingsConflict' },
        });
        expect(
            changeSettings(current, { type: 'ToggleColumn', boardId: 'work', index: 0, name: 'Today' }).ok,
        ).toBe(false);
        expect(
            changeSettings(current, {
                type: 'MoveColumn',
                boardId: 'work',
                before: board.columns,
                from: 0,
                to: 99,
            }).ok,
        ).toBe(false);
        expect(
            changeSettings(current, { type: 'CreateBoard', id: 'b', name: ' work ', preset: 'tag' }).ok,
        ).toBe(false);
    });
});

describe('settings commands', () => {
    test('calculates the second edit from the first confirmed write, even on a slow disk', async () => {
        const services = testServices();
        const disk = vi.mocked(services.settings.save);
        const gate = deferred<void>();
        disk.mockReturnValueOnce(gate.promise);
        const app = createRuntime(services);
        await Effect.runPromise(app.dispatch(load));
        const first = Effect.runPromise(app.dispatch(create('one')));
        const second = Effect.runPromise(app.dispatch(create('two')));
        expect(disk).toHaveBeenCalledTimes(1);
        expect(app.model.settings.boardConfigs).toHaveLength(0);
        gate.resolve();
        await Promise.all([first, second]);
        expect(disk).toHaveBeenCalledTimes(2);
        expect(disk.mock.calls[1]?.[0].data.boardConfigs.map((board) => board.id)).toEqual(['one', 'two']);
        expect(app.model.settings.boardConfigs.map((board) => board.id)).toEqual(['one', 'two']);
    });

    test('unblocks the queue after a failed write and skips an unrelated path rename', async () => {
        const services = testServices();
        const disk = vi.mocked(services.settings.save);
        disk.mockRejectedValueOnce(new Error('disk full'));
        const app = createRuntime(services);
        const send = (msg: Msg) => Effect.runPromise(app.dispatch(msg));
        await send(load);
        const first = send(create('one'));
        const second = send(create('two'));
        await expect(first).rejects.toMatchObject({ _tag: 'WriteSettingsError' });
        await second;
        await send(request({ type: 'RenamePath', from: 'Old', to: 'New' }));
        expect(disk).toHaveBeenCalledTimes(2);
        expect(app.model.settings.boardConfigs.map((board) => board.id)).toEqual(['two']);
    });

    test('two quick collapse clicks each toggle the last saved value', async () => {
        const services = testServices();
        const app = createRuntime(services);
        const send = (msg: Msg) => Effect.runPromise(app.dispatch(msg));
        await send(load);
        await send(create('work'));
        const toggle = request({ type: 'ToggleColumn', boardId: 'work', index: 1, name: 'Today' });
        await Promise.all([send(toggle), send(toggle)]);
        const writes = vi.mocked(services.settings.save).mock.calls;
        expect(writes.map(([file]) => file.data.boardConfigs[0]?.columns[1]?.data.collapsed)).toEqual([
            false,
            true,
            false,
        ]);
    });

    test('a failed backup during migration protects the original file from later writes', async () => {
        const services = testServices();
        vi.mocked(services.settings.load).mockResolvedValue({ version: '0.1.0', data: { boardConfigs: [] } });
        vi.mocked(services.settings.backup).mockRejectedValue(new Error('read only'));
        const app = createRuntime(services);
        await expect(Effect.runPromise(app.dispatch(load))).rejects.toMatchObject({ _tag: 'BackupError' });
        await expect(Effect.runPromise(app.dispatch(create('unsafe')))).rejects.toMatchObject({
            _tag: 'SettingsConflict',
        });
        expect(services.settings.save).not.toHaveBeenCalled();
    });

    test('blocks overwrites after an unreadable or unsupported external change until a valid reload', async () => {
        const services = testServices();
        const app = createRuntime(services);
        const send = (msg: Msg) => Effect.runPromise(app.dispatch(msg));
        await send(load);
        await send(create('safe'));
        vi.mocked(services.settings.load)
            .mockResolvedValueOnce({ version: '0.14.0', data: {} })
            .mockRejectedValueOnce(new Error('denied'));
        await expect(send(load)).rejects.toMatchObject({ _tag: 'UnsupportedVersion' });
        expect(app.model.settings.boardConfigs[0]?.id).toBe('safe');
        await expect(send(create('lost'))).rejects.toMatchObject({ _tag: 'SettingsConflict' });
        await expect(send(load)).rejects.toMatchObject({ _tag: 'ReadSettingsError' });
        await expect(send(create('lost'))).rejects.toMatchObject({ _tag: 'SettingsConflict' });
        expect(services.settings.save).toHaveBeenCalledTimes(1);
        expect(services.settings.backup).not.toHaveBeenCalled();
        await send(load);
        expect(app.model.storage).toBe('ready');
    });

    test('backs up the original legacy payload on load and the last confirmed settings before import', async () => {
        const services = testServices();
        const legacy = { version: '0.1.0', data: { boardConfigs: [] } };
        vi.mocked(services.settings.load).mockResolvedValueOnce(legacy);
        const app = createRuntime(services);
        const send = (msg: Msg) => Effect.runPromise(app.dispatch(msg));
        await send(load);
        expect(services.settings.backup).toHaveBeenCalledWith(legacy);
        expect(services.settings.save).not.toHaveBeenCalled();
        await send(create('original'));
        const before = app.model.settings;
        vi.mocked(services.settings.backup).mockRejectedValueOnce(new Error('read only'));
        const replace = request({ type: 'ImportSettings', settings: defaultSettings() });
        await expect(send(replace)).rejects.toMatchObject({ _tag: 'BackupError' });
        expect(services.settings.save).toHaveBeenCalledTimes(1);
        expect(app.model.settings).toBe(before);
        await send(replace);
        expect(services.settings.backup).toHaveBeenLastCalledWith(encodeSettings(before));
        expect(services.settings.save).toHaveBeenLastCalledWith(encodeSettings(defaultSettings()));
        expect(app.model.settings).toEqual(defaultSettings());
    });
});
