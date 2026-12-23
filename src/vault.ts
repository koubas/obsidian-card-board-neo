import { type App, MarkdownView, normalizePath, parseYaml, type Plugin } from 'obsidian';
import { staleTask } from './edits';
import type { NoteSource } from './index-effects';
import { dailyDate, dataviewOptions } from './integrations';
import type { SettingsStore } from './settings-effects';
import { EditAborted, type NoteWriter } from './task-effects';

export function vaultSource(app: App): NoteSource {
    return {
        paths: () => app.vault.getMarkdownFiles().map((file) => file.path),
        read: (path) => {
            const file = app.vault.getFileByPath(path);
            return file ? app.vault.cachedRead(file) : Promise.resolve(null);
        },
        options: (path, settings) => ({
            fileDate: settings.ignoreFileNameDates ? null : dailyDate(app, path),
            completionField: dataviewOptions(app).field,
            parseYaml,
        }),
    };
}

export function vaultWriter(app: App): NoteWriter {
    return {
        dataview: () => dataviewOptions(app),
        process: (path, transform) => {
            const file = app.vault.getFileByPath(path);
            if (!file) return Promise.resolve(null);
            return app.vault.process(file, (markdown) => {
                if (file.path !== path) throw new EditAborted(staleTask);
                for (const { view } of app.workspace.getLeavesOfType('markdown')) {
                    if (
                        view instanceof MarkdownView &&
                        view.file === file &&
                        view.getMode() === 'source' &&
                        view.editor.getValue() !== markdown.replaceAll('\r\n', '\n')
                    ) {
                        throw new EditAborted(staleTask);
                    }
                }
                return transform(markdown);
            });
        },
    };
}

export function settingsStore(plugin: Plugin): SettingsStore {
    const { adapter, configDir } = plugin.app.vault;
    const dir = plugin.manifest.dir ?? `${configDir}/plugins/${plugin.manifest.id}`;
    return {
        load: async () => {
            const raw: unknown = await plugin.loadData();
            // Obsidian can also return null after a JSON parse error. Only a
            // genuinely missing file permits a fresh set of writable defaults.
            if (raw == null && (await adapter.exists(normalizePath(`${dir}/data.json`)))) {
                throw new Error('Existing data.json could not be decoded.');
            }
            return raw;
        },
        save: (data) => plugin.saveData(data),
        original: async () => {
            const path = normalizePath(`${configDir}/plugins/card-board/data.json`);
            return (await adapter.exists(path)) ? adapter.read(path) : null;
        },
        backup: async (raw, timestamp) => {
            const path = normalizePath(`${dir}/data.backup-${timestamp}.json`);
            if (await adapter.exists(path)) throw new Error(`Backup already exists: ${path}`);
            await adapter.write(path, JSON.stringify(raw, null, 2));
            return path;
        },
    };
}
