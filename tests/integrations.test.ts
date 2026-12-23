import type { App, Plugin } from 'obsidian';
import { assert, describe, expect, test, vi } from 'vitest';
import { dataviewOptions, filterChoices, searchTag } from '../src/integrations';
import { parseTasks } from '../src/markdown';
import { createRuntime } from '../src/runtime';
import { defaultSettings } from '../src/settings';
import { encodeSettings } from '../src/settings-file';
import { defaultDataview } from '../src/task-line';
import { settingsStore, vaultSource, vaultWriter } from '../src/vault';
import { testServices } from './services';

const { EditorView } = vi.hoisted(() => ({
    EditorView: class {
        file = { path: 'Plan.md' };
        text = '';
        getMode = () => 'source';
        editor = { getValue: () => this.text };
    },
}));

// Obsidian provides Moment at runtime. Use the same library as its API package.
vi.mock('obsidian', async () => ({
    moment: (await import('moment')).default,
    parseYaml: vi.fn(),
    getAllTags: (cache: { tags: string[] }) => cache.tags,
    MarkdownView: EditorView,
    normalizePath: (path: string) => path,
}));

describe('daily note dates', () => {
    const global = defaultSettings().globalSettings;

    test('uses the basename and validates dates strictly without extra plugins', () => {
        const source = vaultSource({} as App);
        expect(source.options('Daily/2026-03-01.md', global).fileDate).toBe('2026-03-01');
        expect(source.options('2026-02-29.md', global).fileDate).toBeNull();
        expect(source.options('2026-03-01 notes.md', global).fileDate).toBeNull();
    });

    test('uses enabled Periodic Notes preferences ahead of the core daily format', () => {
        const daily = { enabled: true, format: 'YYYY/MM/YYYY_MM_DD' };
        const app = {
            plugins: { getPlugin: () => ({ settings: { daily } }) },
            internalPlugins: { getPluginById: () => ({ instance: { options: { format: 'DD-MM-YYYY' } } }) },
        } as unknown as App;
        const config = { ...global };
        const source = vaultSource(app);
        expect(source.options('Journal/2026/03/2026_03_27.md', config).fileDate).toBe('2026-03-27');
        expect(source.options('27-03-2026.md', config).fileDate).toBeNull();
        daily.enabled = false;
        expect(source.options('27-03-2026.md', config).fileDate).toBe('2026-03-27');
        config.ignoreFileNameDates = true;
        expect(source.options('27-03-2026.md', config).fileDate).toBeNull();
    });
});

test('malformed plugin data and throwing or missing registries use safe defaults', () => {
    for (const getPlugin of [
        false,
        () => {
            throw new Error('plugin unloaded');
        },
        () => ({
            settings: {
                taskCompletionText: 4,
                taskCompletionTracking: 'false',
                daily: { enabled: true, format: [] },
            },
        }),
    ]) {
        const app = {
            plugins: { getPlugin },
            internalPlugins: { getPluginById: () => ({ instance: { options: { format: 42 } } }) },
        } as unknown as App;
        const options = vaultSource(app).options('2026-03-21.md', defaultSettings().globalSettings);
        expect(options.fileDate).toBe('2026-03-21');
        expect(dataviewOptions(app)).toEqual(defaultDataview);
    }
});

test('reads Dataview completion settings and ignores invalid custom fields', () => {
    expect(dataviewOptions({} as App)).toEqual(defaultDataview);
    const settings = {
        taskCompletionText: 'finished',
        taskCompletionTracking: false,
        taskCompletionUseEmojiShorthand: true,
    };
    const app = { plugins: { getPlugin: () => ({ settings }) } } as unknown as App;
    expect(dataviewOptions(app)).toEqual({ field: 'finished', tracking: false, emoji: true });
    for (const invalid of ['due', 'text] missing', 'value\nanother line', ' ']) {
        settings.taskCompletionText = invalid;
        expect(dataviewOptions(app)).toEqual({ field: 'completion', tracking: false, emoji: true });
    }
});

