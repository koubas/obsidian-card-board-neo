import {
    ButtonComponent,
    type HoverParent,
    type HoverPopover,
    ItemView,
    Menu,
    setIcon,
    type ViewStateResult,
    type WorkspaceLeaf,
} from 'obsidian';
import { buildBoard, hiddenTags, type Lane } from '../board';
import type CardBoardPlugin from '../main';
import type { Board } from '../settings';
import { indexedTasks } from '../task-index';
import { pageSize, updateView, type ViewModel, type ViewMsg } from '../view-model';
import { BoardDialog, NewBoardDialog } from './board-dialog';
import { type CardContext, CardRenderer, renderCard } from './card';
import { CardMoveControls } from './card-move-controls';
import { ColumnDialog } from './column-dialog';
import { GlobalDialog } from './settings-tab';
import { confirmAction, iconButton, reorderList } from './shared';

export const viewType = 'card-board-neo-view';

export class BoardView extends ItemView implements HoverParent {
    hoverPopover: HoverPopover | null = null;
    private readonly plugin: CardBoardPlugin;
    private model: ViewModel = { limits: new Map() };
    private rendered?: CardRenderer;

    constructor(leaf: WorkspaceLeaf, plugin: CardBoardPlugin) {
        super(leaf);
        this.plugin = plugin;
        this.icon = 'columns-3';
    }

    getViewType() {
        return viewType;
    }

    getDisplayText() {
        return this.plugin.manifest.name;
    }

    getState() {
        return { boardId: this.model.boardId };
    }

    async setState(state: unknown, result: ViewStateResult) {
        await super.setState(state, result);
        this.dispatch({ type: 'ViewRestored', state });
    }

    protected async onOpen() {
        this.contentEl.addClass('card-board-view', 'cbneo-view');
        this.plugin.send({ type: 'ViewOpened' });
        this.refresh();
    }

    select(id: string) {
        if (this.model.boardId !== id) this.dispatch({ type: 'BoardSelected', boardId: id });
    }

    refresh() {
        this.dispatch({ type: 'Refresh' });
    }

    createBoard() {
        new NewBoardDialog(this.plugin, (id) => this.select(id)).open();
    }

    private dispatch(msg: ViewMsg) {
        const { model, board, reset, saveLayout } = updateView(
            this.model,
            msg,
            this.plugin.model.settings.boardConfigs,
        );
        this.model = model;
        if (saveLayout) this.plugin.send({ type: 'LayoutSaveRequested' });
        this.render(board, reset);
    }

    private render(board: Board | undefined, reset: boolean) {
        const root = this.contentEl;
        const scroll = reset ? 0 : (root.querySelector('.card-board-columns')?.scrollLeft ?? 0);
        const tabsScroll = root.querySelector('.cbneo-tabs')?.scrollLeft ?? 0;
        const positions = new Map<string, number>();
        if (!reset) {
            for (const list of root.querySelectorAll<HTMLElement>('.card-board-column-list')) {
                positions.set(list.dataset.column ?? '', list.scrollTop);
            }
        }
        if (this.rendered) this.removeChild(this.rendered);
        const component = this.addChild(new CardRenderer(this.app));
        this.rendered = component;
        root.empty();
        this.toolbar(board, tabsScroll);
        const { storage, index, today } = this.plugin.model;
        if (storage === 'blocked') {
            this.warning('Settings could not be loaded. Saving settings is disabled.', () =>
                this.plugin.send({ type: 'SettingsRequested' }),
            );
        }
        if (!board) {
            this.empty(
                'Create your first board',
                'Turn checkboxes in your Markdown notes into cards.',
                'Create board',
                () => this.createBoard(),
            );
            return;
        }
        if (!board.columns.length) {
            this.empty(
                'Add a column',
                'Choose a tag, a date range, or a built-in column.',
                'Add column',
                () => this.editColumn(board),
            );
            return;
        }
        if (index.scan.type === 'loading' || index.scan.type === 'idle') {
            root.createDiv({ cls: 'cbneo-status', text: 'Reading tasks…', attr: { role: 'status' } });
            return;
        }
        const retry = () => this.plugin.send({ type: 'ScanRequested', force: true });
        if (index.scan.type === 'failed') {
            this.warning(index.scan.error.message, retry);
            return;
        }
        if (index.errors.size) {
            const count = index.errors.size;
            this.warning(`Could not read ${count} ${count === 1 ? 'note' : 'notes'}.`, retry);
        }
        const lanes = buildBoard(board, indexedTasks(index), today);
        const hidden = hiddenTags(board);
        const container = root.createDiv('card-board-columns');
        const draggable = reorderList((from, to) => this.moveColumn(board, from, to));
        const moves = component.addChild(new CardMoveControls(this.plugin, board, today, root));
        lanes.forEach((lane, i) => {
            const list = this.renderColumn(container, lane, board, i, draggable);
            if (!list) return;
            moves.column(list, i);
            this.cards(
                list,
                lane,
                {
                    plugin: this.plugin,
                    board,
                    today,
                    hidden,
                    component,
                    hoverParent: this,
                    moves,
                    columnIndex: i,
                },
                positions.get(lane.column.name) ?? 0,
            );
        });
        iconButton(container, 'plus', 'Add column', () => this.editColumn(board)).addClass(
            'cbneo-add-column',
        );
        container.scrollLeft = scroll;
    }

