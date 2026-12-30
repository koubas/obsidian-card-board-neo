import { completionTime, isDate } from './dates';

export interface TaskLine {
    /** Zero-based, including any frontmatter, like an Obsidian editor position. */
    line: number;
    raw: string;
    title: string;
    done: boolean;
    completedAt: number | null;
    due: string | null;
    autoComplete: boolean;
    inlineTags: string[];
    tags: string[];
}

export interface DataviewOptions {
    field: string;
    tracking: boolean;
    emoji: boolean;
}

export const defaultDataview: DataviewOptions = { field: 'completion', tracking: true, emoji: false };
export const taskPrefix = /^([ \t]*[-+*][ \t]+)\[([ xX])\][ \t]+/;
export const blockId = /[ \t]+\^[a-zA-Z0-9-]+[ \t]*$/;

type Token = { start: number; end: number } & (
    | { kind: 'tag'; value: string }
    | { kind: 'due'; value: string | null }
    | { kind: 'completed'; value: number }
    | { kind: 'autocomplete'; value: boolean }
);

// Consume Markdown spans first, so examples in code and link labels stay literal
// even when we later remove a date from the same line.
const spans = /(`+).*?\1|\[\[.*?\]\]|%%.*?%%|<!--.*?-->|(?<comment>%%|<!--)/;
const link = /\[(?:\\.|[^[\]\\]|\[[^[\]]*\])*\](?:\[[^\]]*\]|(?<address>\([ \t]*))/;
const metadata =
    /(?:@(?:due|completed|autocomplete)\([^()\s]+\)|\[[^[\]]+?::[ \t]*\d{4}-\d\d-\d\d\]|[📅✅][ \t]*\d{4}-\d\d-\d\d)(?=\s|$)/u;
const hashtag = /#(?:(?!<!--)[\p{L}\p{N}\p{M}\p{S}_/\-\u200d])+/u;
const pattern = new RegExp(
    `${spans.source}|${link.source}|(?<!\\S)(?<token>${metadata.source}|${hashtag.source})`,
    'gu',
);

// The opening parenthesis was consumed by `link`. Escapes, angle-bracket
// destinations and quoted titles can contain literal parentheses.
function linkEnd(raw: string, start: number): number | undefined {
    let depth = 1;
    let quote = '';
    for (let i = start; i < raw.length; i++) {
        const char = raw.charAt(i);
        if (char === '\\') {
            i++;
        } else if (quote) {
            if (char === quote) quote = '';
        } else if (char === '<' && i === start) {
            quote = '>';
        } else if ((char === '"' || char === "'") && /\s/.test(raw.charAt(i - 1))) {
            quote = char;
        } else if (char === '(') {
            depth++;
        } else if (char === ')') {
            depth--;
            if (!depth) return i + 1;
        }
    }
    return undefined;
}

function scan(raw: string, field: string) {
    const parts: Token[] = [];
    const scanner = new RegExp(pattern);
    for (let match = scanner.exec(raw); match; match = scanner.exec(raw)) {
        if (match.groups?.comment) return { parts, commentStart: match.index };
        if (match.groups?.address) {
            // An unfinished link must not hide real tags later on the line.
            scanner.lastIndex = linkEnd(raw, scanner.lastIndex) ?? match.index + 1;
            continue;
        }
        const text = match.groups?.token;
        if (!text) continue;
        const span = { start: match.index, end: match.index + text.length };
        if (text.startsWith('#')) {
            if (!/^#\d+$/.test(text)) parts.push({ ...span, kind: 'tag', value: text.slice(1) });
            continue;
        }
        if (text === '@autocomplete(true)' || text === '@autocomplete(false)') {
            parts.push({ ...span, kind: 'autocomplete', value: text === '@autocomplete(true)' });
            continue;
        }
        if (text === '@due(none)') {
            parts.push({ ...span, kind: 'due', value: null });
            continue;
        }
        const date = text.startsWith('@')
            ? text.slice(text.indexOf('(') + 1, -1)
            : text.match(/\d{4}-\d\d-\d\d(?=\]?$)/)?.[0];
        if (!date) continue;
        if (text.startsWith('@due(') || text.startsWith('[due::') || text.startsWith('📅')) {
            if (isDate(date)) parts.push({ ...span, kind: 'due', value: date });
        } else if (
            text.startsWith('@completed(') ||
            text.startsWith('✅') ||
            text.startsWith('[completion::') ||
            text.startsWith(`[${field}::`)
        ) {
            const time = completionTime(date);
            if (time !== null) parts.push({ ...span, kind: 'completed', value: time });
        }
    }
    return { parts, commentStart: raw.length };
}

export function tokens(raw: string, field: string): Token[] {
    return scan(raw, field).parts;
}

/** Strip only recognized tokens and one adjoining separator, preserving the rest. */
export function withoutTokens(raw: string, remove: Token[], markerEnds?: ReadonlySet<number>): string {
    let start = 0;
    let retainedEnd = 0;
    let result = '';
    for (const token of remove) {
        const precedingSpace = token.start > start && /[ \t]/.test(raw.charAt(token.start - 1));
        const end = token.start - Number(precedingSpace);
        if (end > start) {
            result += raw.slice(start, end);
            retainedEnd = end;
        }
        // A run of removed tags must not join punctuation to a retained marker.
        if (markerEnds?.has(retainedEnd) && /\S/.test(raw.charAt(token.end))) {
            result += raw.charAt(retainedEnd);
        }
        start = token.end;
    }
    return result + raw.slice(start);
}

export function appendToken(
    raw: string,
    value: string,
    commentStart = scan(raw, defaultDataview.field).commentStart,
): string {
    const before = raw.slice(0, commentStart);
    const index = before.match(blockId)?.index ?? before.trimEnd().length;
    const separator = index === commentStart && commentStart < raw.length ? ' ' : '';
    return `${raw.slice(0, index)} ${value}${separator}${raw.slice(index)}`;
}

export function setMarker(raw: string, type: 'due' | 'completed', value: string, field: string): string {
    const { parts, commentStart } = scan(raw, field);
    const remove = parts.filter((token) => token.kind === type);
    // Insertion follows all existing tokens, so their original offsets still apply.
    const line = value ? appendToken(raw, value, commentStart) : raw;
    return withoutTokens(line, remove);
}

/** A null endpoint represents Untagged. Keep token spans relative to the task text. */
export function moveInlineTags(raw: string, from: string | null, to: string | null, field: string) {
    if (from === null && to !== null) return { raw: appendToken(raw, `#${to}`), removals: [] };
    const prefix = taskPrefix.exec(raw)?.[0] ?? '';
    const content = raw.slice(prefix.length);
    const parts = tokens(content.replace(blockId, ''), field);
    const tags = parts.filter((token) => token.kind === 'tag');
    const markerEnds = new Set(parts.filter((token) => token.kind !== 'tag').map((token) => token.end));
    const removeTags = (remove: Token[]) => {
        const remaining = withoutTokens(content, remove, markerEnds);
        // Keep the checkbox separator when the first token begins the task text.
        return prefix + (remove[0]?.start === 0 ? remaining.replace(/^[ \t]/, '') : remaining);
    };

    if (to === null) return { raw: removeTags(tags), removals: tags.map((tag) => `#${tag.value}`) };
    const sourceTag = from?.toLowerCase();
    const source = tags.filter((tag) => tag.value.toLowerCase() === sourceTag);
    const first = source[0];
    if (!first) return { raw, removals: [] };
    if (tags.some((tag) => tag.value.toLowerCase() === to.toLowerCase())) {
        return { raw: removeTags(source), removals: [] };
    }
    const remaining = withoutTokens(content, source.slice(1), markerEnds);
    return {
        raw: `${prefix}${remaining.slice(0, first.start)}#${to}${remaining.slice(first.end)}`,
        removals: [],
    };
}

export function parseLine(
    raw: string,
    line: number,
    fileDate: string | null,
    fileTags: string[],
    field: string,
): TaskLine | null {
    const match = taskPrefix.exec(raw);
    if (!match) return null;
    const done = match[2] !== ' ';
    const content = raw.replace(blockId, '').slice(match[0].length);
    const parts = tokens(content, field);
    const title = withoutTokens(content, parts).trim();
    if (!title) return null;
    let due = fileDate;
    let completedAt: number | null = null;
    let autoComplete = false;
    const tags = new Set<string>();
    for (const token of parts) {
        switch (token.kind) {
            case 'tag':
                tags.add(token.value);
                break;
            case 'due':
                due = token.value;
                break;
            case 'completed':
                if (done) completedAt ??= token.value;
                break;
            case 'autocomplete':
                autoComplete = token.value;
                break;
        }
    }
    const inlineTags = [...tags];
    for (const tag of fileTags) tags.add(tag);
    return { raw, line, title, done, due, completedAt, autoComplete, inlineTags, tags: [...tags].sort() };
}
