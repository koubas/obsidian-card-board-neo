import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';
import {
    AbstractInputSuggest,
    type App,
    ButtonComponent,
    Modal,
    Notice,
    Setting,
    setIcon,
    setTooltip,
} from 'obsidian';
import { filterChoices } from '../integrations';
import type { Filter } from '../settings';

const hasMessage = Schema.is(Schema.Struct({ message: Schema.String }));

export function reportError(error: unknown) {
    const reason = hasMessage(error)
        ? error.message
        : typeof error === 'string'
          ? error
          : 'Unexpected error.';
    new Notice(`CardBoard Neo: ${reason}`);
}

export function iconButton(
    parent: HTMLElement,
    icon: string,
    label: string,
    action: (event: MouseEvent) => void,
) {
    const button = parent.createEl('button', {
        cls: 'clickable-icon cbneo-icon',
        attr: { type: 'button', 'aria-label': label },
    });
    setIcon(button, icon);
    setTooltip(button, label);
    button.addEventListener('click', action);
    return button;
}

export class Dialog extends Modal {
    constructor(app: App) {
        super(app);
        this.modalEl.addClass('cbneo-modal');
    }

    protected actions(label: string, save: () => string | void | Promise<void>, destructive = false) {
        const footer = this.contentEl.createDiv('modal-button-container');
        const submit = new ButtonComponent(footer).setButtonText(label).setCta();
        if (destructive) submit.setDestructive();
        submit.onClick(async () => {
            submit.setDisabled(true);
            try {
                const issue = await save();
                if (typeof issue === 'string') {
                    submit.setDisabled(false);
                    reportError(issue);
                    return;
                }
                this.close();
            } catch (error) {
                submit.setDisabled(false);
                reportError(error);
            }
        });
        new ButtonComponent(footer).setButtonText('Cancel').onClick(() => this.close());
        return submit;
    }
}

export function confirmAction(
    app: App,
    title: string,
    message: string | ((content: HTMLElement) => void),
    label: string,
    action: () => void | Promise<void>,
) {
    class ConfirmDialog extends Dialog {
        onOpen() {
            this.setTitle(title);
            if (typeof message === 'string') this.contentEl.createEl('p', { text: message });
            else message(this.contentEl);
            this.actions(label, action, true);
        }
    }
    new ConfirmDialog(app).open();
}

export class FilterSuggest extends AbstractInputSuggest<string> {
    private readonly items: string[];

    constructor(app: App, input: HTMLInputElement, type: Filter['tag'], apply: (value: string) => void) {
        super(app, input);
        this.items = Effect.runSync(
            Effect.try(() => filterChoices(app, type)).pipe(Effect.catch(() => Effect.succeed([]))),
        );
        this.onSelect((value) => {
            this.setValue(value);
            apply(value);
            this.close();
        });
    }

    getSuggestions(query: string) {
        const needle = query.trim().replace(/^#/, '').toLowerCase();
        return this.items.filter((item) => item.toLowerCase().includes(needle)).slice(0, 60);
    }

    renderSuggestion(value: string, el: HTMLElement) {
        el.setText(value);
    }
}

/** Reordering is scoped to one list. Ignore drops originating in an editor or another board. */
export function reorderList(reorder: (from: number, to: number) => void) {
    let from: number | null = null;
    let over: HTMLElement | null = null;
    const reset = () => {
        over?.removeClass('cbneo-drop-target');
        over = null;
        from = null;
    };
    return (handle: HTMLElement, index: number, target = handle) => {
        handle.draggable = true;
        handle.addEventListener('dragstart', (event) => {
            from = index;
            if (event.dataTransfer) {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('application/x-card-board-neo', String(index));
            }
        });
        handle.addEventListener('dragend', reset);
        target.addEventListener('dragover', (event) => {
            if (from === null) return;
            event.preventDefault();
            if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
            if (over !== target) {
                over?.removeClass('cbneo-drop-target');
                over = target;
                if (from !== index) target.addClass('cbneo-drop-target');
            }
        });
        target.addEventListener('drop', (event) => {
            if (from === null) return;
            event.preventDefault();
            const source = from;
            reset();
            if (source !== index) reorder(source, index);
        });
    };
}

export function sortButtons(
    row: Setting,
    index: number,
    length: number,
    reorder: (from: number, to: number) => void,
) {
    row.addExtraButton((button) =>
        button
            .setIcon('arrow-up')
            .setTooltip('Move up')
            .setDisabled(index === 0)
            .onClick(() => reorder(index, index - 1)),
    );
    row.addExtraButton((button) =>
        button
            .setIcon('arrow-down')
            .setTooltip('Move down')
            .setDisabled(index === length - 1)
            .onClick(() => reorder(index, index + 1)),
    );
}
