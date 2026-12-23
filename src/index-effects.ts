import * as Effect from 'effect/Effect';
import { type ParseOptions, parseTasks, type Task } from './markdown';
import type { GlobalSettings } from './settings';
import { included, type NoteResult, type ReadError, type Snapshot } from './task-index';

export interface NoteSource {
    paths: () => string[];
    read: (path: string) => Promise<string | null>;
    options: (path: string, settings: GlobalSettings) => ParseOptions;
}

export function readNote(
    source: NoteSource,
    path: string,
    settings: GlobalSettings,
): Effect.Effect<NoteResult> {
    const failure = (cause: unknown): ReadError => ({
        _tag: 'NoteReadError',
        message: `Could not read ${path}.`,
        cause,
    });
    return Effect.tryPromise({ try: () => source.read(path), catch: failure }).pipe(
        Effect.flatMap((markdown) =>
            Effect.try({
                try: () =>
                    markdown && /\[[ xX]\]/.test(markdown)
                        ? parseTasks(path, markdown, source.options(path, settings))
                        : [],
                catch: failure,
            }),
        ),
        Effect.match({
            onSuccess: (tasks): NoteResult => ({ type: 'NoteRead', path, tasks }),
            onFailure: (error): NoteResult => ({ type: 'NoteReadFailed', path, error }),
        }),
    );
}

// Keep only parsed tasks. A per-file failure is a result, so it cannot interrupt
// the other reads in the batch. Give the host a turn even when every read is cached.
export const scanVault = Effect.fnUntraced(function* (
    source: NoteSource,
    settings: GlobalSettings,
): Effect.fn.Return<Snapshot, ReadError> {
    const paths = yield* Effect.try({
        try: () => source.paths().filter((path) => included(path, settings)),
        catch: (cause): ReadError => ({
            _tag: 'ScanError',
            message: 'Could not list notes in this vault.',
            cause,
        }),
    });
    const files = new Map<string, Task[]>();
    const errors = new Map<string, ReadError>();
    const batchSize = 256;
    for (let i = 0; i < paths.length; i += batchSize) {
        if (i) yield* Effect.sleep(1);
        const batch = yield* Effect.forEach(
            paths.slice(i, i + batchSize),
            (path) => readNote(source, path, settings),
            { concurrency: 16 },
        );
        for (const result of batch) {
            if (result.type === 'NoteReadFailed') errors.set(result.path, result.error);
            else if (result.tasks.length) files.set(result.path, result.tasks);
        }
    }
    return { files, errors };
});
