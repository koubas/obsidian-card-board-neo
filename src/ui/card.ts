import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as FiberSet from 'effect/FiberSet';
import * as Scope from 'effect/Scope';
import { type App, Component, type HoverParent, MarkdownRenderer, Menu, setIcon, setTooltip } from 'obsidian';
import { allTags, highlight } from '../board';
import type CardBoardPlugin from '../main';
import type { Task } from '../markdown';
import { isPending } from '../model';
import type { Board } from '../settings';
import type { TaskLine } from '../task-line';
import type { CardMoveControls } from './card-move-controls';
import { DueDialog } from './due-dialog';
import { confirmAction, iconButton, reportError } from './shared';

const dueLabel = new Intl.DateTimeFormat('en', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
});

export interface CardContext {
    plugin: CardBoardPlugin;
    board: Board;
    today: string;
    hidden: ReadonlySet<string>;
    component: CardRenderer;
    hoverParent: HoverParent;
    moves: CardMoveControls;
    columnIndex: number;
}

// One child component per board render. Replacing it unloads Obsidian's Markdown
// children and interrupts all remaining renders for the old DOM together.
export class CardRenderer extends Component {
    private readonly scope = Scope.makeUnsafe();
    private readonly fork = Effect.runSync(
        Scope.provide(this.scope)(FiberSet.makeRuntime<never, void, never>()),
    );
    private readonly app: App;

    constructor(app: App) {
        super();
        this.app = app;
    }

