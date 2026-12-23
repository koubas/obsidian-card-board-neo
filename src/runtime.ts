import * as Effect from 'effect/Effect';
import * as Semaphore from 'effect/Semaphore';
import { type Command, type Failure, initialModel, type Msg, update } from './model';
import { loadSettings, saveSettings, type SettingsStore } from './settings-effects';
import { type NoteWriter, writeTask } from './task-effects';

export interface Services {
    settings: SettingsStore;
    writer: NoteWriter;
}

export function createRuntime(services: Services) {
    let model = initialModel();
    const writes = Semaphore.makeUnsafe(1);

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
            case 'Reject':
                return Effect.fail(command.error);
        }
    }

    return {
        get model() {
            return model;
        },
        dispatch,
    };
}
