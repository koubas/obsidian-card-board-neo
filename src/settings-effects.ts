import * as Effect from 'effect/Effect';
import type { StorageError } from './model';
import { defaultSettings, type Settings } from './settings';
import { decodeSettings, encodeSettings, settingsVersion } from './settings-file';

export interface SettingsStore {
    load: () => Promise<unknown>;
    save: (data: ReturnType<typeof encodeSettings>) => Promise<void>;
    backup: (raw: unknown) => Promise<void>;
}

function backupSettings(store: SettingsStore, raw: unknown) {
    return Effect.tryPromise({
        try: () => store.backup(raw),
        catch: (cause): StorageError => ({
            _tag: 'BackupError',
            message: 'Could not back up settings.',
            cause,
        }),
    });
}

export const loadSettings = Effect.fnUntraced(function* (store: SettingsStore) {
    const raw = yield* Effect.tryPromise({
        try: () => store.load(),
        catch: (cause): StorageError => ({
            _tag: 'ReadSettingsError',
            message: 'Could not read settings.',
            cause,
        }),
    });
    if (raw == null) return defaultSettings();
    const result = decodeSettings(raw);
    if (!result.ok) return yield* Effect.fail(result.error);
    if (result.version !== settingsVersion) yield* backupSettings(store, raw);
    return result.settings;
});

export const saveSettings = Effect.fnUntraced(function* (
    store: SettingsStore,
    settings: Settings,
    backup?: Settings,
) {
    if (backup) yield* backupSettings(store, encodeSettings(backup));
    yield* Effect.tryPromise({
        try: () => store.save(encodeSettings(settings)),
        catch: (cause): StorageError => ({
            _tag: 'WriteSettingsError',
            message: 'Could not save settings.',
            cause,
        }),
    });
});
