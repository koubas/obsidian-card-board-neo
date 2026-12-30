import * as Schema from 'effect/Schema';
import { cleanTag } from './settings';
import { defaultDataview, parseLine, type TaskLine } from './task-line';

export interface Task extends TaskLine {
    path: string;
    fileDate: string | null;
    propertyTags: string[];
    subtasks: TaskLine[];
    notes: string;
}

export interface ParseOptions {
    fileDate?: string | null;
    completionField?: string;
    parseYaml?: (yaml: string) => unknown;
}

const hasTags = Schema.is(
    Schema.Struct({
        tags: Schema.Union([Schema.String, Schema.Array(Schema.Unknown)]),
    }),
);
const isString = Schema.is(Schema.String);

export function propertyTags(frontmatter: unknown): string[] {
    if (!hasTags(frontmatter)) return [];
    const { tags } = frontmatter;
    const items = typeof tags === 'string' ? tags.split(/[,\s]+/) : tags;
    return items.filter(isString).map(cleanTag).filter(Boolean);
}

function properties(lines: string[], parseYaml: ParseOptions['parseYaml']) {
    const start = lines.findIndex((line) => line.trim().length > 0);
    if (lines[start]?.trim() === '---') {
        const end = lines.findIndex((line, i) => i > start && /^(---|\.\.\.)\s*$/.test(line));
        if (end > start) {
            let tags: string[] = [];
            try {
                tags = propertyTags(parseYaml?.(lines.slice(start + 1, end).join('\n')));
            } catch {
                // A broken property must not turn YAML examples into editable tasks.
            }
            return { firstLine: end + 1, tags };
        }
    }
    return { firstLine: 0, tags: [] };
}

function noteBody(lines: string[]): string {
    let indent = Infinity;
    for (const line of lines) {
        if (line.trim()) indent = Math.min(indent, line.search(/\S/));
    }
    return lines
        .map((line) => line.slice(indent))
        .join('\n')
        .trim();
}

export function parseTasks(path: string, markdown: string, options: ParseOptions = {}): Task[] {
    const lines = markdown.split(/\r?\n/);
    const { firstLine, tags } = properties(lines, options.parseYaml);
    const fileDate = options.fileDate ?? null;
    const field = options.completionField ?? defaultDataview.field;
    const tasks: Task[] = [];
    let parent: Task | null = null;
    let notes: string[] = [];
    let fence = '';
    let commentEnd = '';

    function finish() {
        if (parent) parent.notes = noteBody(notes);
        notes = [];
        parent = null;
    }

    for (const [i, raw] of lines.entries()) {
        if (i < firstLine) continue;
        const line = raw.trimStart();
        const indented = raw.length > line.length;
        if (fence) {
            if (parent) notes.push(raw);
            if (line.startsWith(fence) && !line.slice(fence.length).trim().replaceAll(fence.charAt(0), ''))
                fence = '';
            continue;
        }
        if (commentEnd) {
            if (line.includes(commentEnd)) commentEnd = '';
            continue;
        }
        if (!line) {
            if (parent) notes.push('');
            continue;
        }
        if (!indented) finish();
        const marker = /^(`{3,}|~{3,})/.exec(line)?.[0];
        if (marker) {
            fence = marker;
            if (parent) notes.push(raw);
            continue;
        }
        if (line.startsWith('%%') || line.startsWith('<!--')) {
            const end = line.startsWith('%%') ? '%%' : '-->';
            if (!line.includes(end, 2)) commentEnd = end;
            continue;
        }
        if (indented && !parent) continue;
        const task = parseLine(raw, i, fileDate, tags, field);
        if (parent) {
            if (task) parent.subtasks.push(task);
            else notes.push(raw);
        } else if (task) {
            parent = { ...task, path, fileDate, propertyTags: tags, subtasks: [], notes: '' };
            tasks.push(parent);
        }
    }
    finish();
    return tasks;
}
