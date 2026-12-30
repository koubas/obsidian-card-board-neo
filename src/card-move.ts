import { boardFilter, matchesTag, taskPlacement } from './board';
import type { Task } from './markdown';
import { type Board, cleanTag, type Column, validTag } from './settings';
import { defaultDataview, moveInlineTags, parseLine } from './task-line';

export interface CardMove {
    board: Board;
    from: number;
    to: number;
    today: string;
}

export interface CardMoveEdit extends CardMove {
    type: 'move';
    raw: string;
    approvedRemovals?: string[];
}

export type CardMovePlan =
    | { type: 'NoChange' }
    | { type: 'Blocked'; reason: string }
    | { type: 'Ready'; edit: CardMoveEdit }
    | { type: 'NeedsConfirmation'; edit: CardMoveEdit; removals: string[] };

export function moveColumnTag(column: Column | undefined): string | null | undefined {
    if (!column || column.collapsed) return undefined;
    if (column.kind === 'untagged') return null;
    if (column.kind === 'namedTag') {
        const tag = cleanTag(column.tag);
        if (validTag(tag) && !tag.endsWith('/')) return tag;
    }
    return undefined;
}

export const unsupportedMove = 'Cards can move only between expanded columns for exact tags or Untagged.';

export function planCardMove(move: CardMove, task: Task, field = defaultDataview.field): CardMovePlan {
    const { board, from, to, today } = move;
    const source = moveColumnTag(board.columns[from]);
    const target = moveColumnTag(board.columns[to]);
    if (source === undefined || target === undefined) return { type: 'Blocked', reason: unsupportedMove };
    if (from === to || source?.toLowerCase() === target?.toLowerCase()) return { type: 'NoChange' };

    const place = taskPlacement(board, today);
    if (!place(task).includes(from)) {
        return { type: 'Blocked', reason: 'The card is no longer in the source column.' };
    }
    const { raw, removals } = moveInlineTags(task.raw, source, target, field);
    const line = parseLine(raw, task.line, task.fileDate, task.propertyTags, field);
    if (!line) return { type: 'Blocked', reason: 'Removing these tags would leave no task title.' };
    const candidate = { ...task, ...line };
    const columns = place(candidate);
    if (columns.includes(from) || !columns.includes(to)) {
        const blocks = (tags: string[]) =>
            target === null
                ? tags.length > 0
                : source !== null && tags.some((tag) => matchesTag(tag, source));
        if (blocks(task.propertyTags)) {
            const tag = target === null ? 'tags' : `#${source}`;
            return { type: 'Blocked', reason: `The note properties still supply ${tag}.` };
        }
        if (task.subtasks.some((child) => blocks(child.inlineTags))) {
            const tag = target === null ? 'tags' : `#${source}`;
            return { type: 'Blocked', reason: `A subtask still supplies ${tag}.` };
        }
        if (!boardFilter(board)(candidate)) {
            return { type: 'Blocked', reason: 'This move would exclude the task under the board filters.' };
        }
        if (columns.includes(from)) {
            return { type: 'Blocked', reason: 'The task would still appear in the source column.' };
        }
        if (target !== null && candidate.tags.some((tag) => matchesTag(tag, target))) {
            return { type: 'Blocked', reason: 'The destination would treat the task as complete.' };
        }
        return { type: 'Blocked', reason: 'The task would not appear in the destination column.' };
    }

    const edit: CardMoveEdit = { type: 'move', board, from, to, today, raw };
    return removals.length > 1 ? { type: 'NeedsConfirmation', edit, removals } : { type: 'Ready', edit };
}
