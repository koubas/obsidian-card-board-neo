import * as Result from 'effect/Result';
import {
    type Board,
    type Column,
    type DefaultNames,
    defaultSettings,
    type GlobalSettings,
    type Settings,
    templateColumns,
} from './settings';
import {
    decodeFile,
    hasVersion,
    type LegacyBoard,
    settingsVersion,
    type StoredColumn,
    type StoredGlobalSettings,
    supportedVersion,
} from './settings-schema';

export { settingsVersion };

// Keep CardBoard's envelope and tagged columns. Neo adds a stable command ID to each board.
export function encodeSettings(settings: Settings) {
    const boardConfigs = settings.boardConfigs.map((board) => ({
        ...board,
        columns: board.columns.map(({ kind, ...data }, index) => ({
            tag: kind,
            data: kind === 'completed' ? { ...data, index } : data,
        })),
    }));
    return { version: settingsVersion, data: { boardConfigs, globalSettings: settings.globalSettings } };
}

function migrateGlobal(fields: StoredGlobalSettings, version: string): GlobalSettings {
    const { others, otherTags, ...rest } = fields.defaultColumnNames ?? fields.columnNames ?? {};
    // Elm's pre-0.12 decoders used UTC without an offset, unlike a fresh installation.
    const modern = version === '0.12.0' || version === settingsVersion;
    return {
        defaultColumnNames: {
            ...defaultSettings().globalSettings.defaultColumnNames,
            ...rest,
            otherTags: otherTags ?? others ?? '',
        },
        filters: (fields.filters ?? []).filter((item) => item.tag !== 'tagFilter'),
        firstDayOfWeek: fields.firstDayOfWeek ?? 'FromLocale',
        ignoreFileNameDates: fields.ignoreFileNameDates ?? false,
        taskCompletionFormat: fields.taskCompletionFormat ?? fields.taskUpdateFormat ?? 'ObsidianCardBoard',
        taskCompletionInLocalTime: fields.taskCompletionInLocalTime ?? modern,
        taskCompletionShowUtcOffset: fields.taskCompletionShowUtcOffset ?? modern,
    };
}

function readColumn({ tag: kind, data }: StoredColumn): Column {
    const common = { name: data.name, collapsed: data.collapsed ?? false };
    switch (kind) {
        case 'dated':
            return { kind, ...common, range: data.range };
        case 'namedTag':
            return { kind, ...common, tag: data.tag };
        case 'completed':
            return { kind, ...common, limit: data.limit };
        default:
            return { kind, ...common };
    }
}

function legacyColumns(raw: LegacyBoard, defaults: DefaultNames): Column[] {
    const dated = raw.tag === 'dateBoardConfig';
    const { completedCount, collapsedColumns } = raw.data;
    const columns = templateColumns(dated ? 'date' : 'tag', defaults).filter((item) => {
        switch (item.kind) {
            case 'completed':
                item.limit = completedCount;
                return completedCount > 0;
            case 'undated':
                return dated && raw.data.includeUndated === true;
            case 'untagged':
                return !dated && raw.data.includeUntagged === true;
            case 'otherTags':
                return !dated && raw.data.includeOthers === true;
            default:
                return true;
        }
    });
    if (!dated) {
        const tags = raw.data.columns.map(
            ({ tag, displayTitle }): Column => ({
                kind: 'namedTag',
                tag,
                name: displayTitle,
                collapsed: false,
            }),
        );
        columns.splice(columns.length - Number(completedCount > 0), 0, ...tags);
    }
    for (const index of collapsedColumns ?? []) {
        const item = columns[index];
        if (item) item.collapsed = true;
    }
    return columns;
}

export type DecodeError = { _tag: 'InvalidSettings' | 'UnsupportedVersion'; message: string };
export type DecodedSettings =
    { ok: true; version: string; settings: Settings } | { ok: false; error: DecodeError };

export function decodeSettings(value: unknown): DecodedSettings {
    if (hasVersion(value) && !supportedVersion(value.version)) {
        return {
            ok: false,
            error: {
                _tag: 'UnsupportedVersion',
                message: `Unsupported CardBoard settings version: ${value.version}.`,
            },
        };
    }
    const parsed = decodeFile(value);
    if (Result.isFailure(parsed)) {
        return {
            ok: false,
            error: { _tag: 'InvalidSettings', message: `Invalid settings: ${parsed.failure.message}` },
        };
    }
    const { version, data } = parsed.success;
    const globalSettings = migrateGlobal(data.globalSettings ?? {}, version);
    // Deterministic IDs make a migration replayable. Never steal an existing hotkey.
    const reserved = new Set(data.boardConfigs.map((item) => ('tag' in item ? item.data.id : item.id)));
    const used = new Set<string>();
    let sequence = 0;
    const boardConfigs = data.boardConfigs.map((item): Board => {
        const legacy = 'tag' in item;
        const fields = legacy ? item.data : item;
        let id = fields.id;
        if (!id || used.has(id)) {
            do id = `imported-${++sequence}`;
            while (reserved.has(id));
        }
        used.add(id);
        return {
            id,
            name: legacy ? item.data.title : item.name,
            columns: legacy
                ? legacyColumns(item, globalSettings.defaultColumnNames)
                : item.columns.map(readColumn),
            filters: [...(fields.filters ?? [])],
            filterPolarity: fields.filterPolarity ?? 'Allow',
            filterScope: fields.filterScope ?? 'Both',
            showFilteredTags: fields.showFilteredTags ?? true,
            showColumnTags:
                legacy && item.tag === 'dateBoardConfig' ? false : (fields.showColumnTags ?? true),
        };
    });
    return { ok: true, version, settings: { boardConfigs, globalSettings } };
}
