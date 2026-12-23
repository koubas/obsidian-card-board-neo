import * as Schema from 'effect/Schema';
import * as SchemaGetter from 'effect/SchemaGetter';
import { cleanTag, validTag, weekdays } from './settings';

// The original plugin used tagged templates before 0.11 and explicit columns from 0.11 on.
export const settingsVersion = '0.13.0';
const legacyVersions = [
    '0.1.0',
    '0.2.0',
    '0.3.0',
    '0.4.0',
    '0.5.0',
    '0.6.0',
    '0.7.0',
    '0.8.0',
    '0.9.0',
    '0.10.0',
] as const;
const currentVersions = ['0.11.0', '0.12.0', settingsVersion] as const;
export const hasVersion = Schema.is(Schema.Struct({ version: Schema.String }));
export const supportedVersion = Schema.is(Schema.Literals([...legacyVersions, ...currentVersions]));

// A per-board `open-${id}` command must not shadow the built-in `open-boards`.
export const boardId = Schema.String.check(Schema.isPattern(/^(?!boards$)[a-z0-9-]+$/));
export const filterPolarity = Schema.Literals(['Allow', 'Deny']);
export const filterScope = Schema.Literals(['Both', 'TopLevelOnly', 'SubTasksOnly']);
export const completionFormat = Schema.Literals([
    'ObsidianCardBoard',
    'ObsidianDataview',
    'ObsidianTasks',
    'NoCompletion',
]);
export const firstDayOfWeek = Schema.Literals(['FromLocale', ...weekdays]);

const name = Schema.Trim.check(Schema.isNonEmpty());
const tag = Schema.String.pipe(
    Schema.decode({ decode: SchemaGetter.transform(cleanTag), encode: SchemaGetter.passthrough() }),
).check(Schema.makeFilter((value) => validTag(value) || 'Invalid tag.'));
const filter = Schema.Union([
    Schema.Struct({ tag: Schema.Literals(['fileFilter', 'pathFilter']), data: name }),
    Schema.Struct({ tag: Schema.Literal('tagFilter'), data: tag }),
]);
const range = Schema.Union([
    Schema.Struct({ tag: Schema.Literals(['before', 'after']), data: Schema.Int }),
    Schema.Struct({
        tag: Schema.Literal('between'),
        data: Schema.Struct({ from: Schema.Int, to: Schema.Int }),
    }),
]);
const base = { name, collapsed: Schema.optionalKey(Schema.Boolean) };
const column = Schema.Union([
    Schema.Struct({ tag: Schema.Literals(['undated', 'untagged', 'otherTags']), data: Schema.Struct(base) }),
    Schema.Struct({ tag: Schema.Literal('namedTag'), data: Schema.Struct({ ...base, tag }) }),
    Schema.Struct({ tag: Schema.Literal('dated'), data: Schema.Struct({ ...base, range }) }),
    Schema.Struct({
        tag: Schema.Literal('completed'),
        data: Schema.Struct({ ...base, limit: Schema.Int.check(Schema.isGreaterThan(0)) }),
    }),
]);
export type StoredColumn = typeof column.Type;

const label = Schema.optionalKey(Schema.Trim);
const names = Schema.Struct({
    today: label,
    tomorrow: label,
    future: label,
    undated: label,
    others: label,
    otherTags: label,
    untagged: label,
    completed: label,
});
const filters = Schema.optionalKey(Schema.Array(filter));
const globalSettings = Schema.Struct({
    columnNames: Schema.optionalKey(names),
    defaultColumnNames: Schema.optionalKey(names),
    filters,
    firstDayOfWeek: Schema.optionalKey(firstDayOfWeek),
    ignoreFileNameDates: Schema.optionalKey(Schema.Boolean),
    taskUpdateFormat: Schema.optionalKey(completionFormat),
    taskCompletionFormat: Schema.optionalKey(completionFormat),
    taskCompletionInLocalTime: Schema.optionalKey(Schema.Boolean),
    taskCompletionShowUtcOffset: Schema.optionalKey(Schema.Boolean),
});
export type StoredGlobalSettings = typeof globalSettings.Type;

const common = {
    id: Schema.optionalKey(boardId),
    filters,
    filterPolarity: Schema.optionalKey(filterPolarity),
    filterScope: Schema.optionalKey(filterScope),
    showColumnTags: Schema.optionalKey(Schema.Boolean),
    showFilteredTags: Schema.optionalKey(Schema.Boolean),
};
const board = Schema.Struct({ ...common, name, columns: Schema.Array(column) }).check(
    Schema.makeFilter((item) => {
        const seen = new Set<string>();
        for (const [index, { tag }] of item.columns.entries()) {
            if (tag === 'namedTag' || tag === 'dated') continue;
            if (seen.has(tag)) {
                return { path: ['columns', index], issue: `Duplicate ${tag} column on "${item.name}".` };
            }
            seen.add(tag);
        }
        return undefined;
    }),
);
const template = {
    ...common,
    title: name,
    completedCount: Schema.Int,
    collapsedColumns: Schema.optionalKey(Schema.Array(Schema.Int)),
};
const legacyBoard = Schema.Union([
    Schema.Struct({
        tag: Schema.Literal('dateBoardConfig'),
        data: Schema.Struct({ ...template, includeUndated: Schema.optionalKey(Schema.Boolean) }),
    }),
    Schema.Struct({
        tag: Schema.Literal('tagBoardConfig'),
        data: Schema.Struct({
            ...template,
            includeOthers: Schema.optionalKey(Schema.Boolean),
            includeUntagged: Schema.optionalKey(Schema.Boolean),
            columns: Schema.Array(Schema.Struct({ tag, displayTitle: name })),
        }),
    }),
]);
export type LegacyBoard = typeof legacyBoard.Type;

export const decodeFile = Schema.decodeUnknownResult(
    Schema.Union([
        Schema.Struct({
            version: Schema.Literals(legacyVersions),
            data: Schema.Struct({
                boardConfigs: Schema.Array(legacyBoard),
                globalSettings: Schema.optionalKey(globalSettings),
            }),
        }),
        Schema.Struct({
            version: Schema.Literals(currentVersions),
            data: Schema.Struct({
                boardConfigs: Schema.Array(board),
                globalSettings: Schema.optionalKey(globalSettings),
            }),
        }),
    ]),
);
