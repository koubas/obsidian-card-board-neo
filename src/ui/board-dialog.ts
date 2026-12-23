import * as Schema from 'effect/Schema';
import { Setting, type TextComponent } from 'obsidian';
import type CardBoardPlugin from '../main';
import { type Board, move, type Preset } from '../settings';
import { filterPolarity, filterScope } from '../settings-schema';
import { ColumnDialog, describeColumn } from './column-dialog';
import { filterList } from './filters';
import { confirmAction, Dialog, reorderList, sortButtons } from './shared';

const presets = {
    date: {
        name: 'Dates',
        label: 'Date based',
        description: 'Undated, Today (including overdue), Tomorrow, Future, and Completed.',
    },
    tag: {
        name: 'Tags',
        label: 'Tag based',
        description:
            'Untagged, Other Tags, and Completed. Add your own tag columns after creating the board.',
    },
    empty: {
        name: 'New board',
        label: 'Empty board',
        description: 'Start without columns. Add any combination of dates and tags.',
    },
};

const isPreset = Schema.is(Schema.Literals(['date', 'tag', 'empty']));
const isPolarity = Schema.is(filterPolarity);
const isScope = Schema.is(filterScope);

export class NewBoardDialog extends Dialog {
    private readonly plugin: CardBoardPlugin;
    private readonly created?: (id: string) => void;

    constructor(plugin: CardBoardPlugin, created?: (id: string) => void) {
        super(plugin.app);
        this.plugin = plugin;
        this.created = created;
    }

    onOpen() {
        this.setTitle('Create a board');
        let preset: Preset = 'date';
        const suggestName = () => {
            const base = presets[preset].name;
            let result = base;
            let n = 2;
            while (this.plugin.model.settings.boardConfigs.some((board) => board.name === result)) {
                result = `${base} ${n++}`;
            }
            return result;
        };
        let name = suggestName();
        let input: TextComponent;
        new Setting(this.contentEl).setName('Board name').addText((text) => {
            input = text;
            text.setValue(name).onChange((value) => {
                name = value;
            });
        });
        const type = new Setting(this.contentEl)
            .setName('Starting columns')
            .setDesc(presets[preset].description);
        type.addDropdown((dropdown) => {
            for (const [key, { label }] of Object.entries(presets)) dropdown.addOption(key, label);
            dropdown.setValue(preset).onChange((value) => {
                if (!isPreset(value)) return;
                const suggest = !name.trim() || name === suggestName();
                preset = value;
                type.setDesc(presets[preset].description);
                if (suggest) {
                    name = suggestName();
                    input.setValue(name);
                }
            });
        });
        this.actions('Create board', async () => {
            const id = await this.plugin.createBoard(name, preset);
            this.created?.(id);
        });
    }
}

export class BoardDialog extends Dialog {
    private readonly plugin: CardBoardPlugin;
    private readonly original: Board;

    constructor(plugin: CardBoardPlugin, board: Board) {
        super(plugin.app);
        this.plugin = plugin;
        this.original = board;
    }

    onOpen() {
        const board = structuredClone(this.original);
        this.setTitle('Board settings');
        new Setting(this.contentEl).setName('Board name').addText((input) =>
            input.setValue(board.name).onChange((value) => {
                board.name = value;
            }),
        );

        const columns = board.columns;
        const editColumn = (i: number) => {
            new ColumnDialog(
                this.app,
                columns,
                this.plugin.model.settings.globalSettings.defaultColumnNames,
                i,
                (column) => {
                    columns.splice(i, 1, column);
                    renderColumns();
                },
            ).open();
        };
        new Setting(this.contentEl)
            .setHeading()
            .setName('Columns')
            .addButton((button) =>
                button.setButtonText('Add column').onClick(() => editColumn(columns.length)),
            );
        const list = this.contentEl.createDiv('cbneo-sort-list');
        const reorder = (from: number, to: number) => {
            move(columns, from, to);
            renderColumns();
        };
        const renderColumns = () => {
            list.empty();
            const draggable = reorderList(reorder);
            columns.forEach((column, i) => {
                const row = new Setting(list).setName(column.name).setDesc(describeColumn(column));
                draggable(row.infoEl, i, row.settingEl);
                sortButtons(row, i, columns.length, reorder);
                row.addExtraButton((button) =>
                    button
                        .setIcon('pencil')
                        .setTooltip('Edit column')
                        .onClick(() => editColumn(i)),
                );
                row.addExtraButton((button) =>
                    button
                        .setIcon('trash-2')
                        .setTooltip('Remove column')
                        .onClick(() => {
                            columns.splice(i, 1);
                            renderColumns();
                        }),
                );
            });
        };
        renderColumns();

        filterList(this.app, this.contentEl, board.filters);
        new Setting(this.contentEl)
            .setName('Filter mode')
            .setDesc(
                'Allow requires a match in each configured group: files or folders, and tags. Deny excludes any match.',
            )
            .addDropdown((dropdown) =>
                dropdown
                    .addOptions({ Allow: 'Allow', Deny: 'Deny' })
                    .setValue(board.filterPolarity)
                    .onChange((value) => {
                        if (isPolarity(value)) board.filterPolarity = value;
                    }),
            );
        new Setting(this.contentEl).setName('Look for tags on').addDropdown((dropdown) =>
            dropdown
                .addOptions({
                    Both: 'Tasks and subtasks',
                    TopLevelOnly: 'Tasks only',
                    SubTasksOnly: 'Subtasks only',
                })
                .setValue(board.filterScope)
                .onChange((value) => {
                    if (isScope(value)) board.filterScope = value;
                }),
        );
        new Setting(this.contentEl).setName('Show column tags on cards').addToggle((toggle) =>
            toggle.setValue(board.showColumnTags).onChange((value) => {
                board.showColumnTags = value;
            }),
        );
        new Setting(this.contentEl).setName('Show filter tags on cards').addToggle((toggle) =>
            toggle.setValue(board.showFilteredTags).onChange((value) => {
                board.showFilteredTags = value;
            }),
        );
        new Setting(this.contentEl)
            .setName('Delete board')
            .setDesc('All tasks stay in their notes.')
            .addButton((button) =>
                button
                    .setButtonText('Delete')
                    .setDestructive()
                    .onClick(() => {
                        confirmAction(
                            this.app,
                            'Delete board?',
                            `Remove “${this.original.name}” and its settings? Notes will not change.`,
                            'Delete board',
                            async () => {
                                await this.plugin.save({ type: 'DeleteBoard', before: this.original });
                                this.close();
                            },
                        );
                    }),
            );
        this.actions('Save', () => this.plugin.save({ type: 'SaveBoard', before: this.original, board }));
    }
}