    markdown(element: HTMLElement, value: string, path: string) {
        if (!/[*_~`#[\]<>|=$\n\\]/.test(value)) {
            element.setText(value);
            return;
        }
        this.fork(
            Effect.tryPromise(() => MarkdownRenderer.render(this.app, value, element, path, this)).pipe(
                Effect.catch(() => Effect.sync(() => element.setText(value))),
            ),
        );
    }

    onunload() {
        Effect.runFork(Scope.close(this.scope, Exit.void));
    }
}

function renderTags(parent: HTMLElement, tags: string[], hidden: ReadonlySet<string>) {
    for (const tag of tags) {
        if (hidden.has(tag)) continue;
        const label = `#${tag}`;
        parent.createEl('a', {
            cls: 'tag',
            href: label,
            text: label,
            attr: { 'aria-label': `Search for ${label}` },
        });
    }
}

function taskRow(ctx: CardContext, parent: HTMLElement, task: Task, line: TaskLine) {
    const row = parent.createDiv('cbneo-row');
    row.toggleClass('is-checked', line.done);
    const checkbox = row.createEl('input', {
        cls: 'task-list-item-checkbox',
        type: 'checkbox',
        attr: { 'aria-label': `${line.done ? 'Reopen' : 'Complete'} ${line.title}` },
    });
    checkbox.checked = line.done;
    checkbox.disabled = isPending(ctx.plugin.model, task.path, line.line);
    checkbox.addEventListener('change', () => {
        checkbox.disabled = true;
        void ctx.plugin
            .request({ type: 'TaskEditRequested', task, edit: { type: 'toggle', line: line.line } })
            .catch((error: unknown) => {
                checkbox.disabled = false;
                checkbox.checked = line.done;
                reportError(error);
            });
    });
    const label = row.createDiv('cbneo-label');
    const title = label.createDiv('card-board-card-title');
    title.setAttr('dir', 'auto');
    ctx.component.markdown(title, line.title, task.path);
    if (line !== task) renderTags(label, line.inlineTags, ctx.hidden);
}

function closest(root: HTMLElement, target: EventTarget | null, selector: string) {
    const win = root.ownerDocument.defaultView;
    if (!(target instanceof Element || (win && target instanceof win.Element))) return null;
    const match = target.closest(selector);
    return match && root.contains(match) ? match : null;
}

function wireLinks(ctx: CardContext, root: HTMLElement, task: Task) {
    const { app, manifest } = ctx.plugin;
    root.addEventListener('mouseover', (event) => {
        const target = closest(root, event.target, '.internal-link, .cbneo-source');
        const related = event.relatedTarget;
        const win = root.ownerDocument.defaultView;
        if (
            !target ||
            ((related instanceof Node || (win && related instanceof win.Node)) && target.contains(related))
        )
            return;
        const linktext = target.classList.contains('cbneo-source')
            ? task.path
            : (target.getAttribute('data-href') ?? target.getAttribute('href'));
        if (linktext)
            app.workspace.trigger('hover-link', {
                event,
                source: manifest.id,
                targetEl: target,
                hoverParent: ctx.hoverParent,
                linktext,
                sourcePath: task.path,
            });
    });
    root.addEventListener(
        'click',
        (event) => {
            const link = closest(root, event.target, '.internal-link, a.tag');
            if (!link) return;
            event.preventDefault();
            event.stopPropagation();
            const href = link.getAttribute('data-href') ?? link.getAttribute('href');
            if (!href) return;
            if (link.classList.contains('tag'))
                ctx.plugin.send({ type: 'TagClicked', tag: href.replace(/^#/, '') });
            else ctx.plugin.send({ type: 'LinkClicked', href, sourcePath: task.path });
        },
        true,
    );
}

export function renderCard(parent: HTMLElement, task: Task, ctx: CardContext) {
    const { plugin, board, today } = ctx;
    const sourceColumn = { task, from: ctx.columnIndex };
    const move = () => ctx.moves.choose(sourceColumn);
    const open = () => plugin.send({ type: 'SourceRequested', path: task.path, line: task.line });
    const due = () => new DueDialog(plugin, board, task).open();
    const remove = () =>
        confirmAction(
            plugin.app,
            'Delete card?',
            (content) => {
                const message = content.createEl('p');
                message.append('Press Delete card to confirm you want to delete “');
                message.createEl('strong', { text: task.title, attr: { dir: 'auto' } });
                message.append(
                    '”. The task and its subtasks will stay in your note. The task line will be enclosed in ',
                );
                message.createEl('code', { text: '<del>' });
                message.append(' tags.');
            },
            'Delete card',
            () => plugin.request({ type: 'TaskEditRequested', task, edit: { type: 'delete' } }),
        );

    const card = parent.createEl('li', {
        cls: 'card-board-card',
        attr: {
            'data-tags': allTags(task)
                .map((tag) => tag.replaceAll('/', '-'))
                .join(' '),
            'data-path': task.path,
            'data-line': task.line,
        },
    });
    card.createDiv({ cls: `card-board-card-highlight-area ${highlight(task, today)}` });
    const body = card.createDiv('cbneo-card-body');
    const tags = body.createDiv('cbneo-tags');
    renderTags(tags, task.tags, ctx.hidden);
    taskRow(ctx, body, task, task);
    if (task.subtasks.length) {
        const children = body.createDiv('cbneo-subtasks');
        for (const child of task.subtasks) taskRow(ctx, children, task, child);
    }
    if (task.notes) {
        const notes = body.createDiv('cbneo-notes markdown-rendered');
        notes.setAttr('dir', 'auto');
        ctx.component.markdown(notes, task.notes, task.path);
    }
    const footer = body.createDiv('cbneo-card-footer');
    const dateButton = iconButton(footer, 'calendar-days', 'Edit due date', due);
    if (task.due) {
        dateButton.addClass('cbneo-due');
        dateButton.createSpan({ text: dueLabel.format(new Date(task.due)) });
        setTooltip(dateButton, `Due ${task.due}`);
    }
    const source = footer.createEl('button', {
        cls: 'clickable-icon cbneo-icon cbneo-source',
        attr: { type: 'button' },
    });
    setIcon(source, 'file-pen-line');
    source.createSpan({ text: task.path.split('/').pop()?.replace(/\.md$/i, '') });
    setTooltip(source, `Open ${task.path} at line ${task.line + 1}`);
    source.addEventListener('click', open);
    iconButton(footer, 'trash-2', 'Delete card', remove);
    ctx.moves.card(card, sourceColumn);
    wireLinks(ctx, card, task);
    card.addEventListener('contextmenu', (event) => {
        if (closest(card, event.target, 'a')) return;
        event.preventDefault();
        const menu = new Menu();
        menu.addItem((item) => item.setIcon('arrow-right-left').setTitle('Move to column').onClick(move));
        menu.addItem((item) => item.setIcon('calendar-days').setTitle('Edit due date').onClick(due));
        menu.addItem((item) => item.setIcon('file-pen-line').setTitle('Open source note').onClick(open));
        menu.addSeparator();
        menu.addItem((item) =>
            item.setIcon('trash-2').setTitle('Delete card').setWarning(true).onClick(remove),
        );
        menu.showAtMouseEvent(event);
    });
    return card;
}
