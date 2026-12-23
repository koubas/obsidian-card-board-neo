export const columnNames = {
    undated: 'Undated',
    today: 'Today',
    tomorrow: 'Tomorrow',
    future: 'Future',
    untagged: 'Untagged',
    otherTags: 'Other Tags',
    completed: 'Completed',
};
export const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const formats = {
    ObsidianCardBoard: 'CardBoard',
    ObsidianDataview: 'Dataview',
    ObsidianTasks: 'Tasks',
    NoCompletion: 'None',
};
export type CompletionFormat = keyof typeof formats;
export type Preset = 'date' | 'tag' | 'empty';
export type DefaultNames = Record<keyof typeof columnNames, string>;
export type Filter = { tag: 'fileFilter' | 'pathFilter' | 'tagFilter'; data: string };
export type DateRange =
    { tag: 'before' | 'after'; data: number } | { tag: 'between'; data: { from: number; to: number } };

export type Column = {
    name: string;
    collapsed: boolean;
} & (
    | { kind: 'dated'; range: DateRange }
    | { kind: 'namedTag'; tag: string }
    | { kind: 'completed'; limit: number }
    | { kind: 'undated' | 'untagged' | 'otherTags' }
);

export interface Board {
    id: string;
    name: string;
    columns: Column[];
    filters: Filter[];
    filterPolarity: 'Allow' | 'Deny';
    filterScope: 'Both' | 'TopLevelOnly' | 'SubTasksOnly';
    showColumnTags: boolean;
    showFilteredTags: boolean;
}

export interface GlobalSettings {
    defaultColumnNames: DefaultNames;
    filters: Filter[];
    firstDayOfWeek: 'FromLocale' | (typeof weekdays)[number];
    ignoreFileNameDates: boolean;
    taskCompletionFormat: CompletionFormat;
    taskCompletionInLocalTime: boolean;
    taskCompletionShowUtcOffset: boolean;
}

export interface Settings {
    boardConfigs: Board[];
    globalSettings: GlobalSettings;
}

export function defaultSettings(): Settings {
    return {
        boardConfigs: [],
        globalSettings: {
            defaultColumnNames: {
                undated: '',
                today: '',
                tomorrow: '',
                future: '',
                untagged: '',
                otherTags: '',
                completed: '',
            },
            filters: [],
            firstDayOfWeek: 'FromLocale',
            ignoreFileNameDates: false,
            taskCompletionFormat: 'ObsidianCardBoard',
            taskCompletionInLocalTime: true,
            taskCompletionShowUtcOffset: true,
        },
    };
}

export function templateColumns(preset: Preset, defaults: DefaultNames): Column[] {
    const base = (key: keyof DefaultNames) => ({
        name: defaults[key].trim() || columnNames[key],
        collapsed: false,
    });
    const columns: Column[] = [];
    if (preset === 'date') {
        columns.push(
            { kind: 'undated', ...base('undated') },
            { kind: 'dated', ...base('today'), range: { tag: 'before', data: 1 } },
            { kind: 'dated', ...base('tomorrow'), range: { tag: 'between', data: { from: 1, to: 1 } } },
            { kind: 'dated', ...base('future'), range: { tag: 'after', data: 1 } },
        );
    } else if (preset === 'tag') {
        columns.push({ kind: 'untagged', ...base('untagged') }, { kind: 'otherTags', ...base('otherTags') });
    }
    if (preset !== 'empty') columns.push({ kind: 'completed', ...base('completed'), limit: 10 });
    return columns;
}

export function newBoard(id: string, name: string, preset: Preset, defaults: DefaultNames): Board {
    return {
        id,
        name: name.trim(),
        columns: templateColumns(preset, defaults),
        filters: [],
        filterPolarity: 'Allow',
        filterScope: 'Both',
        showColumnTags: true,
        showFilteredTags: true,
    };
}

export function move<T>(items: T[], from: number, to: number): void {
    if (!Number.isInteger(from) || !Number.isInteger(to)) return;
    if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return;
    items.splice(to, 0, ...items.splice(from, 1));
}

export function cleanTag(value: string): string {
    return value.trim().replace(/^#/, '');
}

export function validTag(value: string): boolean {
    return /^(?!\d+\/?$)[\p{L}\p{N}\p{M}\p{S}_\-\u200d]+(?:\/[\p{L}\p{N}\p{M}\p{S}_\-\u200d]+)*\/?$/u.test(
        value,
    );
}

export function pathKey(value: string): string {
    return value.replaceAll('\\', '/').split('/').filter(Boolean).join('/');
}

export function matchesPath(path: string, filter: Filter): boolean {
    const target = pathKey(filter.data);
    if (filter.tag === 'fileFilter') return pathKey(path) === target;
    return filter.tag === 'pathFilter' && (!target || pathKey(path).startsWith(`${target}/`));
}

export function renameFilters(settings: Settings, from: string, to: string): boolean {
    let changed = false;
    for (const { filters } of [settings.globalSettings, ...settings.boardConfigs]) {
        for (const filter of filters) {
            if (filter.tag === 'tagFilter') continue;
            const path = pathKey(filter.data);
            if (path === from || path.startsWith(`${from}/`)) {
                filter.data = to + path.slice(from.length);
                changed = true;
            }
        }
    }
    return changed;
}