test('suggests vault files, folders and parent tag queries and opens tag searches', () => {
    const openGlobalSearch = vi.fn();
    const app = {
        vault: {
            getMarkdownFiles: () => [{ path: 'Folder/Note.md' }],
            getAllFolders: () => [{ path: 'Folder' }],
        },
        metadataCache: { getFileCache: () => ({ tags: ['#trip/day', '#trip/day', '#trip/night'] }) },
        internalPlugins: { getPluginById: () => ({ instance: { openGlobalSearch } }) },
    } as unknown as App;
    expect(filterChoices(app, 'fileFilter')).toEqual(['Folder/Note.md']);
    expect(filterChoices(app, 'pathFilter')).toEqual(['Folder']);
    expect(filterChoices(app, 'tagFilter')).toEqual([
        'trip/',
        'trip/day',
        'trip/day/',
        'trip/night',
        'trip/night/',
    ]);
    searchTag(app, 'trip/day');
    expect(openGlobalSearch).toHaveBeenCalledWith('tag:#trip/day');
});

test('Vault.process checks the current path and unsaved editor text before changing Markdown', async () => {
    const view = new EditorView();
    const path = view.file.path;
    let text = '- [ ] Main ^id\r\nMore';
    const [task] = parseTasks(path, text);
    assert(task);
    const app = {
        vault: {
            getFileByPath: () => view.file,
            process: async (_file: unknown, update: (value: string) => string) => {
                text = update(text);
                return text;
            },
        },
        workspace: { getLeavesOfType: () => [{ view }] },
    } as unknown as App;
    const runtime = createRuntime({ ...testServices(), writer: vaultWriter(app) });
    const msg = { type: 'TaskEditRequested', task, edit: { type: 'toggle', line: 0 } } as const;
    view.text = '- [ ] Unsaved';
    await expect(runtime.dispatch(msg)).rejects.toMatchObject({ _tag: 'StaleTask' });
    view.text = text.replaceAll('\r\n', '\n');
    view.file.path = 'Moved.md';
    await expect(runtime.dispatch(msg)).rejects.toMatchObject({ _tag: 'StaleTask' });
    expect(text).toBe('- [ ] Main ^id\r\nMore');
    view.file.path = path;
    await runtime.dispatch(msg);
    expect(text).toMatch(/^- \[x\] Main @completed\([^)]+\) \^id\r\nMore$/);
    await runtime.dispose();
});

test('only treats a null loadData result as a fresh install when data.json is absent', async () => {
    const exists = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const saveData = vi.fn();
    const store = settingsStore({
        manifest: { id: 'card-board-neo', dir: 'custom/neo' },
        app: { vault: { configDir: '.obsidian', adapter: { exists } } },
        loadData: () => Promise.resolve(null),
        saveData,
    } as unknown as Plugin);
    const runtime = createRuntime({ ...testServices(), settings: store });
    await expect(runtime.dispatch({ type: 'SettingsRequested' })).rejects.toMatchObject({
        _tag: 'ReadSettingsError',
    });
    expect(exists).toHaveBeenCalledWith('custom/neo/data.json');
    expect(runtime.model.storage).toBe('blocked');
    expect(saveData).not.toHaveBeenCalled();
    await runtime.dispatch({ type: 'SettingsRequested' });
    expect(runtime.model.storage).toBe('ready');
    await runtime.dispose();
});

test('reads the original config only and writes a timestamped backup in the Neo directory', async () => {
    const original = JSON.stringify(encodeSettings(defaultSettings()));
    const adapter = {
        exists: vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false).mockResolvedValue(true),
        read: vi.fn().mockResolvedValue(original),
        write: vi.fn().mockResolvedValue(undefined),
    };
    const store = settingsStore({
        manifest: { id: 'card-board-neo' },
        app: { vault: { configDir: '.custom', adapter } },
    } as unknown as Plugin);
    expect(await store.original()).toBe(original);
    expect(adapter.read).toHaveBeenCalledWith('.custom/plugins/card-board/data.json');
    const path = await store.backup({ old: true }, 123);
    expect(path).toBe('.custom/plugins/card-board-neo/data.backup-123.json');
    expect(adapter.write).toHaveBeenCalledExactlyOnceWith(path, JSON.stringify({ old: true }, null, 2));
    await expect(store.backup({ old: false }, 123)).rejects.toThrow('Backup already exists');
    expect(adapter.write).toHaveBeenCalledOnce();
});
