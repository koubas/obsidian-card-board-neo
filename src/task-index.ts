import * as Equal from 'effect/Equal';
import type { Task } from './markdown';
import { type GlobalSettings, matchesPath } from './settings';

export type ReadError = { _tag: 'NoteReadError' | 'ScanError'; message: string; cause: unknown };

export interface Snapshot {
    files: ReadonlyMap<string, Task[]>;
    errors: ReadonlyMap<string, ReadError>;
}

export interface TaskIndex extends Snapshot {
    sequence: number;
    pending: ReadonlyMap<string, number>;
    scan:
        | { type: 'idle' }
        | { type: 'loading'; id: number; touched: ReadonlySet<string> }
        | { type: 'ready' }
        | { type: 'failed'; error: ReadError };
}

export function emptyIndex(): TaskIndex {
    return { files: new Map(), errors: new Map(), pending: new Map(), sequence: 0, scan: { type: 'idle' } };
}

export function* indexedTasks(index: TaskIndex): Iterable<Task> {
    for (const tasks of index.files.values()) yield* tasks;
}

export function included(path: string, settings: GlobalSettings): boolean {
    return /\.md$/i.test(path) && !settings.filters.some((filter) => matchesPath(path, filter));
}

export type NoteResult =
    | { type: 'NoteRead'; path: string; tasks: Task[] }
    | { type: 'NoteReadFailed'; path: string; error: ReadError };

export type IndexEvent =
    | { type: 'ScanRequested'; force?: boolean }
    | { type: 'FileChanged'; path: string }
    | { type: 'FileDeleted'; path: string };

export type IndexMsg =
    | IndexEvent
    | { type: 'ScanCompleted'; id: number; snapshot: Snapshot }
    | { type: 'ScanFailed'; id: number; error: ReadError }
    | (NoteResult & { id: number });

export type IndexCommand =
    | { type: 'ScanVault'; id: number; settings: GlobalSettings }
    | { type: 'ReadNote'; id: number; path: string; settings: GlobalSettings }
    | { type: 'Redraw' };

type Transition = [index: TaskIndex, ...commands: IndexCommand[]];

function changed(index: TaskIndex): Transition {
    return index.scan.type === 'loading' ? [index] : [index, { type: 'Redraw' }];
}

function finishRead(index: TaskIndex, result: NoteResult): Transition {
    const { path } = result;
    const pending = new Map(index.pending);
    pending.delete(path);
    const tasks = result.type === 'NoteRead' ? result.tasks : [];
    if (result.type === 'NoteRead' && !index.errors.has(path)) {
        // An unrelated save, or the second notification of our own edit, must
        // not rebuild the DOM and steal focus from the board.
        const previous = index.files.get(path);
        if (previous ? Equal.equals(previous, tasks) : !tasks.length) {
            return [{ ...index, pending }];
        }
    }
    const files = new Map(index.files);
    const errors = new Map(index.errors);
    if (tasks.length) files.set(path, tasks);
    else files.delete(path);
    if (result.type === 'NoteReadFailed') errors.set(path, result.error);
    else errors.delete(path);
    return changed({ ...index, files, errors, pending });
}

export function updateIndex(index: TaskIndex, msg: IndexMsg, settings: GlobalSettings): Transition {
    switch (msg.type) {
        case 'ScanRequested': {
            if (index.scan.type !== 'idle' && !msg.force) return [index];
            const id = index.sequence + 1;
            return [
                { ...emptyIndex(), sequence: id, scan: { type: 'loading', id, touched: new Set() } },
                { type: 'Redraw' },
                { type: 'ScanVault', id, settings },
            ];
        }
        case 'ScanCompleted':
        case 'ScanFailed': {
            if (index.scan.type !== 'loading' || msg.id !== index.scan.id) return [index];
            if (msg.type === 'ScanFailed')
                return changed({ ...index, scan: { type: 'failed', error: msg.error } });
            if (!index.scan.touched.size)
                return changed({ ...index, ...msg.snapshot, scan: { type: 'ready' } });
            // A change or deletion received during a scan takes precedence over that
            // scan's snapshot, even if a newer read has not finished yet.
            const files = new Map(msg.snapshot.files);
            const errors = new Map(msg.snapshot.errors);
            for (const path of index.scan.touched) {
                files.delete(path);
                errors.delete(path);
            }
            for (const [path, tasks] of index.files) files.set(path, tasks);
            for (const [path, error] of index.errors) errors.set(path, error);
            return changed({ ...index, files, errors, scan: { type: 'ready' } });
        }
        case 'FileChanged':
        case 'FileDeleted': {
            if (index.scan.type === 'idle') return [index];
            const { path } = msg;
            const scan =
                index.scan.type === 'loading'
                    ? { ...index.scan, touched: new Set(index.scan.touched).add(path) }
                    : index.scan;
            if (msg.type === 'FileDeleted' || !included(path, settings)) {
                return finishRead({ ...index, scan }, { type: 'NoteRead', path, tasks: [] });
            }
            const id = index.sequence + 1;
            const pending = new Map(index.pending).set(path, id);
            return [
                { ...index, scan, pending, sequence: id },
                { type: 'ReadNote', id, path, settings },
            ];
        }
        case 'NoteRead':
        case 'NoteReadFailed':
            return index.pending.get(msg.path) === msg.id ? finishRead(index, msg) : [index];
    }
}
