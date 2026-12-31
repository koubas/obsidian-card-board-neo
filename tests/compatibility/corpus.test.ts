import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';
import { checkReference, formatVersion, readFixtures, revision } from '../../scripts/elm-reference/reference';

const id = 'no-tasks';
const input = {
    path: 'Folder/Note.md',
    markdown: '# No tasks\r\n',
    fileDate: null,
    dataview: { field: 'completion', tracking: true, emoji: false },
};
const fixture = { id, ...input };
const item = { id, input, tasks: [] };
const reference = { formatVersion, revision, cases: [item] };

test('requires a nonempty corpus and identifies malformed files', () => {
    const root = mkdtempSync(join(tmpdir(), 'neo-fixtures-'));
    onTestFinished(() => rmSync(root, { recursive: true, force: true }));
    mkdirSync(join(root, 'fixtures'));
    const path = join(root, 'fixtures', 'empty.json');
    writeFileSync(path, '[]');
    expect(() => readFixtures(root)).toThrow('Empty fixture corpus');
    writeFileSync(path, '[');
    expect(() => readFixtures(root)).toThrow('empty.json');
    writeFileSync(path, '[{"id":""}]');
    expect(() => readFixtures(root)).toThrow(/empty\.json:.*id/s);
});

test.each([
    ['unsupported format', { formatVersion: 999 }, /formatVersion/],
    ['wrong source', { revision: 'fe34e81' }, /revision/],
    ['unknown keys', { extra: 'unexpected' }, /extra/],
    ['duplicate result', { cases: [item, item] }, /Duplicate.*no-tasks/],
    ['missing result', { cases: [] }, /Missing.*no-tasks/],
    ['extra result', { cases: [item, { ...item, id: 'unknown-case' }] }, /Unexpected.*unknown-case/],
    ['missing task list', { cases: [{ id, input }] }, /tasks/],
    ['malformed task', { cases: [{ ...item, tasks: [{ line: -1 }] }] }, /line/],
] as const)('rejects a reference with %s', (_, changes, message) => {
    expect(() => checkReference([fixture], { ...reference, ...changes })).toThrow(message);
});

test.each([
    { path: 'Moved.md' },
    { markdown: '# No tasks\n' },
    { fileDate: '2026-03-26' },
    { dataview: { ...input.dataview, field: 'finished' } },
    { yaml: { text: 'tags: []', value: { tags: [] } } },
])('rejects stale input %o even with the same ID and empty result', (change) => {
    expect(() => checkReference([{ ...fixture, ...change }], reference)).toThrow('no-tasks: stale Elm input');
});
