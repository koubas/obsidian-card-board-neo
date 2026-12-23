import { isDate, timestamp } from './dates';
import { parseTasks, type Task } from './markdown';
import type { GlobalSettings } from './settings';
import {
    blockId,
    type DataviewOptions,
    defaultDataview,
    type TaskLine,
    taskPrefix,
    tokens,
    withoutTokens,
} from './task-line';

export type Edit =
    { type: 'toggle'; line: number } | { type: 'due'; date: string | null } | { type: 'delete' };

export type EditError = { _tag: 'StaleTask' | 'InvalidDueDate'; message: string };
export type EditResult = { ok: true; markdown: string } | { ok: false; error: EditError };

export const staleTask: EditError = {
    _tag: 'StaleTask',
    message: 'This task changed in the note. Review the refreshed card and try again.',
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

function setMarker(
    line: string,
    type: 'due' | 'completed',
    value: string,
    dataview: DataviewOptions,
): string {
    const remove = tokens(line, dataview.field).filter((token) => token.kind === type);
    const clean = withoutTokens(line, remove);
    if (!value) return clean;
    const index = clean.match(blockId)?.index ?? clean.trimEnd().length;
    return `${clean.slice(0, index)} ${value}${clean.slice(index)}`;
}

/** Re-parse the current text inside Vault.process. Never patch a stale line by number alone. */
export function editMarkdown(
    markdown: string,
    snapshot: Task,
    edit: Edit,
    settings: GlobalSettings,
    now: Date,
    dataview = defaultDataview,
): EditResult {
    const current = parseTasks(snapshot.path, markdown, {
        fileDate: snapshot.fileDate,
        completionField: dataview.field,
    }).find((task) => task.line === snapshot.line);
    if (!current || current.raw !== snapshot.raw) return { ok: false, error: staleTask };

    // Keep the original line terminator for each line, including mixed CRLF and LF.
    const lines = markdown.split('\n');
    function replace(task: TaskLine, value: string) {
        lines[task.line] = value + (lines[task.line]?.endsWith('\r') ? '\r' : '');
    }
    function toggle(task: TaskLine) {
        const raw = task.raw.replace(taskPrefix, (prefix: string) =>
            prefix.replace(/\[[ xX]\]/, task.done ? '[ ]' : '[x]'),
        );
        replace(
            task,
            setMarker(raw, 'completed', task.done ? '' : completionMarker(now, settings, dataview), dataview),
        );
    }

    switch (edit.type) {
        case 'delete':
            replace(current, `<del>${current.raw}</del>`);
            break;
        case 'due':
            if (edit.date !== null && !isDate(edit.date)) {
                return {
                    ok: false,
                    error: { _tag: 'InvalidDueDate', message: 'Enter a valid date in YYYY-MM-DD format.' },
                };
            }
            replace(
                current,
                setMarker(current.raw, 'due', dueMarker(edit.date, settings, current.fileDate), dataview),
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