    private warning(text: string, retry: () => void) {
        const warning = this.contentEl.createDiv({
            cls: 'cbneo-status cbneo-warning',
            attr: { role: 'status' },
        });
        warning.createSpan({ text });
        new ButtonComponent(warning).setButtonText('Retry').onClick(retry);
    }

    private empty(title: string, text: string, action: string, callback: () => void) {
        const panel = this.contentEl.createDiv('cbneo-empty');
        setIcon(panel.createDiv('cbneo-empty-icon'), 'columns-3');
        panel.createEl('h3', { text: title });
        panel.createEl('p', { text });
        new ButtonComponent(panel).setButtonText(action).setCta().onClick(callback);
    }

    private toolbar(board: Board | undefined, scroll: number) {
        const bar = this.contentEl.createDiv('cbneo-toolbar');
        const tabs = bar.createEl('nav', { cls: 'cbneo-tabs', attr: { 'aria-label': 'Boards' } });
        const boards = this.plugin.model.settings.boardConfigs;
        const reorder = (from: number, to: number) => this.plugin.moveBoard(boards, from, to);
        const draggable = reorderList(reorder);
        boards.forEach((item, index) => {
            const tab = tabs.createEl('button', {
                text: item.name,
                cls: 'cbneo-tab',
                attr: {
                    type: 'button',
                    'aria-pressed': board?.id === item.id,
                },
            });
            draggable(tab, index);
            tab.addEventListener('click', () => this.select(item.id));
            tab.addEventListener('contextmenu', (event) => {
                event.preventDefault();
                const menu = new Menu();
                menu.addItem((entry) =>
                    entry
                        .setTitle('Board settings')
                        .setIcon('settings-2')
                        .onClick(() => new BoardDialog(this.plugin, item).open()),
                );
                menu.addItem((entry) =>
                    entry
                        .setTitle('Move earlier')
                        .setIcon('arrow-left')
                        .setDisabled(!index)
                        .onClick(() => reorder(index, index - 1)),
                );
                menu.addItem((entry) =>
                    entry
                        .setTitle('Move later')
                        .setIcon('arrow-right')
                        .setDisabled(index === boards.length - 1)
                        .onClick(() => reorder(index, index + 1)),
                );
                menu.showAtMouseEvent(event);
            });
        });
        iconButton(bar, 'plus', 'Create board', () => this.createBoard());
        if (board)
            iconButton(bar, 'settings-2', 'Board settings', () => new BoardDialog(this.plugin, board).open());
        iconButton(bar, 'ellipsis', 'More options', (event) => {
            const menu = new Menu();
            if (board)
                menu.addItem((item) =>
                    item
                        .setIcon('columns-3')
                        .setTitle('Add column')
                        .onClick(() => this.editColumn(board)),
                );
            menu.addItem((item) =>
                item
                    .setIcon('settings')
                    .setTitle('Global settings')
                    .onClick(() => new GlobalDialog(this.plugin).open()),
            );
            menu.addItem((item) =>
                item
                    .setIcon('refresh-cw')
                    .setTitle('Rescan vault')
                    .onClick(() => this.plugin.send({ type: 'ScanRequested', force: true })),
            );
            menu.addItem((item) =>
                item
                    .setIcon('import')
                    .setTitle('Import CardBoard settings')
                    .onClick(() => this.plugin.send({ type: 'ImportRequested' })),
            );
            menu.showAtMouseEvent(event);
        });
        tabs.scrollLeft = scroll;
        tabs.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }

