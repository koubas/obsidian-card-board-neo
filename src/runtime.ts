import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as FiberHandle from 'effect/FiberHandle';
import * as FiberSet from 'effect/FiberSet';
import * as Scope from 'effect/Scope';
import * as Semaphore from 'effect/Semaphore';
import { type NoteSource, readNote, scanVault } from './index-effects';
import { type Command, type Failure, initialModel, type Msg, update } from './model';
import { loadSettings, saveSettings, type SettingsStore } from './settings-effects';
import { type NoteWriter, writeTask } from './task-effects';

export interface Services {
    settings: SettingsStore;
    writer: NoteWriter;
    notes: NoteSource;
    redraw: () => void;
}

export function createRuntime(services: Services) {
    let model = initialModel();
    const writes = Semaphore.makeUnsafe(1);
    const scope = Scope.makeUnsafe();
    const run = Effect.runSync(Scope.provide(scope)(FiberSet.makeRuntimePromise()));
    const scans = Effect.runSync(Scope.provide(scope)(FiberHandle.make<void, Failure>()));

    function dispatch(msg: Msg): Effect.Effect<void, Failure> {
        // Take the permit before computing the transition. A second edit must see the
        // result of the first write, including a failure. External loads join this queue.
        const step = Effect.suspend(() => {
            const [next, ...commands] = update(model, msg);
            model = next;
            return Effect.forEach(commands, execute, { discard: true });
        });
        return msg.type === 'SettingsRequested' || msg.type === 'SettingsChangeRequested'
            ? writes.withPermit(step)
            : step;
    }

    function execute(command: Command): Effect.Effect<void, Failure> {
        switch (command.type) {
            case 'LoadSettings':
                return loadSettings(services.settings).pipe(
                    Effect.matchEffect({
                        onSuccess: (settings) => dispatch({ type: 'SettingsLoaded', settings }),
                        onFailure: (error) => dispatch({ type: 'SettingsLoadFailed', error }),
                    }),
                );
            case 'SaveSettings': {
                const { settings, backup } = command;
                return saveSettings(services.settings, settings, backup).pipe(
                    Effect.matchEffect({
                        onSuccess: () => dispatch({ type: 'SettingsSaved', settings }),
                        onFailure: (error) => dispatch({ type: 'SettingsSaveFailed', error }),
                    }),
                );
            }
            case 'WriteTask': {
                const { target, task, edit, settings } = command;
                return writeTask(services.writer, task, edit, settings).pipe(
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
                return Effect.sync(services.redraw);
            case 'Reject':
                return Effect.fail(command.error);
        }
    }

    return {
        get model() {
            return model;
        },
        dispatch: (msg: Msg) => run(dispatch(msg)),
        waitForScan: () => run(FiberHandle.awaitEmpty(scans)),
        dispose: () =>
            Effect.runPromise(
                Scope.close(scope, Exit.void).pipe(Effect.andThen(dispatch({ type: 'Unloaded' }))),
            ),
    };
}
