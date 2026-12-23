import { vi } from 'vitest';
import type { Services } from '../src/runtime';
import type { SettingsStore } from '../src/settings-effects';
import type { NoteWriter } from '../src/task-effects';
import { defaultDataview } from '../src/task-line';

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
            backup: vi.fn<SettingsStore['backup']>().mockResolvedValue('data.backup-123.json'),
            original: vi.fn<SettingsStore['original']>().mockResolvedValue(null),
        },
        writer: {
            dataview: () => defaultDataview,
            process: vi.fn<NoteWriter['process']>().mockResolvedValue(null),
        },
        notes: {
            paths: () => [],
            read: () => Promise.resolve(null),
            options: () => ({}),
        },
        redraw: vi.fn(),
        syncSettings: vi.fn(),
        navigate: vi.fn<Services['navigate']>().mockResolvedValue(undefined),
        report: vi.fn(),
        confirmImport: vi.fn(),
        showBackup: vi.fn(),
    };
}
