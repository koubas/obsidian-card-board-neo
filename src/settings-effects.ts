import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';
import type { StorageError } from './model';
import { defaultSettings, type Settings } from './settings';
import { type DecodeError, decodeSettings, encodeSettings, settingsVersion } from './settings-file';

export interface SettingsStore {
    load: () => Promise<unknown>;
    save: (data: ReturnType<typeof encodeSettings>) => Promise<void>;
    backup: (raw: unknown, timestamp: number) => Promise<string>;
    original: () => Promise<string | null>;
}

const backupSettings = Effect.fnUntraced(function* (store: SettingsStore, raw: unknown) {
    const now = yield* Clock.currentTimeMillis;
    return yield* Effect.tryPromise({
        try: () => store.backup(raw, now),
        catch: (cause): StorageError => ({
            _tag: 'BackupError',
            message: 'Could not back up settings.',
            cause,
        }),
    });
});

export const loadSettings = Effect.fnUntraced(function* (store: SettingsStore) {
    const raw = yield* Effect.tryPromise({
        try: () => store.load(),
        catch: (cause): StorageError => ({
            _tag: 'ReadSettingsError',
            message: 'Could not read data.json. Check the file before saving settings.',
            cause,
        }),
    });
    if (raw == null) return { settings: defaultSettings() };
    const result = decodeSettings(raw);
    if (!result.ok) return yield* Effect.fail(result.error);
    const backupPath = result.version === settingsVersion ? undefined : yield* backupSettings(store, raw);
    return { settings: result.settings, backupPath };
});

export const saveSettings = Effect.fnUntraced(function* (
    store: SettingsStore,
    settings: Settings,
    backup?: Settings,
) {
    const backupPath = backup ? yield* backupSettings(store, encodeSettings(backup)) : undefined;
    yield* Effect.tryPromise({
        try: () => store.save(encodeSettings(settings)),
        catch: (cause): StorageError => ({
            _tag: 'WriteSettingsError',
            message: 'Could not save settings.',
            cause,
        }),
    });
    return backupPath;
});

const parseJson = Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown));

export const readOriginal = Effect.fnUntraced(function* (store: SettingsStore) {
    const text = yield* Effect.tryPromise({
        try: store.original,
        catch: (cause): StorageError => ({
            _tag: 'ReadSettingsError',
            message: 'Could not read CardBoard settings.',
            cause,
        }),
    });
    if (text === null) {
        return yield* Effect.fail({
            _tag: 'MissingSettings',
            message: 'No CardBoard configuration found in this vault.',
        } as const);
    }
    const raw = yield* parseJson(text).pipe(
        Effect.mapError(
            (): DecodeError => ({
                _tag: 'InvalidSettings',
                message: 'CardBoard settings contain invalid JSON.',
            }),
        ),
    );
    const result = decodeSettings(raw);
    if (!result.ok) return yield* Effect.fail(result.error);
    return result.settings;
});
