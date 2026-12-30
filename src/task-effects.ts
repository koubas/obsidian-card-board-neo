import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import { type Edit, type EditError, editMarkdown } from './edits';
import type { NoteSource } from './index-effects';
import type { Task } from './markdown';
import type { GlobalSettings } from './settings';
import type { DataviewOptions } from './task-line';

export interface NoteWriter {
    dataview: () => DataviewOptions;
    process: (path: string, transform: (markdown: string) => string) => Promise<string | null>;
}

export type TaskWriteError =
    | EditError
    | { _tag: 'MissingNote'; message: string }
    | { _tag: 'TaskWriteError'; message: string; cause: unknown };

// Vault.process requires a synchronous string result. Abort the transaction on
// conflict, then return to the typed error channel at the promise boundary.
export class EditAborted extends Error {
    readonly reason: EditError;

    constructor(reason: EditError) {
        super(reason.message);
        this.reason = reason;
    }
}

export const writeTask = Effect.fnUntraced(function* (
    notes: NoteWriter,
    options: NoteSource['options'],
    task: Task,
    edit: Edit,
    settings: GlobalSettings,
) {
    const now = new Date(yield* Clock.currentTimeMillis);
    const saved = yield* Effect.tryPromise({
        try: (signal) => {
            const dataview = notes.dataview();
            return notes.process(task.path, (markdown) => {
                signal.throwIfAborted();
                const result = editMarkdown(
                    markdown,
                    task,
                    edit,
                    settings,
                    now,
                    dataview,
                    options(task.path, settings),
                );
                if (!result.ok) throw new EditAborted(result.error);
                return result.markdown;
            });
        },
        catch: (cause): TaskWriteError =>
            cause instanceof EditAborted
                ? cause.reason
                : { _tag: 'TaskWriteError', message: `Could not save changes to ${task.path}.`, cause },
    });
    if (saved === null) {
        return yield* Effect.fail({ _tag: 'MissingNote', message: `Note not found: ${task.path}.` } as const);
    }
});