    private renderColumn(
        container: HTMLElement,
        lane: Lane,
        board: Board,
        index: number,
        draggable: ReturnType<typeof reorderList>,
    ) {
        const { name, collapsed } = lane.column;
        const column = container.createEl('section', { cls: 'card-board-column' });
        column.toggleClass('collapsed', collapsed);
        const header = column.createDiv('cbneo-column-header');
        draggable(header, index, column);
        const title = header.createEl('button', {
            cls: 'cbneo-column-toggle',
            attr: { type: 'button', 'aria-expanded': !collapsed },
        });
        setIcon(title, collapsed ? 'chevron-right' : 'chevron-down');
        title.createSpan({ cls: 'cbneo-column-name', text: name });
        title.createSpan({ cls: 'cbneo-count', text: String(lane.tasks.length) });
        title.addEventListener('click', () => {
            this.plugin.send({
                type: 'SettingsChangeRequested',
                change: { type: 'ToggleColumn', boardId: board.id, index, name },
            });
        });
        const menu = (event: MouseEvent) => this.columnMenu(board, index, event);
        iconButton(header, 'ellipsis', 'Column options', menu);
        header.addEventListener('contextmenu', menu);
        if (collapsed) return;
        return column.createEl('ul', {
            cls: 'card-board-column-list',
            attr: { 'data-column': name, 'aria-label': name },
        });
    }

    private cards(list: HTMLElement, lane: Lane, context: CardContext, scroll: number) {
        if (!lane.tasks.length) {
            list.createEl('li', { cls: 'cbneo-no-cards', text: 'No tasks' });
            return;
        }
        const limit = this.model.limits.get(lane.column.name) ?? pageSize;
        for (const task of lane.tasks.slice(0, limit)) {
            renderCard(list, task, context);
        }
        if (lane.tasks.length > limit) {
            new ButtonComponent(list.createEl('li', { cls: 'cbneo-show-more' }))
                .setButtonText(`Show ${Math.min(pageSize, lane.tasks.length - limit)} more`)
                .onClick(() => this.dispatch({ type: 'MoreRequested', column: lane.column.name }));
        }
        list.scrollTop = scroll;
    }

    private moveColumn(board: Board, from: number, to: number) {
        this.plugin.send({
            type: 'SettingsChangeRequested',
            change: { type: 'MoveColumn', boardId: board.id, from, to, before: board.columns },
        });
    }

    private editColumn(board: Board, index = board.columns.length) {
        new ColumnDialog(
            this.app,
            board.columns,
            this.plugin.model.settings.globalSettings.defaultColumnNames,
            index,
            (column) =>
                this.plugin.save({
                    type: 'SaveColumn',
                    boardId: board.id,
                    before: board.columns,
                    index,
                    column,
                }),
        ).open();
    }

    private columnMenu(board: Board, index: number, event: MouseEvent) {
        event.preventDefault();
        const column = board.columns[index];
        if (!column) return;
        const menu = new Menu();
        menu.addItem((item) =>
            item
                .setTitle('Edit column')
                .setIcon('pencil')
                .onClick(() => this.editColumn(board, index)),
        );
        menu.addItem((item) =>
            item
                .setTitle('Move earlier')
                .setIcon('arrow-left')
                .setDisabled(!index)
                .onClick(() => this.moveColumn(board, index, index - 1)),
        );
        menu.addItem((item) =>
            item
                .setTitle('Move later')
                .setIcon('arrow-right')
                .setDisabled(index === board.columns.length - 1)
                .onClick(() => this.moveColumn(board, index, index + 1)),
        );
        menu.addSeparator();
        menu.addItem((item) =>
            item
                .setTitle('Remove column')
                .setIcon('trash-2')
                .setWarning(true)
                .onClick(() =>
                    confirmAction(
                        this.app,
                        'Remove column?',
                        `Remove “${column.name}” from this board? The tasks stay in their notes.`,
                        'Remove column',
                        () =>
                            this.plugin.save({
                                type: 'RemoveColumn',
                                boardId: board.id,
                                before: board.columns,
                                index,
                            }),
                    ),
                ),
        );
        menu.showAtMouseEvent(event);
    }
}
