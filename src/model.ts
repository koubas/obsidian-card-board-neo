import type { Edit } from './edits';
import type { Task } from './markdown';
import { defaultSettings, type GlobalSettings, type Settings } from './settings';
import { type ChangeError, changeSettings, type SettingsChange } from './settings-change';
import type { DecodeError } from './settings-file';
import type { TaskWriteError } from './task-effects';
import { emptyIndex, type IndexCommand, type IndexMsg, type TaskIndex, updateIndex } from './task-index';

export type StorageError = {
    _tag: 'ReadSettingsError' | 'BackupError' | 'WriteSettingsError';
    message: string;
    cause: unknown;
};
export type Failure =
    ChangeError | StorageError | TaskWriteError | { _tag: 'EditInProgress'; message: string };

type Target = { path: string; line: number };

export interface Model {
    settings: Settings;
    storage: 'initial' | 'loading' | 'ready' | 'saving' | 'blocked';
    pendingEdits: readonly Target[];
    index: TaskIndex;
}

export function initialModel(): Model {
    return { settings: defaultSettings(), storage: 'initial', pendingEdits: [], index: emptyIndex() };
}

export type Msg =
    | IndexMsg
    | { type: 'Unloaded' }
    | { type: 'SettingsRequested' }
    | { type: 'SettingsLoaded'; settings: Settings }
    | { type: 'SettingsLoadFailed'; error: StorageError | DecodeError }
    | { type: 'SettingsChangeRequested'; change: SettingsChange }
    | { type: 'SettingsSaved'; settings: Settings }
    | { type: 'SettingsSaveFailed'; error: StorageError }
    | { type: 'TaskEditRequested'; task: Task; edit: Edit }
    | { type: 'TaskSaved'; target: Target }
    | { type: 'TaskSaveFailed'; target: Target; error: TaskWriteError };

export type Command =
    | IndexCommand
    | { type: 'LoadSettings' }
    | { type: 'SaveSettings'; settings: Settings; backup?: Settings }
    | { type: 'WriteTask'; target: Target; task: Task; edit: Edit; settings: GlobalSettings }
    | { type: 'Reject'; error: Failure };

export type Transition = [model: Model, ...commands: Command[]];

export function isPending(model: Model, path: string, line: number): boolean {
    return model.pendingEdits.some((item) => item.path === path && item.line === line);
}

function updateNotes(model: Model, msg: IndexMsg): Transition {
    const [index, ...commands] = updateIndex(model.index, msg, model.settings.globalSettings);
    return [index === model.index ? model : { ...model, index }, ...commands];
}

export function update(model: Model, msg: Msg): Transition {
    switch (msg.type) {
        case 'Unloaded':
            return [initialModel()];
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
        case 'SettingsLoaded': {
            const before = model.settings.globalSettings;
            const after = msg.settings.globalSettings;
            const next: Model = { ...model, storage: 'ready', settings: msg.settings };
            const rescan =
                before.ignoreFileNameDates !== after.ignoreFileNameDates ||
                JSON.stringify(before.filters) !== JSON.stringify(after.filters);
            if (rescan && model.index.scan.type !== 'idle') {
                return updateNotes(next, { type: 'ScanRequested', force: true });
            }
            return [next];
        }
        case 'SettingsSaveFailed':
            return [
                { ...model, storage: 'ready' },
                { type: 'Reject', error: msg.error },
            ];
        case 'TaskEditRequested': {
            const { task, edit } = msg;
            const target = { path: task.path, line: edit.type === 'toggle' ? edit.line : task.line };
            if (isPending(model, target.path, target.line)) {
                return [
                    model,
                    {
                        type: 'Reject',
                        error: { _tag: 'EditInProgress', message: 'This task is already being saved.' },
                    },
                ];
            }
            return [
                { ...model, pendingEdits: [...model.pendingEdits, target] },
                { type: 'WriteTask', target, task, edit, settings: model.settings.globalSettings },
            ];
        }
        case 'TaskSaved':
        case 'TaskSaveFailed': {
            const { path, line } = msg.target;
            const pendingEdits = model.pendingEdits.filter(
                (item) => item.path !== path || item.line !== line,
            );
            const result = updateNotes({ ...model, pendingEdits }, { type: 'FileChanged', path });
            if (msg.type === 'TaskSaveFailed') result.push({ type: 'Reject', error: msg.error });
            return result;
        }
        default:
            return updateNotes(model, msg);
    }
}
