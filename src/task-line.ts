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
const spans = /(`+).*?\1|\[\[.*?\]\]|%%(?:.*?%%|.*$)|<!--(?:.*?-->|.*$)/;
const linkLabel = /\[(?:\\.|[^[\]\\]|\[[^[\]]*\])*\]/;
const linkAddress = /(?:\((?:\\.|[^()\\]|\([^()]*\))*\)|\[[^\]]*\])/;
const metadata =
    /(?:@(?:due|completed|autocomplete)\([^()\s]+\)|\[[^[\]]+?::[ \t]*\d{4}-\d\d-\d\d\]|[📅✅][ \t]*\d{4}-\d\d-\d\d)(?=\s|$)/u;
const hashtag = /#[\p{L}\p{N}\p{M}\p{S}_/\-\u200d]+/u;
const pattern = new RegExp(
    `${spans.source}|${linkLabel.source}${linkAddress.source}|(?<!\\S)(?<token>${metadata.source}|${hashtag.source})`,
    'gu',
);

export function tokens(raw: string, field: string): Token[] {
    const found: Token[] = [];
    for (const match of raw.matchAll(pattern)) {
        const text = match.groups?.token;
        if (!text) continue;
        const span = { start: match.index, end: match.index + text.length };
        if (text.startsWith('#')) {
            if (!/^#\d+$/.test(text)) found.push({ ...span, kind: 'tag', value: text.slice(1) });
            continue;
        }
        if (text === '@autocomplete(true)' || text === '@autocomplete(false)') {
            found.push({ ...span, kind: 'autocomplete', value: text === '@autocomplete(true)' });
            continue;
        }
        if (text === '@due(none)') {
            found.push({ ...span, kind: 'due', value: null });
            continue;
        }
        const date = text.startsWith('@')
            ? text.slice(text.indexOf('(') + 1, -1)
            : text.match(/\d{4}-\d\d-\d\d(?=\]?$)/)?.[0];
        if (!date) continue;
        if (text.startsWith('@due(') || text.startsWith('[due::') || text.startsWith('📅')) {
            if (isDate(date)) found.push({ ...span, kind: 'due', value: date });
        } else if (
            text.startsWith('@completed(') ||
            text.startsWith('✅') ||
            text.startsWith('[completion::') ||
            text.startsWith(`[${field}::`)
        ) {
            const time = completionTime(date);
            if (time !== null) found.push({ ...span, kind: 'completed', value: time });
        }
    }
    return found;
}

/** Strip only recognized tokens and one adjoining separator, preserving the rest. */
export function withoutTokens(raw: string, remove: Token[]): string {
    let start = 0;
    let result = '';
    for (const token of remove) {
        const precedingSpace = token.start > start && /[ \t]/.test(raw.charAt(token.start - 1));
        result += raw.slice(start, token.start - Number(precedingSpace));
        start = token.end;
    }
    return result + raw.slice(start);
}

export function appendToken(raw: string, value: string): string {
    const index = raw.match(blockId)?.index ?? raw.trimEnd().length;
    return `${raw.slice(0, index)} ${value}${raw.slice(index)}`;
}

export function setMarker(raw: string, type: 'due' | 'completed', value: string, field: string): string {
    const clean = withoutTokens(
        raw,
        tokens(raw, field).filter((token) => token.kind === type),
    );
    return value ? appendToken(clean, value) : clean;
}

/** A null endpoint represents Untagged. Keep token spans relative to the task text. */
export function moveInlineTags(raw: string, from: string | null, to: string | null, field: string) {
    const prefix = taskPrefix.exec(raw)?.[0] ?? '';
    const content = raw.slice(prefix.length);
    const tags = tokens(content.replace(blockId, ''), field).filter((token) => token.kind === 'tag');
    const removeTags = (remove: Token[]) => {
        const remaining = withoutTokens(content, remove);
        // Keep the checkbox separator when the first token begins the task text.
        return prefix + (remove[0]?.start === 0 ? remaining.replace(/^[ \t]/, '') : remaining);
    };

    if (to === null) return { raw: removeTags(tags), removals: tags.map((tag) => `#${tag.value}`) };
    if (from === null) return { raw: appendToken(raw, `#${to}`), removals: [] };
    const source = tags.filter((tag) => tag.value.toLowerCase() === from.toLowerCase());
    const first = source[0];
    if (!first) return { raw, removals: [] };
    if (tags.some((tag) => tag.value.toLowerCase() === to.toLowerCase())) {
        return { raw: removeTags(source), removals: [] };
    }
    const remaining = withoutTokens(content, source.slice(1));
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
