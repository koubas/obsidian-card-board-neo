import { expect, test } from 'vitest';
import type { Fixture, Line, Task } from '../../scripts/elm-reference/reference';
import { compare, parseNeo } from './compare';

const id = 'release';
const child: Line = {
    line: 4,
    title: 'Send notes',
    tags: ['Work'],
    due: '2026-03-26',
    done: false,
    completedAt: null,
    autoComplete: false,
};
const task: Task = { ...child, line: 3, title: 'Prepare release', subtasks: [child] };
const next: Task = { ...task, line: 6, title: 'Publish', subtasks: [] };
const tagChange = { ...task, tags: ['work'] };
const accepted = {
    caseId: id,
    path: 'tasks[line=3].tags',
    elm: task.tags,
    neo: tagChange.tags,
    reason: 'Reviewed change in tag spelling.',
};
const example = { id, elm: [task], neo: [tagChange] };

function failures(elm: readonly Task[], neo: readonly Task[], approvals: unknown = []) {
    return compare([{ id, elm, neo }], approvals).failures;
}

test('preserves line offsets and checks the exact YAML passed to the host callback', () => {
    const fixture: Fixture = {
        id,
        path: 'Plan.md',
        markdown: '---\r\ntags: [Work]\r\n---\r\n- [ ] Prepare release\r\n\t- [ ] Send notes',
        dataview: { field: 'completion', tracking: true, emoji: false },
        fileDate: '2026-03-26',
        yaml: { text: 'tags: [Work]', value: { tags: ['Work'] } },
    };
    expect(parseNeo(fixture)).toEqual([task]);
    expect(parseNeo({ ...fixture, yaml: { text: 'tags: [Work]', error: true } })).toMatchObject([
        { line: 3, tags: [], subtasks: [{ line: 4, tags: [] }] },
    ]);
    expect(() => parseNeo({ ...fixture, yaml: { text: 'wrong', error: true } })).toThrow(
        'release: expected YAML ["wrong"], received ["tags: [Work]"]',
    );
    expect(() => parseNeo({ ...fixture, markdown: '- [ ] No properties' })).toThrow('received []');
});

test('reports a missing parent and its children as a single complete record in either direction', () => {
    expect(failures([task, next], [next])).toEqual([
        `release: tasks[line=3]: Elm=${JSON.stringify(task)}, Neo={"absent":true}`,
    ]);
    expect(failures([], [task])).toEqual([
        `release: tasks[line=3]: Elm={"absent":true}, Neo=${JSON.stringify(task)}`,
    ]);
});

test('moving a child to a different parent changes both paths even if the child line is unchanged', () => {
    const first = { ...next, line: 1 };
    expect(
        failures(
            [first, task],
            [
                { ...first, subtasks: [child] },
                { ...task, subtasks: [] },
            ],
        ),
    ).toEqual([
        `release: tasks[line=1].subtasks[line=4]: Elm={"absent":true}, Neo=${JSON.stringify(child)}`,
        `release: tasks[line=3].subtasks[line=4]: Elm=${JSON.stringify(child)}, Neo={"absent":true}`,
    ]);
});

test('shifting the source line is visible even if the text is unchanged', () => {
    const shifted = { ...next, line: 7 };
    expect(failures([next], [shifted])).toEqual([
        expect.stringContaining('release: tasks[line=6]: Elm='),
        expect.stringContaining('release: tasks[line=7]: Elm='),
    ]);
});

test('detects top-level and child ordering and repeated source lines', () => {
    const second = { ...child, line: 5 };
    const parent = { ...task, subtasks: [child, second] };
    expect(failures([parent, next], [next, { ...task, subtasks: [second, child] }])).toEqual([
        'release: tasks.order: Elm=[3,6], Neo=[6,3]',
        'release: tasks[line=3].subtasks.order: Elm=[4,5], Neo=[5,4]',
    ]);
    expect(failures([task], [task, task])).toEqual(['release: tasks.order: Elm=[3], Neo=[3,3]']);
});

test('preserves title whitespace, tag case and the completion fields', () => {
    const changed = {
        ...tagChange,
        title: 'Prepare  release',
        done: true,
        completedAt: 0,
        autoComplete: true,
    };
    expect(failures([task], [changed])).toEqual([
        'release: tasks[line=3].title: Elm="Prepare release", Neo="Prepare  release"',
        'release: tasks[line=3].tags: Elm=["Work"], Neo=["work"]',
        'release: tasks[line=3].done: Elm=false, Neo=true',
        'release: tasks[line=3].completedAt: Elm=null, Neo=0',
        'release: tasks[line=3].autoComplete: Elm=false, Neo=true',
    ]);
});

test('a tag approval covers only that field and leaves lost deadlines visible', () => {
    const neo = { ...tagChange, due: null, subtasks: [{ ...child, due: null }] };
    const report = compare(
        [
            { id: 'same', elm: [], neo: [] },
            { id, elm: [task], neo: [neo] },
        ],
        [accepted],
    );
    expect(report.summary).toBe('Cases: 2, exact matches: 1, approved differences: 1, failures: 2');
    expect(report.approved).toEqual([accepted]);
    expect(report.failures).toEqual([
        'release: tasks[line=3].due: Elm="2026-03-26", Neo=null',
        'release: tasks[line=3].subtasks[line=4].due: Elm="2026-03-26", Neo=null',
    ]);
});

test('an approved extra task includes every child and distinguishes absence from null', () => {
    const approval = { ...accepted, path: 'tasks[line=3]', elm: { absent: true }, neo: task };
    expect(failures([], [task], [approval])).toEqual([]);
    expect(failures([], [task], [{ ...approval, elm: null }])).toHaveLength(1);
    expect(failures([], [{ ...task, subtasks: [] }], [approval])).toHaveLength(1);
});

test('accepts one exact difference and rejects changes to either side', () => {
    const report = compare([example], [accepted]);
    expect(report.matches).toBe(0);
    expect(report.approved).toEqual([accepted]);
    expect(report.failures).toEqual([]);
    for (const change of [{ elm: ['Other'] }, { neo: ['Other'] }]) {
        const changed = compare([example], [{ ...accepted, ...change }]);
        expect(changed.approved).toEqual([]);
        expect(changed.failures).toEqual([
            expect.stringContaining('release: tasks[line=3].tags: Elm=["Work"], Neo=["work"]; approval was'),
        ]);
    }
});

test('rejects duplicate, incomplete and unexplained approvals', () => {
    expect(() => compare([example], [accepted, { ...accepted, neo: [] }])).toThrow(
        'Duplicate approval: release: tasks[line=3].tags',
    );
    const { reason, ...unexplained } = accepted;
    expect(() => compare([example], [unexplained])).toThrow(/reason/);
    expect(() => compare([example], [{ ...accepted, reason: '  \t ' }])).toThrow(/reason/);
    expect(() => compare([example], [{ caseId: id, path: accepted.path, reason }])).toThrow(/elm/);
});

test('names obsolete approvals when a difference disappears or a case is removed', () => {
    const message = 'Obsolete approval: release: tasks[line=3].tags: Elm=["Work"], Neo=["work"]';
    expect(failures([task], [task], [accepted])).toEqual([message]);
    expect(compare([], [accepted]).failures).toEqual([message]);
    const other = compare([{ ...example, id: 'other' }], [accepted]);
    expect(other.failures).toEqual([expect.stringContaining('other: tasks[line=3].tags'), message]);
});
