import type { CardMovePlan } from '../card-move';
import type { Task } from '../markdown';

export interface CardMoveSource {
    task: Task;
    from: number;
}

let nextDragType = 0;

function onBackground(target: Element, event: MouseEvent) {
    if (target.closest('a, button, input')) return false;
    if (!target.closest('.card-board-card-title, .cbneo-notes')) return true;
    // Text blocks can span the full card width. Leave the space beside each line draggable.
    if (!target.matches('.card-board-card-title, .cbneo-notes, p')) return false;
    const range = target.ownerDocument.createRange();
    range.selectNodeContents(target);
    return !Array.from(range.getClientRects()).some(
        (rect) =>
            event.clientX >= rect.left &&
            event.clientX <= rect.right &&
            event.clientY >= rect.top &&
            event.clientY <= rect.bottom,
    );
}

export function cardDrag(
    status: HTMLElement,
    plan: (source: CardMoveSource, to: number) => CardMovePlan,
    move: (source: CardMoveSource, to: number) => void,
) {
    // DataTransfer types are readable during dragover. A different render or view
    // has a different type, and the payload contains no note or card information.
    const type = `application/x-card-board-neo-card-${++nextDragType}`;
    const lists = new Map<number, HTMLElement>();
    let pressed: HTMLElement | undefined;
    let active: { source: CardMoveSource; plans: Map<number, CardMovePlan> } | undefined;
    let hovered: HTMLElement | undefined;

    function leave() {
        hovered?.removeClass('cbneo-card-drop-hover', 'cbneo-card-drop-blocked');
        hovered = undefined;
        status.setText('');
    }

    function releasePress() {
        if (!pressed) return;
        const win = pressed.ownerDocument.defaultView;
        win?.removeEventListener('mouseup', releasePress, true);
        win?.removeEventListener('blur', releasePress);
        pressed.removeAttribute('draggable');
        pressed = undefined;
    }

    function clear() {
        releasePress();
        if (!active) return;
        active = undefined;
        leave();
        for (const list of lists.values()) list.removeClass('cbneo-card-drop-eligible');
    }

    function card(element: HTMLElement, source: CardMoveSource) {
        // A permanently draggable ancestor would intercept text selection in Chromium.
        element.addEventListener('mousedown', (event) => {
            clear();
            const win = element.ownerDocument.defaultView;
            if (event.button !== 0 || !win || !(event.target instanceof win.Element)) return;
            if (!onBackground(event.target, event)) return;
            pressed = element;
            element.draggable = true;
            // Mouse release or window blur can end the press while a native drag is still active.
            win.addEventListener('mouseup', releasePress, true);
            win.addEventListener('blur', releasePress);
        });
        element.addEventListener('dragstart', (event) => {
            if (pressed !== element || event.target !== element || !event.dataTransfer) return;
            const plans = new Map<number, CardMovePlan>();
            for (const [to, list] of lists) {
                const decision = plan(source, to);
                plans.set(to, decision);
                if (decision.type === 'Ready' || decision.type === 'NeedsConfirmation') {
                    list.addClass('cbneo-card-drop-eligible');
                }
            }
            active = { source, plans };
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData(type, 'card');
        });
        element.addEventListener('dragend', clear);
    }

    function column(list: HTMLElement, to: number) {
        lists.set(to, list);
        list.addEventListener('dragover', (event) => {
            if (!active || !event.dataTransfer?.types.includes(type)) return;
            const decision = active.plans.get(to);
            if (decision?.type === 'Ready' || decision?.type === 'NeedsConfirmation') {
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
            }
            if (hovered === list) return;
            leave();
            hovered = list;
            if (decision?.type === 'Blocked') {
                list.addClass('cbneo-card-drop-blocked');
                status.setText(decision.reason);
            } else if (decision?.type === 'Ready' || decision?.type === 'NeedsConfirmation') {
                list.addClass('cbneo-card-drop-hover');
            }
        });
        list.addEventListener('dragleave', (event) => {
            const related = event.relatedTarget;
            const win = list.ownerDocument.defaultView;
            if (hovered === list && !(win && related instanceof win.Node && list.contains(related))) leave();
        });
        list.addEventListener('drop', (event) => {
            if (!active || !event.dataTransfer?.types.includes(type)) return;
            const { source, plans } = active;
            const decision = plans.get(to);
            clear();
            if (decision?.type !== 'Ready' && decision?.type !== 'NeedsConfirmation') return;
            event.preventDefault();
            move(source, to);
        });
    }

    return { card, column, clear };
}
