import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, onTestFinished, test, vi } from 'vitest';
import {
    checkReference,
    type ElmRunner,
    generate,
    readFixtures,
    readJson,
    revision,
} from '../../scripts/elm-reference/reference';

const fixture = {
    id: 'plain',
    path: 'Notes/Plan.md',
    markdown: '- [ ] Plan\r\n\tDetails\r\n',
    fileDate: null,
    dataview: { field: 'completion', tracking: true, emoji: false },
};
const empty = { ...fixture, id: 'empty', markdown: 'No tasks.' };
const task = {
    line: 0,
    title: 'Plan',
    tags: [],
    due: null,
    done: false,
    completedAt: null,
    autoComplete: false,
    subtasks: [],
};
const plainResult = { id: fixture.id, tasks: [task] };
const emptyResult = { id: empty.id, tasks: [] };
const runner = {
    revision: () => revision,
    compilerVersion: () => '0.19.1',
    parse: () => Promise.resolve([plainResult, emptyResult]),
} satisfies ElmRunner;

function setup() {
    const root = mkdtempSync(join(tmpdir(), 'neo-reference-'));
    onTestFinished(() => rmSync(root, { recursive: true, force: true }));
    mkdirSync(join(root, 'fixtures'));
    mkdirSync(join(root, 'expected'));
    const fixtures = join(root, 'fixtures', 'notes.json');
    const target = join(root, 'expected', 'elm.json');
    const approvals = join(root, 'differences.json');
    const inputs = JSON.stringify([fixture, empty]);
    writeFileSync(fixtures, inputs);
    writeFileSync(target, 'previous reference');
    writeFileSync(approvals, 'reviewed by hand');
    onTestFinished(() => {
        expect(readFileSync(fixtures, 'utf8')).toBe(inputs);
        expect(readFileSync(approvals, 'utf8')).toBe('reviewed by hand');
        expect(readdirSync(join(root, 'expected'))).toEqual(['elm.json']);
    });
    return { root, target };
}

test('joins Elm results by ID, preserves the exact inputs and writes stable JSON in ID order', async () => {
    const { root, target } = setup();
    const parse = vi.fn(runner.parse);
    await generate(root, { ...runner, parse });
    expect(parse).toHaveBeenCalledWith([empty, fixture]);
    const first = readFileSync(target, 'utf8');
    const { cases } = readJson(target, (data) => checkReference(readFixtures(root), data));
    expect(cases).toMatchObject([
        { ...emptyResult, input: { markdown: empty.markdown } },
        { ...plainResult, input: { markdown: fixture.markdown } },
    ]);
    await generate(root, { ...runner, parse: () => Promise.resolve([emptyResult, plainResult]) });
    expect(readFileSync(target, 'utf8')).toBe(first);
});

test.each([
    ['wrong revision', { revision: () => 'other' }, /Expected CardBoard revision/],
    ['wrong compiler', { compilerVersion: (): string => '0.19.0' }, /Expected Elm 0.19.1/],
    [
        'missing compiler',
        {
            compilerVersion: () => {
                throw new Error('spawnSync elm ENOENT');
            },
        },
        /elm ENOENT/,
    ],
] as const)('rejects a %s before running Elm', async (_, overrides, message) => {
    const { root, target } = setup();
    const parse = vi.fn(runner.parse);
    await expect(generate(root, { ...runner, ...overrides, parse })).rejects.toThrow(message);
    expect(parse).not.toHaveBeenCalled();
    expect(readFileSync(target, 'utf8')).toBe('previous reference');
});

test.each([
    ['failed build', () => Promise.reject(new Error('elm make failed')), /elm make failed/],
    ['invalid output', () => Promise.resolve('bad output'), /Expected/],
    ['malformed task', () => Promise.resolve([{ id: 'plain', tasks: [{ line: 0 }] }, emptyResult]), /title/],
    ['missing empty result', () => Promise.resolve([plainResult]), /Missing Elm result: empty/],
    ['duplicate result', () => Promise.resolve([plainResult, emptyResult, plainResult]), /Duplicate.*plain/],
    [
        'extra result',
        () => Promise.resolve([plainResult, emptyResult, { ...emptyResult, id: 'other' }]),
        /Unexpected.*other/,
    ],
    [
        'duplicate line',
        () => Promise.resolve([{ id: 'plain', tasks: [task, task] }, emptyResult]),
        /plain: duplicate.*line 0/,
    ],
] as const)('keeps the previous file on %s', async (_, parse, message) => {
    const { root, target } = setup();
    await expect(generate(root, { ...runner, parse })).rejects.toThrow(message);
    expect(readFileSync(target, 'utf8')).toBe('previous reference');
});

test.each([
    ['duplicate ID in another file', [fixture], /Duplicate fixture ID: plain/],
    ['empty ID', [{ ...fixture, id: '' }], /id/],
    ['missing Dataview settings', [{ ...fixture, dataview: undefined }], /dataview/],
    ['unknown input', [{ ...fixture, typo: 'unexpected' }], /typo/],
    ['invalid file date', [{ ...fixture, fileDate: '2026-02-29' }], /fileDate/],
    ['absolute path', [{ ...fixture, path: '/private.md' }], /path/],
] as const)('rejects a fixture with %s before parsing', async (_, invalid, message) => {
    const { root, target } = setup();
    writeFileSync(join(root, 'fixtures', 'extra.json'), JSON.stringify(invalid));
    const parse = vi.fn(runner.parse);
    await expect(generate(root, { ...runner, parse })).rejects.toThrow(message);
    expect(parse).not.toHaveBeenCalled();
    expect(readFileSync(target, 'utf8')).toBe('previous reference');
});
