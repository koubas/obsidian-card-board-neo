import { defaultSettings, type Settings } from './settings';
import { type ChangeError, changeSettings, type SettingsChange } from './settings-change';
import type { DecodeError } from './settings-file';

export type StorageError = {
    _tag: 'ReadSettingsError' | 'BackupError' | 'WriteSettingsError';
    message: string;
    cause: unknown;
};
export type Failure = ChangeError | StorageError;

export interface Model {
    settings: Settings;
    storage: 'initial' | 'loading' | 'ready' | 'saving' | 'blocked';
}

export function initialModel(): Model {
    return { settings: defaultSettings(), storage: 'initial' };
}

export type Msg =
    | { type: 'SettingsRequested' }
    | { type: 'SettingsLoaded'; settings: Settings }
    | { type: 'SettingsLoadFailed'; error: StorageError | DecodeError }
    | { type: 'SettingsChangeRequested'; change: SettingsChange }
    | { type: 'SettingsSaved'; settings: Settings }
    | { type: 'SettingsSaveFailed'; error: StorageError };

export type Command =
    | { type: 'LoadSettings' }
    | { type: 'SaveSettings'; settings: Settings; backup?: Settings }
    | { type: 'Reject'; error: Failure };

export type Transition = [model: Model, ...commands: Command[]];

export function update(model: Model, msg: Msg): Transition {
    switch (msg.type) {
        case 'SettingsRequested':
            return [{ ...model, storage: 'loading' }, { type: 'LoadSettings' }];
        case 'SettingsLoadFailed':
            // An unrecognized external file must never be replaced with stale or default settings.
            return [
                { ...model, storage: 'blocked' },
                { type: 'Reject', error: msg.error },
            ];
        case 'SettingsChangeRequested': {
            if (model.storage !== 'ready') {
                return [
                    model,
                    {
                        type: 'Reject',
                        error: {
                            _tag: 'SettingsConflict',
                            message: 'Cannot write settings until data.json loads successfully.',
                        },
                    },
                ];
            }
            const result = changeSettings(model.settings, msg.change);
            if (!result.ok) return [model, { type: 'Reject', error: result.error }];
            if (result.settings === model.settings) return [model];
            const backup = msg.change.type === 'ImportSettings' ? model.settings : undefined;
            return [
                { ...model, storage: 'saving' },
                { type: 'SaveSettings', settings: result.settings, backup },
            ];
        }
        case 'SettingsSaved':
        case 'SettingsLoaded':
            return [{ ...model, storage: 'ready', settings: msg.settings }];
        case 'SettingsSaveFailed':
            return [
                { ...model, storage: 'ready' },
                { type: 'Reject', error: msg.error },
            ];
    }
}
