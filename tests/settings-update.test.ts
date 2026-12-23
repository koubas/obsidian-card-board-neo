import { assert, describe, expect, test, vi } from 'vitest';
import { initialModel, type Input, update } from '../src/model';
import { createRuntime } from '../src/runtime';
import { defaultSettings, newBoard } from '../src/settings';
import { changeSettings, type SettingsChange } from '../src/settings-change';
import { encodeSettings } from '../src/settings-file';
import { deferred, testServices } from './services';

const load = { type: 'SettingsRequested' } as const;
const request = (change: SettingsChange): Input => ({ type: 'SettingsChangeRequested', change });
const create = (id: string) => request({ type: 'CreateBoard', id, name: id, preset: 'date' });

describe('settings update', () => {
    test('only publishes the proposed settings on a successful result message', () => {
        const [ready] = update(initialModel('2026-03-26'), {
            type: 'SettingsLoaded',
            settings: defaultSettings(),
        });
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
    test('previews valid imports for confirmation without touching local settings on a failed read', async () => {
        const services = testServices();
        const app = createRuntime(services);
        await app.dispatch(load);
        await app.dispatch(create('keep'));
        const original = vi.mocked(services.settings.original);
        original
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce('not json')
            .mockResolvedValueOnce('{"version":"1.0.0","data":{}}')
            .mockResolvedValueOnce(JSON.stringify(encodeSettings(defaultSettings())));
        const requestImport = () => app.dispatch({ type: 'ImportRequested' });
        for (const _tag of ['MissingSettings', 'InvalidSettings', 'UnsupportedVersion']) {
            await expect(requestImport()).rejects.toMatchObject({ _tag });
        }
        expect(services.confirmImport).not.toHaveBeenCalled();
        await requestImport();
        expect(services.confirmImport).toHaveBeenCalledExactlyOnceWith(defaultSettings());
        expect(app.model.storage).toBe('ready');
        expect(app.model.settings.boardConfigs[0]?.id).toBe('keep');
        expect(services.settings.backup).not.toHaveBeenCalled();
        expect(services.settings.save).toHaveBeenCalledOnce();
        await app.dispose();
    });

    test('calculates the second edit from the first confirmed write, even on a slow disk', async () => {
        const services = testServices();
        const disk = vi.mocked(services.settings.save);
        const gate = deferred<void>();
        disk.mockReturnValueOnce(gate.promise);
        const app = createRuntime(services);
        await app.dispatch(load);
        const first = app.dispatch(create('one'));
        const second = app.dispatch(create('two'));
        expect(disk).toHaveBeenCalledTimes(1);
        expect(app.model.settings.boardConfigs).toHaveLength(0);
        gate.resolve();
        await Promise.all([first, second]);
        expect(disk).toHaveBeenCalledTimes(2);
        expect(disk.mock.calls[1]?.[0].data.boardConfigs.map((board) => board.id)).toEqual(['one', 'two']);
        expect(app.model.settings.boardConfigs.map((board) => board.id)).toEqual(['one', 'two']);
    });

    test('captures the submitted dialog values while waiting for the active write', async () => {
        const services = testServices();
        const gate = deferred<void>();
        vi.mocked(services.settings.save).mockReturnValueOnce(gate.promise);
        const app = createRuntime(services);
        await app.dispatch(load);
        const before = app.model.settings.globalSettings;
        const draft = structuredClone(before);
        draft.firstDayOfWeek = 'Mon';
        const first = app.dispatch(create('one'));
        const second = app.dispatch(request({ type: 'SaveGlobalSettings', before, settings: draft }));
        draft.firstDayOfWeek = 'Thu';
        gate.resolve();
        await Promise.all([first, second]);
        expect(app.model.settings.globalSettings.firstDayOfWeek).toBe('Mon');
        expect(app.model.settings.boardConfigs[0]?.id).toBe('one');
        expect(before.firstDayOfWeek).toBe('FromLocale');
        await app.dispose();
    });

    test('unblocks the queue after a failed write and skips an unrelated path rename', async () => {
        const services = testServices();
        const disk = vi.mocked(services.settings.save);
        disk.mockRejectedValueOnce(new Error('disk full'));
        const app = createRuntime(services);
        const send = app.dispatch;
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
        const send = app.dispatch;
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
        await expect(app.dispatch(load)).rejects.toMatchObject({ _tag: 'BackupError' });
        await expect(app.dispatch(create('unsafe'))).rejects.toMatchObject({
            _tag: 'SettingsConflict',
        });
        expect(services.settings.save).not.toHaveBeenCalled();
    });

    test('blocks overwrites after an unreadable or unsupported external change until a valid reload', async () => {
        const services = testServices();
        const app = createRuntime(services);
        const send = app.dispatch;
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
        const send = app.dispatch;
        await send(load);
        expect(services.settings.backup).toHaveBeenCalledWith(legacy, expect.any(Number));
        expect(services.showBackup).toHaveBeenCalledWith('data.backup-123.json');
        expect(services.settings.save).not.toHaveBeenCalled();
        await send(create('original'));
        const before = app.model.settings;
        vi.mocked(services.settings.backup).mockRejectedValueOnce(new Error('read only'));
        const replace = request({ type: 'ImportSettings', settings: defaultSettings() });
        await expect(send(replace)).rejects.toMatchObject({ _tag: 'BackupError' });
        expect(services.settings.save).toHaveBeenCalledTimes(1);
        expect(app.model.settings).toBe(before);
        await send(replace);
        expect(services.settings.backup).toHaveBeenLastCalledWith(encodeSettings(before), expect.any(Number));
        expect(services.settings.save).toHaveBeenLastCalledWith(encodeSettings(defaultSettings()));
        expect(app.model.settings).toEqual(defaultSettings());
    });
});
