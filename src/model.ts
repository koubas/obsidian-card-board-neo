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
type ImportError = StorageError | DecodeError | { _tag: 'MissingSettings'; message: string };
export type Failure =
    ChangeError | ImportError | TaskWriteError | { _tag: 'EditInProgress'; message: string };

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
    | { type: 'SettingsLoaded'; settings: Settings; backupPath?: string }
    | { type: 'SettingsLoadFailed'; error: StorageError | DecodeError }
    | { type: 'SettingsChangeRequested'; change: SettingsChange }
    | { type: 'SettingsSaved'; settings: Settings; backupPath?: string }
    | { type: 'SettingsSaveFailed'; error: StorageError }
    | { type: 'ImportRequested' }
    | { type: 'OriginalLoaded'; settings: Settings }
    | { type: 'OriginalLoadFailed'; error: ImportError }
    | { type: 'PathRenamed'; from: string; to: string; folder: boolean }
    | { type: 'FolderDeleted' }
    | { type: 'TaskEditRequested'; task: Task; edit: Edit }
    | { type: 'TaskSaved'; target: Target }
    | { type: 'TaskSaveFailed'; target: Target; error: TaskWriteError };

export type Command =
    | IndexCommand
    | { type: 'LoadSettings' }
    | { type: 'SaveSettings'; settings: Settings; backup?: Settings }
    | { type: 'ReadOriginal' }
    | { type: 'ConfirmImport'; settings: Settings }
    | { type: 'ShowBackup'; path: string }
    | { type: 'RenameFilters'; from: string; to: string }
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
            const result: Transition =
                rescan && model.index.scan.type !== 'idle'
                    ? updateNotes(next, { type: 'ScanRequested', force: true })
                    : [next];
            if (msg.backupPath) result.push({ type: 'ShowBackup', path: msg.backupPath });
            return result;
        }
        case 'SettingsSaveFailed':
            return [
                { ...model, storage: 'ready' },
                { type: 'Reject', error: msg.error },
            ];
        case 'ImportRequested':
            return [model, { type: 'ReadOriginal' }];
        case 'OriginalLoaded':
            return [model, { type: 'ConfirmImport', settings: msg.settings }];
        case 'OriginalLoadFailed':
            return [model, { type: 'Reject', error: msg.error }];
        case 'FolderDeleted':
            return model.index.scan.type === 'idle'
                ? [model]
                : updateNotes(model, { type: 'ScanRequested', force: true });
        case 'PathRenamed': {
            const { from, to } = msg;
            const rename: Command = { type: 'RenameFilters', from, to };
            if (model.index.scan.type === 'idle') return [model, rename];
            if (msg.folder) {
                const result = updateNotes(model, { type: 'ScanRequested', force: true });
                result.push(rename);
                return result;
            }
            const [removed, ...remove] = updateNotes(model, { type: 'FileDeleted', path: from });
            const [added, ...read] = updateNotes(removed, { type: 'FileChanged', path: to });
            return [added, ...remove, ...read, rename];
        }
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
