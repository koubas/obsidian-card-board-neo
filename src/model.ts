import * as Equal from 'effect/Equal';
import { type Edit, staleCardMove } from './edits';
import type { Task } from './markdown';
import { defaultSettings, type GlobalSettings, type Settings } from './settings';
import { type ChangeError, changeSettings, type SettingsChange } from './settings-change';
import type { DecodeError } from './settings-file';
import type { TaskWriteError } from './task-effects';
import {
    emptyIndex,
    type IndexCommand,
    type IndexEvent,
    type IndexMsg,
    type TaskIndex,
    updateIndex,
} from './task-index';

export type StorageError = {
    _tag: 'ReadSettingsError' | 'BackupError' | 'WriteSettingsError';
    message: string;
    cause: unknown;
};
type ImportError = StorageError | DecodeError | { _tag: 'MissingSettings'; message: string };
export type NavigationError = { _tag: 'NavigationError'; message: string; cause: unknown };
export type Failure =
    | ChangeError
    | ImportError
    | TaskWriteError
    | NavigationError
    | { _tag: 'EditInProgress'; message: string };

type Target = { path: string; line: number };

export type Navigation =
    | { type: 'BoardsRequested'; boardId?: string }
    | { type: 'SourceRequested'; path: string; line: number }
    | { type: 'LinkClicked'; href: string; sourcePath: string }
    | { type: 'TagClicked'; tag: string }
    | { type: 'ProjectLinkClicked' }
    | { type: 'LayoutSaveRequested' };

export interface Model {
    readonly today: string;
    readonly layoutReady: boolean;
    readonly settings: Settings;
    readonly storage: 'initial' | 'loading' | 'ready' | 'saving' | 'blocked';
    readonly pendingEdits: readonly Target[];
    readonly index: TaskIndex;
}

export function initialModel(today: string): Model {
    return {
        today,
        layoutReady: false,
        settings: defaultSettings(),
        storage: 'initial',
        pendingEdits: [],
        index: emptyIndex(),
    };
}

// Only the runtime can send command results, e.g. SettingsSaved, back into update.
export type Input =
    | IndexEvent
    | Navigation
    | { type: 'LayoutReady'; hasViews: boolean }
    | { type: 'ViewOpened' }
    | { type: 'SettingsRequested' }
    | { type: 'SettingsChangeRequested'; change: SettingsChange }
    | { type: 'ImportRequested' }
    | { type: 'PathRenamed'; from: string; to: string; folder: boolean }
    | { type: 'FolderDeleted' }
    | { type: 'TaskEditRequested'; task: Task; edit: Edit };

export type Msg =
    | Input
    | IndexMsg
    | { type: 'NavigationFailed'; error: NavigationError }
    | { type: 'DayChecked'; today: string }
    | { type: 'Unloaded' }
    | { type: 'SettingsLoaded'; settings: Settings; backupPath?: string }
    | { type: 'SettingsLoadFailed'; error: StorageError | DecodeError }
    | { type: 'SettingsSaved'; settings: Settings; backupPath?: string }
    | { type: 'SettingsSaveFailed'; error: StorageError }
    | { type: 'OriginalLoaded'; settings: Settings }
    | { type: 'OriginalLoadFailed'; error: ImportError }
    | { type: 'TaskSaved'; target: Target }
    | { type: 'TaskSaveFailed'; target: Target; error: TaskWriteError };

export type Command =
    | IndexCommand
    | { type: 'Navigate'; destination: Navigation }
    | { type: 'SyncSettings' }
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
            return [initialModel(model.today)];
        case 'DayChecked':
            return model.today === msg.today ? [model] : [{ ...model, today: msg.today }, { type: 'Redraw' }];
        case 'LayoutReady': {
            const next = { ...model, layoutReady: true };
            return msg.hasViews ? updateNotes(next, { type: 'ScanRequested' }) : [next];
        }
        case 'ViewOpened':
            return model.layoutReady ? updateNotes(model, { type: 'ScanRequested' }) : [model];
        case 'BoardsRequested':
        case 'SourceRequested':
        case 'LinkClicked':
        case 'TagClicked':
        case 'ProjectLinkClicked':
        case 'LayoutSaveRequested':
            return [model, { type: 'Navigate', destination: msg }];
        case 'NavigationFailed':
            return [model, { type: 'Reject', error: msg.error }];
        case 'SettingsRequested':
            return [{ ...model, storage: 'loading' }, { type: 'LoadSettings' }];
        case 'SettingsLoadFailed':
            // An unrecognized external file must never be replaced with stale or default settings.
            return [
                { ...model, storage: 'blocked' },
                { type: 'Redraw' },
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
                !Equal.equals(before.filters, after.filters);
            const result: Transition =
                rescan && model.index.scan.type !== 'idle'
                    ? updateNotes(next, { type: 'ScanRequested', force: true })
                    : [next];
            result.push({ type: 'SyncSettings' });
            if (!rescan && model.index.scan.type !== 'idle') result.push({ type: 'Redraw' });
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
            if (edit.type === 'move') {
                const board = model.settings.boardConfigs.find((item) => item.id === edit.board.id);
                if (!Equal.equals(board, edit.board) || edit.today !== model.today) {
                    return [model, { type: 'Reject', error: staleCardMove }];
                }
            }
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
            if (model.index.scan.type !== 'idle') result.push({ type: 'Redraw' });
            if (msg.type === 'TaskSaveFailed') result.push({ type: 'Reject', error: msg.error });
            return result;
        }
        default:
            return updateNotes(model, msg);
    }
}
