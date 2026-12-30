import type { CardMovePlan } from '../card-move';
import type { Task } from '../markdown';

export interface CardMoveSource {
    task: Task;
    from: number;
}

let nextDragType = 0;

export function cardDrag(
    status: HTMLElement,
    plan: (source: CardMoveSource, to: number) => CardMovePlan,
    move: (source: CardMoveSource, to: number) => void,
) {
    // DataTransfer types are readable during dragover. A different render or view
    // has a different type, and the payload contains no note or card information.
    const type = `application/x-card-board-neo-card-${++nextDragType}`;
    const lists = new Map<number, HTMLElement>();
    let active: { source: CardMoveSource; plans: Map<number, CardMovePlan> } | undefined;
    let hovered: HTMLElement | undefined;

    function leave() {
        hovered?.removeClass('cbneo-card-drop-hover', 'cbneo-card-drop-blocked');
        hovered = undefined;
        status.setText('');
    }

    function clear() {
        if (!active) return;
        active = undefined;
        leave();
        for (const list of lists.values()) list.removeClass('cbneo-card-drop-eligible');
    }

    function handle(button: HTMLButtonElement, source: CardMoveSource) {
        button.draggable = true;
        button.addEventListener('dragstart', (event) => {
            if (event.target !== button || !event.dataTransfer) return;
            clear();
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
        button.addEventListener('dragend', clear);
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

    return { handle, column, clear };
}
