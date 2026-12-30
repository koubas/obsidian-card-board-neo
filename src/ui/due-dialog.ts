import { ButtonComponent, moment, Setting, type TextComponent } from 'obsidian';
import { taskPlacement } from '../board';
import { addDays, isDate, monthGrid } from '../dates';
import type CardBoardPlugin from '../main';
import type { Task } from '../markdown';
import { type Board, weekdays } from '../settings';
import { Dialog, iconButton } from './shared';

const monthLabel = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export class DueDialog extends Dialog {
    private readonly plugin: CardBoardPlugin;
    private readonly board: Board;
    private readonly task: Task;

    constructor(plugin: CardBoardPlugin, board: Board, task: Task) {
        super(plugin.app);
        this.plugin = plugin;
        this.board = board;
        this.task = task;
        this.modalEl.addClass('cbneo-date-modal');
    }

    onOpen() {
        const today = this.plugin.model.today;
        const place = taskPlacement(this.board, today);
        const start = this.plugin.model.settings.globalSettings.firstDayOfWeek;
        const firstWeekday =
            start === 'FromLocale' ? moment.localeData().firstDayOfWeek() : weekdays.indexOf(start);
        let value = this.task.due ?? '';
        let month = value || today;
        let input: TextComponent;
        this.setTitle('Edit due date');
        this.contentEl.createDiv({ cls: 'cbneo-task-name', text: this.task.title });
        const field = new Setting(this.contentEl).setName('Due date').setDesc('Leave blank to clear.');
        const calendar = this.contentEl.createDiv('cbneo-calendar');
        const shortcuts = this.contentEl.createDiv('cbneo-shortcuts');
        const columns = new Setting(this.contentEl).setName('Containing columns');

        const select = (day: string) => {
            value = day;
            if (isDate(day)) month = day;
            input.setValue(value);
            render();
        };
        const render = () => {
            calendar.empty();
            const first = `${month.slice(0, 7)}-01`;
            const header = calendar.createDiv('cbneo-month');
            iconButton(header, 'chevron-left', 'Previous month', () => {
                month = addDays(first, -1);
                render();
            });
            header.createEl('strong', { text: monthLabel.format(new Date(first)) });
            iconButton(header, 'chevron-right', 'Next month', () => {
                month = addDays(first, 31);
                render();
            });
            const grid = calendar.createDiv('cbneo-days');
            for (let i = 0; i < 7; i++) grid.createSpan({ text: weekdays[(firstWeekday + i) % 7] });
            for (const day of monthGrid(month, firstWeekday)) {
                const button = grid.createEl('button', {
                    text: String(Number(day.slice(-2))),
                    attr: { type: 'button', 'aria-label': day, 'aria-pressed': value === day },
                });
                button.toggleClass('is-today', day === today);
                button.toggleClass('is-outside', !day.startsWith(first.slice(0, 7)));
                button.addEventListener('click', () => select(day));
            }
            const valid = !value || isDate(value);
            save.setDisabled(!valid);
            field.setErrorMessage(valid ? null : 'Use YYYY-MM-DD or clear the date.');
            const indices = valid ? place({ ...this.task, due: value || null }) : [];
            const names = indices.map((index) => this.board.columns[index]?.name);
            columns.setDesc(names.join(', ') || 'None');
        };

        field.addText((text) => {
            input = text;
            input
                .setPlaceholder('YYYY-MM-DD')
                .setValue(value)
                .onChange((raw) => {
                    value = raw.trim();
                    if (isDate(value)) month = value;
                    render();
                });
        });
        new ButtonComponent(shortcuts).setButtonText('Today').onClick(() => select(today));
        new ButtonComponent(shortcuts).setButtonText('Tomorrow').onClick(() => select(addDays(today, 1)));
        new ButtonComponent(shortcuts).setButtonText('Clear').onClick(() => select(''));
        const save = this.actions('Save', () =>
            this.plugin.request({
                type: 'TaskEditRequested',
                task: this.task,
                edit: { type: 'due', date: value || null },
            }),
        );
        render();
    }
}
