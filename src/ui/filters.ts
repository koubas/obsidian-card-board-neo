import * as Schema from 'effect/Schema';
import { type App, Setting } from 'obsidian';
import { cleanTag, type Filter, pathKey, validTag } from '../settings';
import { Dialog, FilterSuggest, iconButton } from './shared';

const labels = { fileFilter: 'File', pathFilter: 'Folder', tagFilter: 'Tag' };
const isFilter = Schema.is(Schema.Literals(['fileFilter', 'pathFilter', 'tagFilter']));

class FilterDialog extends Dialog {
    private readonly global: boolean;
    private readonly add: (value: Filter) => void | string;

    constructor(app: App, global: boolean, add: (value: Filter) => void | string) {
        super(app);
        this.global = global;
        this.add = add;
    }

    onOpen() {
        this.setTitle(this.global ? 'Add exclusion' : 'Add filter');
        let type: Filter['tag'] = this.global ? 'pathFilter' : 'tagFilter';
        let value = '';
        const kind = new Setting(this.contentEl).setName('Type');
        const input = this.contentEl.createDiv();
        const renderInput = () => {
            input.empty();
            value = '';
            new Setting(input)
                .setName(labels[type])
                .setDesc(
                    type === 'tagFilter'
                        ? 'End with / to include the base tag and its subtags.'
                        : 'Enter a path relative to the vault root.',
                )
                .addText((text) => {
                    text.setPlaceholder(
                        type === 'tagFilter' ? 'work/' : type === 'fileFilter' ? 'Work/Plan.md' : 'Work',
                    ).onChange((v) => {
                        value = v;
                    });
                    new FilterSuggest(this.app, text.inputEl, type, (v) => {
                        value = v;
                    });
                });
        };
        kind.addDropdown((dropdown) => {
            dropdown.addOption('pathFilter', 'Folder').addOption('fileFilter', 'File');
            if (!this.global) dropdown.addOption('tagFilter', 'Tag');
            dropdown.setValue(type).onChange((next) => {
                if (!isFilter(next) || (this.global && next === 'tagFilter')) return;
                type = next;
                renderInput();
            });
        });
        renderInput();
        this.actions('Add', () => {
            const data = type === 'tagFilter' ? cleanTag(value) : pathKey(value.trim());
            if (!data) return 'Enter a value for the filter.';
            if (type === 'tagFilter' && !validTag(data)) return 'Enter a valid tag.';
            if (type === 'fileFilter' && !/\.md$/i.test(data)) return 'Include the .md extension.';
            return this.add({ tag: type, data });
        });
    }
}

export function filterList(app: App, parent: HTMLElement, filters: Filter[], global = false) {
    const heading = new Setting(parent)
        .setName(global ? 'Excluded files and folders' : 'Board filters')
        .setHeading();
    const list = parent.createDiv('cbneo-filter-list');
    const render = () => {
        list.empty();
        for (const [i, filter] of filters.entries()) {
            const item = list.createDiv('cbneo-filter');
            item.createSpan({
                text: `${labels[filter.tag]}: ${filter.tag === 'tagFilter' ? '#' : ''}${filter.data}`,
            });
            iconButton(item, 'x', `Remove ${filter.data}`, () => {
                filters.splice(i, 1);
                render();
            });
        }
        if (!filters.length)
            list.createSpan({
                cls: 'setting-item-description',
                text: global ? 'All Markdown files are scanned.' : 'All tasks are eligible.',
            });
    };
    heading.addButton((button) =>
        button.setButtonText(global ? 'Add exclusion' : 'Add filter').onClick(() => {
            new FilterDialog(app, global, (filter) => {
                if (filters.some((f) => f.tag === filter.tag && f.data === filter.data))
                    return 'This filter already exists.';
                filters.push(filter);
                return render();
            }).open();
        }),
    );
    render();
}
