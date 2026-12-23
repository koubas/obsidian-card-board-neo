import { vi } from 'vitest';
import type { Services } from '../src/runtime';
import type { SettingsStore } from '../src/settings-effects';

export function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => {
        resolve = done;
    });
    return { promise, resolve };
}

export function testServices(): Services {
    return {
        settings: {
            load: vi.fn<SettingsStore['load']>().mockResolvedValue(null),
            save: vi.fn<SettingsStore['save']>().mockResolvedValue(undefined),
            backup: vi.fn<SettingsStore['backup']>().mockResolvedValue(undefined),
        },
    };
}
