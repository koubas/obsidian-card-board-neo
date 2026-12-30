import * as Equal from 'effect/Equal';
import { type CardMoveEdit, planCardMove } from './card-move';
import { isDate, timestamp } from './dates';
import { type ParseOptions, parseTasks, type Task } from './markdown';
import type { GlobalSettings } from './settings';
import { defaultDataview, setMarker, type TaskLine, taskPrefix } from './task-line';

export type Edit =
    | { type: 'toggle'; line: number }
    | { type: 'due'; date: string | null }
    | { type: 'delete' }
    | CardMoveEdit;

export type EditError = { _tag: 'StaleTask' | 'InvalidDueDate' | 'StaleCardMove'; message: string };
export type EditResult = { ok: true; markdown: string } | { ok: false; error: EditError };

export const staleTask: EditError = {
    _tag: 'StaleTask',
    message: 'This task changed in the note. Review the refreshed card and try again.',
};

export const staleCardMove: EditError = {
    _tag: 'StaleCardMove',
    message: 'This move is no longer available. Review the refreshed board and try again.',
};

export function completionMarker(now: Date, settings: GlobalSettings, dataview = defaultDataview): string {
    const time = timestamp(now, settings);
    const day = time.slice(0, 10);
    switch (settings.taskCompletionFormat) {
        case 'NoCompletion':
            return '';
        case 'ObsidianCardBoard':
            return `@completed(${time})`;
        case 'ObsidianTasks':
            return `✅ ${day}`;
        case 'ObsidianDataview':
            if (!dataview.tracking) return '';
            return dataview.emoji ? `✅ ${day}` : `[${dataview.field}:: ${day}]`;
    }
}

function dueMarker(date: string | null, settings: GlobalSettings, fileDate: string | null): string {
    if (date === null) return fileDate ? '@due(none)' : '';
    switch (settings.taskCompletionFormat) {
        case 'ObsidianDataview':
            return `[due:: ${date}]`;
        case 'ObsidianTasks':
            return `📅 ${date}`;
        default:
            return `@due(${date})`;
    }
}

export function findCurrentTask(markdown: string, snapshot: Task, options: ParseOptions): Task | undefined {
    const current = parseTasks(snapshot.path, markdown, options).find((task) => task.line === snapshot.line);
    return current?.raw === snapshot.raw ? current : undefined;
}

/** Keep the original line terminator for each line, including mixed CRLF and LF. */
function replaceLine(lines: string[], line: number, value: string) {
    lines[line] = value + (lines[line]?.endsWith('\r') ? '\r' : '');
}

/** Re-parse the current text inside Vault.process. Never patch a stale line by number alone. */
export function editMarkdown(
    markdown: string,
    snapshot: Task,
    edit: Edit,
    settings: GlobalSettings,
    now: Date,
    dataview = defaultDataview,
    options: ParseOptions = { fileDate: snapshot.fileDate, completionField: dataview.field },
): EditResult {
    const current = findCurrentTask(markdown, snapshot, options);
    if (!current) return { ok: false, error: staleTask };

    const lines = markdown.split('\n');
    function toggle(task: TaskLine) {
        const raw = task.raw.replace(taskPrefix, (prefix: string) =>
            prefix.replace(/\[[ xX]\]/, task.done ? '[ ]' : '[x]'),
        );
        replaceLine(
            lines,
            task.line,
            setMarker(
                raw,
                'completed',
                task.done ? '' : completionMarker(now, settings, dataview),
                dataview.field,
            ),
        );
    }

    switch (edit.type) {
        case 'move': {
            const plan = planCardMove(edit, current, options.completionField);
            if (plan.type === 'Blocked' || plan.type === 'NoChange' || plan.edit.raw !== edit.raw) {
                return { ok: false, error: staleCardMove };
            }
            const required = plan.type === 'NeedsConfirmation' ? plan.removals : undefined;
            if (!Equal.equals(required, edit.approvedRemovals)) return { ok: false, error: staleCardMove };
            replaceLine(lines, current.line, plan.edit.raw);
            break;
        }
        case 'delete':
            replaceLine(lines, current.line, `<del>${current.raw}</del>`);
            break;
        case 'due':
            if (edit.date !== null && !isDate(edit.date)) {
                return {
                    ok: false,
                    error: { _tag: 'InvalidDueDate', message: 'Enter a valid date in YYYY-MM-DD format.' },
                };
            }
            replaceLine(
                lines,
                current.line,
                setMarker(
                    current.raw,
                    'due',
                    dueMarker(edit.date, settings, current.fileDate),
                    dataview.field,
                ),
            );
            break;
        case 'toggle': {
            if (edit.line === current.line) {
                toggle(current);
                break;
            }
            const child = current.subtasks.find((task) => task.line === edit.line);
            if (!child || child.raw !== snapshot.subtasks.find((task) => task.line === edit.line)?.raw) {
                return { ok: false, error: staleTask };
            }
            toggle(child);
            if (
                current.autoComplete &&
                !current.done &&
                !child.done &&
                current.subtasks.every((task) => task === child || task.done)
            ) {
                toggle(current);
            }
            break;
        }
    }
    return { ok: true, markdown: lines.join('\n') };
}
