import { assert, describe, expect, test } from 'vitest';
import { parseTasks, propertyTags } from '../src/markdown';

describe('Markdown tasks', () => {
    test('ignores a block ID with no task title', () => {
        expect(parseTasks('Plan.md', '- [ ] ^block-id')).toEqual([]);
    });

    test('finds top-level unordered tasks and keeps the editor line number', () => {
        const tasks = parseTasks(
            'Plan.md',
            [
                '  - [ ] Orphan',
                '1. [ ] Numbered',
                '- [-] Cancelled',
                '- [ ]',
                '- [ ] #tag',
                '- [ ]No space',
                'Some text',
                '* [x] A',
                '+ [X] B',
                '- [ ] C ^block-id',
            ].join('\r\n'),
        );
        expect(tasks.map(({ line, done, title }) => [line, done, title])).toEqual([
            [7, true, 'A'],
            [8, true, 'B'],
            [9, false, 'C'],
        ]);
        expect(tasks[2]?.raw).toBe('- [ ] C ^block-id');
    });

    test('accepts multiple spaces or a tab between the bullet and checkbox', () => {
        const tasks = parseTasks('Plan.md', '-   [ ] Open\n*\t[x] Done');
        expect(tasks).toMatchObject([
            { title: 'Open', done: false },
            { title: 'Done', done: true },
        ]);
    });

    test('groups nested subtasks and preserves indented Markdown notes', () => {
        const [parent, next] = parseTasks(
            'Plan.md',
            [
                '- [ ] Parent #tag @autocomplete(true)',
                '\t- [X] First #child',
                '',
                '  See [[Plan|the **plan**]].',
                '',
                '  - Item',
                '    * [ ] Second #other',
                '  Another paragraph.',
                'No longer indented',
                '   - [ ] Orphan',
                '- [ ] Next',
            ].join('\n'),
        );
        expect(parent).toMatchObject({
            path: 'Plan.md',
            title: 'Parent',
            tags: ['tag'],
            autoComplete: true,
            notes: 'See [[Plan|the **plan**]].\n\n- Item\nAnother paragraph.',
        });
        expect(parent?.subtasks).toMatchObject([
            { title: 'First', line: 1, raw: '\t- [X] First #child', done: true, tags: ['child'] },
            { title: 'Second', line: 6, done: false, tags: ['other'] },
        ]);
        expect(next?.title).toBe('Next');
    });

    test('skips frontmatter, fenced examples, HTML and Obsidian comments', () => {
        const body = [
            '---',
            'tags:',
            '- [ ] YAML',
            '---',
            '```md',
            '- [ ] Sample',
            '```',
            '~~~',
            '- [x] Code',
            '~~~',
            '<!--',
            '- [ ] Comment',
            '-->',
            '%%',
            '- [ ] Also hidden',
            '%%',
            '- [ ] Real',
            '  ```md',
            '  - [ ] Literal',
            '  ```',
        ].join('\n');
        const tasks = parseTasks('Note.md', body, {
            parseYaml: () => {
                throw new Error('Bad YAML');
            },
        });
        expect(tasks).toMatchObject([
            {
                title: 'Real',
                line: 16,
                subtasks: [],
                tags: [],
                propertyTags: [],
                notes: '```md\n- [ ] Literal\n```',
            },
        ]);
    });

    test('merges note properties with parent and child tags, retaining original case', () => {
        const [task] = parseTasks(
            'Note.md',
            '\n---\ntags: [work, other]\n---\n- [ ] Title #work #work #Status/🔥Active\n  - [ ] Sub #café #work',
            {
                parseYaml: (yaml) => {
                    expect(yaml).toBe('tags: [work, other]');
                    return { tags: ['work', '#other'] };
                },
            },
        );
        assert(task);
        expect(task.line).toBe(4);
        expect(task.propertyTags).toEqual(['work', 'other']);
        expect(task.inlineTags).toEqual(['work', 'Status/🔥Active']);
        expect(task.tags).toEqual(['Status/🔥Active', 'other', 'work']);
        expect(task.subtasks[0]?.tags).toEqual(['café', 'other', 'work']);
        expect(task.subtasks[0]?.inlineTags).toEqual(['café', 'work']);
        expect(propertyTags({ tags: 'foo, bar #baz' })).toEqual(['foo', 'bar', 'baz']);
        expect(propertyTags({ tags: ['one', 42, null, '#two'] })).toEqual(['one', 'two']);
        expect(propertyTags({ tags: { malformed: true } })).toEqual([]);
    });

    test('includes both plus signs in the #C++ tag', () => {
        const [task] = parseTasks('Note.md', '- [ ] Learn #C++');
        expect(task).toMatchObject({ title: 'Learn', inlineTags: ['C++'] });
    });

    test('keeps hashtags and dates in code, URLs and links as literal Markdown', () => {
        const title =
            'Read `x #code @due(2024-01-02)` [[Help#Intro|a #link]] [label #here](https://a/b#c) #123';
        const [task] = parseTasks('Note.md', `- [ ] ${title} #real`);
        expect(task).toMatchObject({ title, due: null, tags: ['real'] });
    });

    test.each([
        '[read #literal](https://a/b\\(c "title ) #literal")',
        '[read #literal]( <https://a/b(c> )',
        '[unfinished](https://a/b',
    ])('recognizes the tag after %s', (title) => {
        const [task] = parseTasks('A.md', `- [ ] ${title} #real`);
        expect(task).toMatchObject({ title, inlineTags: ['real'] });
    });

    test('an adjacent HTML comment starts outside the tag', () => {
        const [task] = parseTasks('A.md', '- [ ] Ship #todo<!-- private #hidden --> #work');
        expect(task).toMatchObject({ title: 'Ship<!-- private #hidden -->', inlineTags: ['todo', 'work'] });
    });

    test.each([
        ['@due(2024-02-29)', '2024-02-29'],
        ['@due(none)', null],
        ['[due:: 2022-12-01]', '2022-12-01'],
        ['📅 2022-12-02', '2022-12-02'],
        ['@due(2020-03-03) 📅 2023-06-07', '2023-06-07'],
        ['', '2023-10-19'],
    ])('resolves %j against the filename date', (marker, due) => {
        const [task] = parseTasks('Note.md', `- [ ] Task ${marker}`, { fileDate: '2023-10-19' });
        expect(task).toMatchObject({ title: 'Task', due });
    });

    test('keeps a due marker followed by a period in the title', () => {
        const title = 'Ship @due(2026-03-26).';
        const [task] = parseTasks('Plan.md', `- [ ] ${title}`);
        expect(task).toMatchObject({ title, due: null });
    });

    test('keeps unknown or invalid metadata and scheduled dates visible', () => {
        const title = 'Task @due(2024-02-30) [due:: 2020-08-03]x ⏳ 2022-10-20 @autocomplete(maybe)';
        expect(parseTasks('A.md', `- [ ] ${title}`)[0]).toMatchObject({
            title,
            due: null,
            autoComplete: false,
        });
    });

    test.each([
        ['@completed(2024-04-04T20:01:02+03:00)', '2024-04-04T17:01:02Z'],
        ['@completed(2024-04-04T20:01Z)', '2024-04-04T20:01:00Z'],
        ['@completed(2024-04-04)', '2024-04-04'],
        ['[completion:: 2024-04-04]', '2024-04-04'],
        ['[finished:: 2024-04-04]', '2024-04-04'],
        ['✅ 2024-04-04', '2024-04-04'],
    ])('reads completion %s only on checked tasks', (marker, expected) => {
        const tasks = parseTasks('Note.md', `- [x] Done ${marker}\n- [ ] Open ${marker}`, {
            completionField: 'finished',
        });
        expect(tasks[0]).toMatchObject({ title: 'Done', done: true, completedAt: Date.parse(expected) });
        expect(tasks[1]).toMatchObject({ title: 'Open', done: false, completedAt: null });
    });
});
