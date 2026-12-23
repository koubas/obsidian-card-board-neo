import * as Option from 'effect/Option';
import * as Records from 'effect/Record';
import * as Schema from 'effect/Schema';
import { type App, Setting, type TextComponent } from 'obsidian';
import { cleanTag, type Column, columnNames, type DateRange, type DefaultNames, validTag } from '../settings';
import { Dialog, FilterSuggest } from './shared';

const kinds: Record<Column['kind'], string> = {
    namedTag: 'Tag',
    dated: 'Date range',
    undated: 'Undated',
    untagged: 'Untagged',
    otherTags: 'Other tags',
    completed: 'Completed',
};

function days(n: number) {
    if (!n) return 'today';
    return `${Math.abs(n)} day${Math.abs(n) === 1 ? '' : 's'} ${n < 0 ? 'ago' : 'from today'}`;
}

export function describeColumn(column: Column): string {
    switch (column.kind) {
        case 'namedTag':
            return `#${column.tag}`;
        case 'completed':
            return `Most recent ${column.limit}`;
        case 'untagged':
            return 'No tags on the card or its subtasks';
        case 'undated':
            return 'No due date';
        case 'otherTags':
            return 'Tags outside the named tag columns';
        case 'dated': {
            const range = column.range;
            if (range.tag !== 'between')
                return `${range.tag === 'before' ? 'Before' : 'After'} ${days(range.data)}`;
            if (range.data.from === range.data.to) return `Due ${days(range.data.from)}`;
            return `Between ${days(range.data.from)} and ${days(range.data.to)}`;
        }
    }
}

const isRange = Schema.is(Schema.Literals(['before', 'between', 'after']));
const isKind = Schema.is(
    Schema.Literals(['namedTag', 'dated', 'undated', 'untagged', 'otherTags', 'completed']),
);
const decodeInteger = Schema.decodeUnknownOption(
    Schema.String.check(Schema.isPattern(/^-?\d+$/)).pipe(
        Schema.decodeTo(Schema.NumberFromString.check(Schema.isInt())),
    ),
);

export class ColumnDialog extends Dialog {
    private readonly columns: Column[];
    private readonly defaults: DefaultNames;
    private readonly index: number;
    private readonly save: (column: Column) => void | Promise<void>;

    constructor(
        app: App,
        columns: Column[],
        defaults: DefaultNames,
        index: number,
        save: (column: Column) => void | Promise<void>,
    ) {
        super(app);
        this.columns = columns;
        this.defaults = defaults;
        this.index = index;
        this.save = save;
    }

    onOpen() {
        const column = this.columns[this.index];
        this.setTitle(column ? 'Edit column' : 'Add column');
        let kind = column?.kind ?? 'namedTag';
        let name = column?.name ?? '';
        let tag = column?.kind === 'namedTag' ? column.tag : '';
        let limit = column?.kind === 'completed' ? String(column.limit) : '10';
        const original = column?.kind === 'dated' ? column.range : null;
        let range: DateRange['tag'] = original?.tag ?? 'between';
        let from = String(original?.tag === 'between' ? original.data.from : (original?.data ?? 0));
        let to = String(original?.tag === 'between' ? original.data.to : (original?.data ?? 0));
        const typeRow = new Setting(this.contentEl).setName('Column type');
        let nameInput: TextComponent;
        new Setting(this.contentEl).setName('Column name').addText((input) => {
            nameInput = input;
            input
                .setValue(name)
                .setPlaceholder('Name')
                .onChange((value) => {
                    name = value;
                });
        });
        const options = this.contentEl.createDiv();
        const drawOptions = () => {
            options.empty();
            if (kind === 'namedTag') {
                new Setting(options)
                    .setName('Tag')
                    .setDesc('Use a trailing / to include subtags.')
                    .addText((input) => {
                        const change = (value: string) => {
                            if (!name || name === tag) {
                                name = cleanTag(value);
                                nameInput.setValue(name);
                            }
                            tag = cleanTag(value);
                        };
                        input.setValue(tag).setPlaceholder('status/doing').onChange(change);
                        new FilterSuggest(this.app, input.inputEl, 'tagFilter', change);
                    });
            } else if (kind === 'completed') {
                new Setting(options)
                    .setName('Maximum cards')
                    .setDesc('Newest completions appear first.')
                    .addText((input) => {
                        input.inputEl.type = 'number';
                        input.inputEl.min = '1';
                        input.setValue(limit).onChange((value) => {
                            limit = value;
                        });
                    });
            } else if (kind === 'dated') {
                const row = new Setting(options)
                    .setName('Date range')
                    .setDesc(
                        'Offsets are in days: 0 is today, 1 is tomorrow, −1 is yesterday. Before and after exclude the boundary.',
                    );
                const fields = options.createDiv();
                const offsets = () => {
                    fields.empty();
                    const offset = (label: string, value: string, update: (v: string) => void) => {
                        new Setting(fields).setName(label).addText((input) => {
                            input.inputEl.type = 'number';
                            input.setValue(value).onChange(update);
                        });
                    };
                    if (range !== 'before')
                        offset(range === 'between' ? 'From (inclusive)' : 'After', from, (v) => {
                            from = v;
                        });
                    if (range !== 'after')
                        offset(range === 'between' ? 'To (inclusive)' : 'Before', to, (v) => {
                            to = v;
                        });
                };
                row.addDropdown((input) =>
                    input
                        .addOptions({ before: 'Before', between: 'Between', after: 'After' })
                        .setValue(range)
                        .onChange((value) => {
                            if (!isRange(value)) return;
                            range = value;
                            offsets();
                        }),
                );
                offsets();
            }
        };

        typeRow.addDropdown((input) => {
            for (const key of Records.keys(kinds)) {
                if (
                    key !== 'namedTag' &&
                    key !== 'dated' &&
                    this.columns.some((c, i) => i !== this.index && c.kind === key)
                )
                    continue;
                input.addOption(key, kinds[key]);
            }
            input.setValue(kind).onChange((value) => {
                if (!isKind(value)) return;
                kind = value;
                name =
                    kind === 'namedTag'
                        ? tag
                        : kind === 'dated'
                          ? ''
                          : this.defaults[kind] || columnNames[kind];
                nameInput.setValue(name);
                drawOptions();
            });
        });
        drawOptions();
        this.actions(column ? 'Save' : 'Add column', () => {
            const base = { name: name.trim(), collapsed: column?.collapsed ?? false };
            if (!base.name) return 'Enter a name for the column.';
            if (this.columns.some((c, i) => i !== this.index && c.name === base.name))
                return 'Choose a unique column name.';
            switch (kind) {
                case 'namedTag':
                    if (!validTag(tag)) return 'Enter a valid tag.';
                    return this.save({ kind, ...base, tag });
                case 'completed': {
                    const count = decodeInteger(limit);
                    if (Option.isNone(count)) return 'Enter a whole number.';
                    if (count.value < 1) return 'Show at least one completed card.';
                    return this.save({ kind, ...base, limit: count.value });
                }
                case 'dated': {
                    const lower = decodeInteger(range === 'before' ? to : from);
                    const upper = range === 'between' ? decodeInteger(to) : lower;
                    if (Option.isNone(lower) || Option.isNone(upper)) return 'Enter a whole number.';
                    const dates: DateRange =
                        range === 'between'
                            ? { tag: range, data: { from: lower.value, to: upper.value } }
                            : { tag: range, data: lower.value };
                    return this.save({ kind, ...base, range: dates });
                }
                default:
                    return this.save({ kind, ...base });
            }
        });
    }
}
