import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as FiberHandle from 'effect/FiberHandle';
import * as FiberSet from 'effect/FiberSet';
import * as Result from 'effect/Result';
import * as Scope from 'effect/Scope';
import * as Semaphore from 'effect/Semaphore';
import { localDay } from './dates';
import { type NoteSource, readNote, scanVault } from './index-effects';
import {
    type Command,
    type Failure,
    initialModel,
    type Input,
    type Msg,
    type Navigation,
    type NavigationError,
    update,
} from './model';
import type { Preset, Settings } from './settings';
import { loadSettings, readOriginal, saveSettings, type SettingsStore } from './settings-effects';
import { type NoteWriter, writeTask } from './task-effects';

export interface Services {
    settings: SettingsStore;
    writer: NoteWriter;
    notes: NoteSource;
    navigate: (destination: Navigation, signal: AbortSignal) => Promise<void>;
    syncSettings: () => void;
    report: (error: unknown) => void;
    redraw: () => void;
    confirmImport: (settings: Settings) => void;
    showBackup: (path: string) => void;
}

export function createRuntime(services: Services) {
    const today = Effect.map(Clock.currentTimeMillis, (time) => localDay(new Date(time)));
    let model = initialModel(Effect.runSync(today));
    const writes = Semaphore.makeUnsafe(1);
    const scope = Scope.makeUnsafe();
    const run = Effect.runSync(Scope.provide(scope)(FiberSet.makeRuntimePromise()));
    const scans = Effect.runSync(Scope.provide(scope)(FiberHandle.make<void, Failure>()));
    const redraws = Effect.runSync(Scope.provide(scope)(FiberHandle.make<void, never>()));

    // A view error after a confirmed write must not turn it into a failed save.
    function render(action: () => void) {
        return Effect.try({ try: action, catch: (error) => error }).pipe(
            Effect.catch((error) => Effect.sync(() => services.report(error))),
        );
    }

    function dispatch(msg: Msg): Effect.Effect<void, Failure> {
        // Take the permit before computing the transition. A second edit must see the
        // result of the first write, including a failure. External loads join this queue.
        const step = Effect.suspend(() => {
            const [next, ...commands] = update(model, msg);
            model = next;
            if (commands.length === 0) return Effect.void;
            if (commands.length === 1 && commands[0]) return execute(commands[0]);
            // Commands from one transition are independent. In particular a failed
            // filter rename must not cancel the refresh of the renamed note.
            return Effect.forEach(commands, (command) => Effect.result(execute(command)), {
                concurrency: 'unbounded',
            }).pipe(
                Effect.flatMap((results) => {
                    const failed = results.find(Result.isFailure);
                    return failed ? Effect.fail(failed.failure) : Effect.void;
                }),
            );
        });
        return msg.type === 'SettingsRequested' || msg.type === 'SettingsChangeRequested'
            ? writes.withPermit(step)
            : step;
    }

    function execute(command: Command): Effect.Effect<void, Failure> {
        switch (command.type) {
            case 'Navigate':
                return Effect.tryPromise({
                    try: (signal) => services.navigate(command.destination, signal),
                    catch: (cause): NavigationError => ({
                        _tag: 'NavigationError',
                        message:
                            cause instanceof Error ? cause.message : 'Could not open the requested item.',
                        cause,
                    }),
                }).pipe(Effect.catch((error) => dispatch({ type: 'NavigationFailed', error })));
            case 'SyncSettings':
                return render(services.syncSettings);
            case 'LoadSettings':
                return loadSettings(services.settings).pipe(
                    Effect.matchEffect({
                        onSuccess: (result) => dispatch({ type: 'SettingsLoaded', ...result }),
                        onFailure: (error) => dispatch({ type: 'SettingsLoadFailed', error }),
                    }),
                );
            case 'SaveSettings': {
                const { settings, backup } = command;
                return saveSettings(services.settings, settings, backup).pipe(
                    Effect.matchEffect({
                        onSuccess: (backupPath) => dispatch({ type: 'SettingsSaved', settings, backupPath }),
                        onFailure: (error) => dispatch({ type: 'SettingsSaveFailed', error }),
                    }),
                );
            }
            case 'ReadOriginal':
                return readOriginal(services.settings).pipe(
                    Effect.matchEffect({
                        onSuccess: (settings) => dispatch({ type: 'OriginalLoaded', settings }),
                        onFailure: (error) => dispatch({ type: 'OriginalLoadFailed', error }),
                    }),
                );
            case 'ConfirmImport':
                return render(() => services.confirmImport(command.settings));
            case 'ShowBackup':
                return render(() => services.showBackup(command.path));
            case 'RenameFilters':
                return dispatch({
                    type: 'SettingsChangeRequested',
                    change: { type: 'RenamePath', from: command.from, to: command.to },
                });
            case 'WriteTask': {
                const { target, task, edit, settings } = command;
                return writeTask(services.writer, services.notes.options, task, edit, settings).pipe(
                    Effect.matchEffect({
                        onSuccess: () => dispatch({ type: 'TaskSaved', target }),
                        onFailure: (error) => dispatch({ type: 'TaskSaveFailed', target, error }),
                    }),
                );
            }
            case 'ScanVault': {
                const { id, settings } = command;
                const work = scanVault(services.notes, settings).pipe(
                    Effect.matchEffect({
                        onSuccess: (snapshot) => dispatch({ type: 'ScanCompleted', id, snapshot }),
                        onFailure: (error) => dispatch({ type: 'ScanFailed', id, error }),
                    }),
                );
                return Effect.asVoid(FiberHandle.run(scans, work));
            }
            case 'ReadNote':
                return readNote(services.notes, command.path, command.settings).pipe(
                    Effect.flatMap((result) => dispatch({ ...result, id: command.id })),
                );
            case 'Redraw':
                return Effect.asVoid(
                    FiberHandle.run(redraws, Effect.delay(render(services.redraw), 30), {
                        onlyIfMissing: true,
                    }),
                );
            case 'Reject':
                return Effect.fail(command.error);
        }
    }

    const start = Effect.gen(function* () {
        yield* dispatch({ type: 'SettingsRequested' });
        const tick = Effect.delay(today, 30_000).pipe(
            Effect.flatMap((today) => dispatch({ type: 'DayChecked', today })),
        );
        yield* Effect.forkIn(Effect.forever(tick), scope);
    });

    const createBoard = Effect.fnUntraced(function* (name: string, preset: Preset) {
        const id = yield* Effect.try({
            try: () => crypto.randomUUID(),
            catch: () => ({ _tag: 'InvalidChange', message: 'Could not generate a board ID.' }) as const,
        });
        yield* dispatch({
            type: 'SettingsChangeRequested',
            change: { type: 'CreateBoard', id, name, preset },
        });
        return id;
    });

    return {
        get model() {
            return model;
        },
        start: () => run(start),
        // A dialog can remain editable while this request waits behind another save.
        dispatch: (input: Input) =>
            run(dispatch(input.type === 'SettingsChangeRequested' ? structuredClone(input) : input)),
        createBoard: (name: string, preset: Preset) => run(createBoard(name, preset)),
        waitForScan: () => run(FiberHandle.awaitEmpty(scans)),
        waitForRedraw: () => run(FiberHandle.awaitEmpty(redraws)),
        dispose: () =>
            Effect.runPromise(
                Scope.close(scope, Exit.void).pipe(Effect.andThen(dispatch({ type: 'Unloaded' }))),
            ),
    };
}
