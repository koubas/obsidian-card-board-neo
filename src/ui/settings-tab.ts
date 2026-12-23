import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as Record from 'effect/Record';
import * as Schema from 'effect/Schema';
import { PluginSettingTab, Setting, type SettingDefinitionItem } from 'obsidian';
import { completionMarker } from '../edits';
import { dataviewOptions } from '../integrations';
import type CardBoardPlugin from '../main';
import { columnNames, formats, type Settings, weekdays } from '../settings';
import { completionFormat, firstDayOfWeek } from '../settings-schema';
import { BoardDialog, NewBoardDialog } from './board-dialog';
import { filterList } from './filters';
import { confirmAction, Dialog } from './shared';

const isFormat = Schema.is(completionFormat);
const isWeekday = Schema.is(firstDayOfWeek);

export function confirmImport(plugin: CardBoardPlugin, original: Settings) {
    const count = original.boardConfigs.length;
    confirmAction(
        plugin.app,
        'Import CardBoard settings?',
        `Replace the current boards and global settings with ${count} board${count === 1 ? '' : 's'} and the settings from CardBoard? A backup will be saved here first. The original plugin and your notes will stay unchanged.`,
        'Import settings',
        () => plugin.save({ type: 'ImportSettings', settings: original }),
    );
}

export class BoardSettingsTab extends PluginSettingTab {
    private readonly controller: CardBoardPlugin;

    constructor(plugin: CardBoardPlugin) {
        super(plugin.app, plugin);
        this.controller = plugin;
        this.icon = 'columns-3';
    }

    getSettingDefinitions(): SettingDefinitionItem[] {
        const plugin = this.controller;
        const boards = plugin.model.settings.boardConfigs;
        return [
            {
                type: 'list',
                heading: 'Boards',
                emptyState: 'Create a board to organize tasks from your notes.',
                items: boards.map((board) => ({
                    name: board.name,
                    desc: `${board.columns.length} columns · ${board.filters.length} filters`,
                    action: () => new BoardDialog(plugin, board).open(),
                })),
                onReorder: (from, to) => plugin.moveBoard(boards, from, to),
                addItem: { name: 'Create board', action: () => new NewBoardDialog(plugin).open() },
            },
            {
                name: 'Global settings',
                desc: 'Dates, completion format, excluded files and folders, default column names.',
                action: () => new GlobalDialog(plugin).open(),
            },
            {
                name: 'Import CardBoard settings',
                desc: 'Read the original plugin’s data.json from this vault.',
                action: () => plugin.send({ type: 'ImportRequested' }),
            },
            {
                name: `About ${plugin.manifest.name}`,
                desc: `TypeScript reimplementation by ${plugin.manifest.author}. MIT licensed.`,
            },
            {
                name: 'Original CardBoard project',
                desc: 'CardBoard 0.7.9 by roovo.',
                action: () => plugin.send({ type: 'ProjectLinkClicked' }),
            },
        ];
    }
}

export class GlobalDialog extends Dialog {
    private readonly plugin: CardBoardPlugin;

    constructor(plugin: CardBoardPlugin) {
        super(plugin.app);
        this.plugin = plugin;
    }

    onOpen() {
        const original = this.plugin.model.settings.globalSettings;
        const settings = structuredClone(original);
        const { now, dataview } = Effect.runSync(
            Effect.all({
                now: Effect.map(Clock.currentTimeMillis, (time) => new Date(time)),
                dataview: Effect.sync(() => dataviewOptions(this.app)),
            }),
        );
        this.setTitle('Global settings');
        const format = new Setting(this.contentEl).setName('Completion format');
        const preview = () => {
            const marker = completionMarker(now, settings, dataview);
            format.setDesc(marker ? `Example: ${marker}` : 'Only change the checkbox.');
        };
        format.addDropdown((input) =>
            input
                .addOptions(formats)
                .setValue(settings.taskCompletionFormat)
                .onChange((value) => {
                    if (!isFormat(value)) return;
                    settings.taskCompletionFormat = value;
                    preview();
                }),
        );
        new Setting(this.contentEl)
            .setName('Use local time')
            .setDesc('Turn off to record completions in UTC.')
            .addToggle((toggle) =>
                toggle.setValue(settings.taskCompletionInLocalTime).onChange((value) => {
                    settings.taskCompletionInLocalTime = value;
                    preview();
                }),
            );
        new Setting(this.contentEl)
            .setName('Include UTC offset')
            .setDesc('Applies to CardBoard timestamps.')
            .addToggle((toggle) =>
                toggle.setValue(settings.taskCompletionShowUtcOffset).onChange((value) => {
                    settings.taskCompletionShowUtcOffset = value;
                    preview();
                }),
            );
        preview();
        new Setting(this.contentEl)
            .setName('Use daily note dates')
            .setDesc('Tasks inherit the note date unless they specify a due date or @due(none).')
            .addToggle((toggle) =>
                toggle.setValue(!settings.ignoreFileNameDates).onChange((value) => {
                    settings.ignoreFileNameDates = !value;
                }),
            );
        new Setting(this.contentEl)
            .setName('First day of the week')
            .setDesc('Used by the due date calendar.')
            .addDropdown((input) => {
                input.addOption('FromLocale', 'Locale default');
                for (const day of weekdays) input.addOption(day, day);
                input.setValue(settings.firstDayOfWeek).onChange((value) => {
                    if (isWeekday(value)) settings.firstDayOfWeek = value;
                });
            });
        filterList(this.app, this.contentEl, settings.filters, true);
        const section = this.contentEl.createEl('details', { cls: 'cbneo-default-names' });
        section.createEl('summary', { text: 'Default column names for new boards' });
        for (const key of Record.keys(columnNames)) {
            new Setting(section).setName(columnNames[key]).addText((input) =>
                input
                    .setValue(settings.defaultColumnNames[key])
                    .setPlaceholder(columnNames[key])
                    .onChange((value) => {
                        settings.defaultColumnNames[key] = value.trim();
                    }),
            );
        }
        this.actions('Save', () =>
            this.plugin.save({ type: 'SaveGlobalSettings', before: original, settings }),
        );
    }
}
