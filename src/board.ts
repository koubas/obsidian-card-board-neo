import { inRange } from './dates';
import type { Task } from './markdown';
import { type Board, type Column, cleanTag, matchesPath } from './settings';

export interface Lane {
    column: Column;
    tasks: Task[];
}

export function matchesTag(tag: string, value: string): boolean {
    const actual = tag.toLowerCase();
    const query = cleanTag(value).toLowerCase();
    if (query.endsWith('/')) return actual.startsWith(query) || actual === query.slice(0, -1);
    return actual === query;
}

export function allTags(task: Task): string[] {
    return [...new Set([...task.tags, ...task.subtasks.flatMap((child) => child.tags)])];
}

export function hiddenTags(board: Board): Set<string> {
    const hidden = new Set<string>();
    if (!board.showColumnTags) {
        for (const column of board.columns) {
            if (column.kind === 'namedTag') hidden.add(cleanTag(column.tag));
        }
    }
    if (!board.showFilteredTags) {
        for (const filter of board.filters) {
            if (filter.tag === 'tagFilter') hidden.add(cleanTag(filter.data));
        }
    }
    return hidden;
}

export function highlight(task: Task, today: string): 'critical' | 'important' | 'good' | '' {
    if (task.done || !task.due) return '';
    if (task.due === today) return 'important';
    return task.due < today ? 'critical' : 'good';
}

export function boardFilter(board: Board): (task: Task) => boolean {
    const paths = board.filters.filter((f) => f.tag !== 'tagFilter');
    const tags = board.filters.filter((f) => f.tag === 'tagFilter');
    const allow = board.filterPolarity === 'Allow';
    const matches = (tag: string) => tags.some((filter) => matchesTag(tag, filter.data));

    // The filesystem group and the tag group must both pass. Within each
    // group, any match is sufficient to allow (or deny) a task.
    return (task) => {
        if (paths.length && paths.some((filter) => matchesPath(task.path, filter)) !== allow) return false;
        if (!tags.length) return true;
        const parent = board.filterScope !== 'SubTasksOnly' && task.tags.some(matches);
        const children =
            board.filterScope !== 'TopLevelOnly' && task.subtasks.some((child) => child.tags.some(matches));
        return (parent || children) === allow;
    };
}

type Placement = 'open' | 'completed' | 'outside';

function placement(task: Task, column: Column, today: string, named: string[]): Placement {
    const state = task.done ? 'completed' : 'open';
    switch (column.kind) {
        case 'dated':
            return task.due && inRange(task.due, today, column.range) ? state : 'outside';
        case 'undated':
            return task.due ? 'outside' : state;
        case 'untagged':
            return task.tags.length || task.subtasks.some((child) => child.tags.length) ? 'outside' : state;
        case 'namedTag': {
            const matches = (tag: string) => matchesTag(tag, column.tag);
            const children = task.subtasks.filter((child) => child.tags.some(matches));
            if (!children.length) return task.tags.some(matches) ? state : 'outside';
            return children.every((child) => child.done) ? 'completed' : state;
        }
        case 'otherTags': {
            const unmatched = (tag: string) => !named.some((query) => matchesTag(tag, query));
            if (task.tags.some(unmatched)) return state;
            const children = task.subtasks.filter((child) => child.tags.some(unmatched));
            if (!children.length) return 'outside';
            return children.every((child) => child.done) ? 'completed' : state;
        }
        case 'completed':
            return 'outside';
    }
}

export function taskPlacement(board: Board, today: string): (task: Task) => number[] {
    const named = board.columns.flatMap((column) => (column.kind === 'namedTag' ? [column.tag] : []));
    const completed = board.columns.findIndex((column) => column.kind === 'completed');
    const allowed = boardFilter(board);
    return (task) => {
        const indices: number[] = [];
        if (!allowed(task)) return indices;
        let belongs = false;
        for (const [index, column] of board.columns.entries()) {
            const result = placement(task, column, today, named);
            if (result === 'outside') continue;
            belongs = true;
            if (result === 'open') indices.push(index);
        }
        // An unchecked parent may be finished if all its matching subtasks are done.
        if (belongs && !indices.length && completed !== -1) indices.push(completed);
        return indices;
    };
}

const byTitle = new Intl.Collator(undefined, { sensitivity: 'accent' });

function completion(task: Task): number {
    if (task.completedAt !== null) return task.completedAt;
    return task.subtasks.reduce((latest, child) => Math.max(latest, child.completedAt ?? 0), 0);
}

export function buildBoard(board: Board, tasks: Iterable<Task>, today: string): Lane[] {
    const lanes: Lane[] = board.columns.map((column) => ({ column, tasks: [] }));
    const place = taskPlacement(board, today);
    for (const task of tasks) {
        for (const index of place(task)) lanes[index]?.tasks.push(task);
    }

    for (const { column, tasks: cards } of lanes) {
        cards.sort((a, b) => {
            const order =
                column.kind === 'completed'
                    ? completion(b) - completion(a)
                    : (a.due ?? '').localeCompare(b.due ?? '');
            return (
                order || byTitle.compare(a.title, b.title) || a.path.localeCompare(b.path) || a.line - b.line
            );
        });
        if (column.kind === 'completed' && cards.length > column.limit) cards.length = column.limit;
    }
    return lanes;
}
