import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Predicate from 'effect/Predicate';
import * as Schema from 'effect/Schema';
import { type App, getAllTags, moment } from 'obsidian';
import { isDate } from './dates';
import { cleanTag, type Filter } from './settings';
import { type DataviewOptions, defaultDataview } from './task-line';

// These registries are outside the public App API. Preserve the method receiver
// and validate the value it returned, including after a third-party plugin update.
type HostMethod = (argument: string) => unknown;
const callable = Schema.is(Schema.declare((value): value is HostMethod => Predicate.isFunction(value)));
function method(owner: unknown, name: string) {
    if (!Predicate.isObject(owner)) return undefined;
    const fn: unknown = Reflect.get(owner, name);
    return callable(fn) ? fn.bind(owner) : undefined;
}

function optionalPlugin<T>(
    app: App,
    id: 'dataview' | 'periodic-notes' | 'daily-notes' | 'global-search',
    decode: (value: unknown) => Option.Option<T>,
): T | undefined {
    try {
        const get =
            id === 'daily-notes' || id === 'global-search'
                ? method('internalPlugins' in app ? app.internalPlugins : undefined, 'getPluginById')
                : method('plugins' in app ? app.plugins : undefined, 'getPlugin');
        return get ? Option.getOrUndefined(decode(get(id))) : undefined;
    } catch {
        // A disabled or broken optional plugin must not make a note unreadable.
        return undefined;
    }
}

// A malformed optional preference does not invalidate its valid siblings.
const skipInvalid = () => Effect.succeed(Option.none());
const flag = Schema.optionalKey(Schema.Boolean.pipe(Schema.catchDecoding(skipInvalid)));
const field = Schema.Trim.check(
    Schema.isNonEmpty(),
    Schema.makeFilter((value) => !/[\r\n[\]]|::/.test(value) && value !== 'due'),
);
const dataview = Schema.decodeUnknownOption(
    Schema.Struct({
        settings: Schema.Struct({
            taskCompletionText: Schema.optionalKey(field.pipe(Schema.catchDecoding(skipInvalid))),
            taskCompletionUseEmojiShorthand: flag,
            taskCompletionTracking: flag,
        }),
    }),
);
const periodicNotes = Schema.decodeUnknownOption(
    Schema.Struct({
        settings: Schema.Struct({
            daily: Schema.Struct({
                enabled: Schema.Literal(true),
                format: Schema.optionalKey(Schema.String),
            }),
        }),
    }),
);
const dailyNotes = Schema.decodeUnknownOption(
    Schema.Struct({
        instance: Schema.Struct({ options: Schema.Struct({ format: Schema.String }) }),
    }),
);
const globalSearch = Schema.decodeUnknownOption(Schema.Struct({ instance: Schema.Unknown }));

export function dataviewOptions(app: App): DataviewOptions {
    const options = optionalPlugin(app, 'dataview', dataview)?.settings;
    return {
        field: options?.taskCompletionText ?? defaultDataview.field,
        emoji: options?.taskCompletionUseEmojiShorthand ?? defaultDataview.emoji,
        tracking: options?.taskCompletionTracking ?? defaultDataview.tracking,
    };
}

export function dailyDate(app: App, path: string): string | null {
    const name = path.slice(path.lastIndexOf('/') + 1, -3);
    const daily = optionalPlugin(app, 'periodic-notes', periodicNotes)?.settings.daily;
    const configured = daily
        ? daily.format
        : optionalPlugin(app, 'daily-notes', dailyNotes)?.instance.options.format;
    const format = configured?.split('/').pop() || 'YYYY-MM-DD';
    if (format === 'YYYY-MM-DD') return isDate(name) ? name : null;
    const date = moment.utc(name, format, true);
    return date.isValid() ? date.format('YYYY-MM-DD') : null;
}

export function searchTag(app: App, tag: string) {
    const query = `tag:#${tag}`;
    const search = optionalPlugin(app, 'global-search', globalSearch)?.instance;
    const open = method(search, 'openGlobalSearch');
    if (open) open(query);
    else
        window.open(
            `obsidian://search?vault=${encodeURIComponent(app.vault.getName())}&query=${encodeURIComponent(query)}`,
        );
}

export function filterChoices(app: App, type: Filter['tag']): string[] {
    if (type === 'fileFilter')
        return app.vault
            .getMarkdownFiles()
            .map((file) => file.path)
            .sort();
    if (type === 'pathFilter')
        return app.vault
            .getAllFolders()
            .map((folder) => folder.path)
            .sort();
    const tags = new Set<string>();
    for (const file of app.vault.getMarkdownFiles()) {
        const cache = app.metadataCache.getFileCache(file);
        if (!cache) continue;
        for (const tag of getAllTags(cache) ?? []) {
            const name = cleanTag(tag);
            tags.add(name);
            const parts = name.split('/');
            for (let i = 1; i <= parts.length; i++) tags.add(`${parts.slice(0, i).join('/')}/`);
        }
    }
    return [...tags].sort();
}
