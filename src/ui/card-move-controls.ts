import { ButtonComponent, Component, Setting } from 'obsidian';
import { moveColumnTag, planCardMove, unsupportedMove } from '../card-move';
import { staleCardMove } from '../edits';
import { dataviewOptions } from '../integrations';
import type CardBoardPlugin from '../main';
import type { Board } from '../settings';
import { cardDrag, type CardMoveSource } from './card-drag';
import { confirmAction, Dialog, reportError } from './shared';

export class CardMoveControls extends Component {
    private readonly plugin: CardBoardPlugin;
    private readonly board: Board;
    private readonly today: string;
    private readonly drag: ReturnType<typeof cardDrag>;
    private readonly field: string;
    private expired = false;

    constructor(plugin: CardBoardPlugin, board: Board, today: string, root: HTMLElement) {
        super();
        this.plugin = plugin;
        this.board = board;
        this.today = today;
        this.field = dataviewOptions(plugin.app).field;
        const status = root.createDiv({ cls: 'cbneo-card-drag-status', attr: { role: 'status' } });
        this.drag = cardDrag(
            status,
            (source, to) => this.plan(source, to),
            (source, to) => this.move(source, to),
        );
    }

    onunload() {
        this.expired = true;
        this.drag.clear();
    }

    handle(button: HTMLButtonElement, source: CardMoveSource) {
        if (moveColumnTag(this.board.columns[source.from]) !== undefined) this.drag.handle(button, source);
    }

    column(list: HTMLElement, index: number) {
        this.drag.column(list, index);
    }

    choose(source: CardMoveSource) {
        if (this.expired) return;
        const { board, plugin } = this;
        const plan = (to: number) => this.plan(source, to);
        const choose = (to: number) => this.move(source, to);
        class MoveDialog extends Dialog {
            onOpen() {
                this.setTitle('Move to column');
                this.contentEl.createDiv({ cls: 'cbneo-task-name', text: source.task.title });
                if (moveColumnTag(board.columns[source.from]) === undefined) {
                    this.contentEl.createEl('p', { text: unsupportedMove });
                } else {
                    let hasOptions = false;
                    for (const [index, column] of board.columns.entries()) {
                        const decision = plan(index);
                        if (decision.type === 'NoChange') continue;
                        hasOptions = true;
                        const row = new Setting(this.contentEl).setName(column.name);
                        if (decision.type === 'Blocked') {
                            row.setDesc(decision.reason);
                        } else {
                            row.addButton((button) => {
                                button.setButtonText('Move').onClick(() => {
                                    this.close();
                                    choose(index);
                                });
                                button.buttonEl.setAttribute('aria-label', `Move to ${column.name}`);
                            });
                        }
                    }
                    if (!hasOptions)
                        this.contentEl.createEl('p', { text: 'There are no other columns to move to.' });
                }
                const footer = this.contentEl.createDiv('modal-button-container');
                new ButtonComponent(footer).setButtonText('Cancel').onClick(() => this.close());
            }
        }
        new MoveDialog(plugin.app).open();
    }

    private plan({ task, from }: CardMoveSource, to: number) {
        return planCardMove({ board: this.board, from, to, today: this.today }, task, this.field);
    }

    private move(source: CardMoveSource, to: number) {
        if (this.expired) {
            reportError(staleCardMove);
            return;
        }
        const { task } = source;
        const decision = this.plan(source, to);
        if (decision.type === 'NoChange') return;
        if (decision.type === 'Blocked') {
            reportError(decision.reason);
            return;
        }
        const submit = async (approvedRemovals?: string[]) => {
            if (this.expired) throw new Error(staleCardMove.message);
            await this.plugin.request({
                type: 'TaskEditRequested',
                task,
                edit: { ...decision.edit, approvedRemovals },
            });
        };
        if (decision.type === 'NeedsConfirmation') {
            confirmAction(
                this.plugin.app,
                'Remove tags?',
                `Move “${task.title}” to “${this.board.columns[to]?.name}” and remove ${decision.removals.join(', ')}?`,
                'Remove tags and move',
                () => submit(decision.removals),
            );
        } else {
            void submit().catch(reportError);
        }
    }
}
