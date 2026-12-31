import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import * as Schema from 'effect/Schema';

export const revision = 'fe34e81163474dc8f12e67a2b720ab0f42e98f7b';
export const formatVersion = 1;
const strict = { onExcessProperty: 'error' } as const;
export const caseId = Schema.String.check(Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/));
const date = Schema.String.check(
    Schema.isPattern(/^\d{4}-\d\d-\d\d$/),
    Schema.makeFilter((day) => {
        const time = Date.parse(day);
        return (Number.isFinite(time) && new Date(time).toISOString().startsWith(day)) || 'Invalid date';
    }),
);
const input = {
    path: Schema.String.check(
        Schema.isPattern(/^[^\\:\r\n]+\.md$/),
        Schema.makeFilter(
            (path) =>
                path.split('/').every((part) => part && part !== '.' && part !== '..') ||
                'Expected a vault-relative path',
        ),
    ),
    markdown: Schema.String,
    fileDate: Schema.NullOr(date),
    dataview: Schema.Struct({
        tracking: Schema.Boolean,
        emoji: Schema.Boolean,
        field: Schema.NonEmptyString,
    }),
    yaml: Schema.optionalKey(
        Schema.Union([
            Schema.Struct({ text: Schema.String, value: Schema.Json }),
            Schema.Struct({ text: Schema.String, error: Schema.Literal(true) }),
        ]),
    ),
};
const fixture = Schema.Struct({ id: caseId, ...input });
const line = Schema.Struct({
    line: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
    title: Schema.String,
    tags: Schema.Array(Schema.NonEmptyString),
    due: Schema.NullOr(date),
    done: Schema.Boolean,
    completedAt: Schema.NullOr(Schema.Int),
    autoComplete: Schema.Boolean,
});
const task = Schema.Struct({ ...line.fields, subtasks: Schema.Array(line) });
const result = Schema.Struct({ id: caseId, tasks: Schema.Array(task) });
const referenceSchema = Schema.Struct({
    formatVersion: Schema.Literal(formatVersion),
    revision: Schema.Literal(revision),
    cases: Schema.Array(
        Schema.Struct({ id: caseId, input: Schema.Struct(input), tasks: Schema.Array(task) }),
    ),
});

export type Fixture = typeof fixture.Type;
export type Line = typeof line.Type;
export type Task = typeof task.Type;
type Reference = typeof referenceSchema.Type;

export function readJson<T>(path: string, decode: (value: unknown) => T): T {
    try {
        return decode(JSON.parse(readFileSync(path, 'utf8')));
    } catch (error) {
        throw new Error(`${path}: ${String(error)}`, { cause: error });
    }
}

function indexById<T extends { id: string }>(items: readonly T[], source: string) {
    const index = new Map<string, T>();
    for (const item of items) {
        if (index.has(item.id)) throw new Error(`Duplicate ${source} ID: ${item.id}`);
        index.set(item.id, item);
    }
    return index;
}

export function readFixtures(root: string): Fixture[] {
    const directory = join(root, 'fixtures');
    const decode = Schema.decodeUnknownSync(Schema.Array(fixture), strict);
    const fixtures = readdirSync(directory)
        .filter((name) => name.endsWith('.json'))
        .flatMap((name) => readJson(join(directory, name), decode));
    if (!fixtures.length) throw new Error('Empty fixture corpus');
    indexById(fixtures, 'fixture');
    return fixtures.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function matchResults<T extends typeof result.Type>(fixtures: readonly Fixture[], results: readonly T[]) {
    const remaining = indexById(results, 'Elm result');
    const pairs = fixtures.map(({ id, ...input }) => {
        const elm = remaining.get(id);
        if (!elm) throw new Error(`Missing Elm result: ${id}`);
        remaining.delete(id);
        const lines = new Set<number>();
        for (const { line } of elm.tasks.flatMap((task) => [task, ...task.subtasks])) {
            if (lines.has(line)) throw new Error(`${id}: duplicate Elm task on line ${line}`);
            lines.add(line);
        }
        return { id, input, elm };
    });
    if (remaining.size) throw new Error(`Unexpected Elm results: ${[...remaining.keys()].join(', ')}`);
    return pairs;
}

export function checkReference(fixtures: readonly Fixture[], value: unknown): Reference {
    const decoded = Schema.decodeUnknownSync(referenceSchema, strict)(value);
    for (const { id, input, elm } of matchResults(fixtures, decoded.cases)) {
        if (!isDeepStrictEqual(input, elm.input)) {
            throw new Error(`${id}: stale Elm input; regenerate elm.json`);
        }
    }
    return decoded;
}

export interface ElmRunner {
    revision(): string;
    compilerVersion(): string;
    parse(fixtures: readonly Fixture[]): Promise<unknown>;
}

export async function generate(root: string, runner: ElmRunner) {
    const fixtures = readFixtures(root);
    const head = runner.revision();
    if (head !== revision) throw new Error(`Expected CardBoard revision ${revision}, got ${head}`);
    const compiler = runner.compilerVersion();
    if (compiler !== '0.19.1') throw new Error(`Expected Elm 0.19.1, got ${compiler}`);

    const output = await runner.parse(fixtures);
    const results = Schema.decodeUnknownSync(Schema.Array(result), strict)(output);
    const cases = matchResults(fixtures, results).map(({ id, input, elm }) => ({
        id,
        input,
        tasks: elm.tasks,
    }));
    const reference: Reference = { formatVersion, revision, cases };
    const biome = fileURLToPath(import.meta.resolve('@biomejs/biome/bin/biome'));
    const formatted = execFileSync(process.execPath, [biome, 'format', '--stdin-file-path=elm.json'], {
        input: JSON.stringify(reference),
        encoding: 'utf8',
    });
    if (!isDeepStrictEqual(JSON.parse(formatted), reference)) {
        throw new Error('Formatting changed the Elm reference data');
    }

    const directory = join(root, 'expected');
    mkdirSync(directory, { recursive: true });
    const temporary = join(directory, `elm.${randomUUID()}.tmp`);
    try {
        writeFileSync(temporary, formatted, { flag: 'wx' });
        renameSync(temporary, join(directory, 'elm.json'));
    } finally {
        rmSync(temporary, { force: true });
    }
    return fixtures.length;
}
