import { isDeepStrictEqual } from 'node:util';
import * as Schema from 'effect/Schema';
import { caseId, type Fixture, type Line, type Task } from '../../scripts/elm-reference/reference';
import { parseTasks } from '../../src/markdown';
import type { TaskLine } from '../../src/task-line';

function project({ line, title, tags, due, done, completedAt, autoComplete }: TaskLine): Line {
    return { line, title, tags: [...new Set(tags)].sort(), due, done, completedAt, autoComplete };
}

export function parseNeo({ id, path, markdown, fileDate, dataview, yaml }: Fixture): Task[] {
    const calls: string[] = [];
    const tasks = parseTasks(path, markdown, {
        fileDate,
        completionField: dataview.field,
        parseYaml(text) {
            calls.push(text);
            if (yaml && 'error' in yaml) throw new Error('Invalid fixture YAML');
            return yaml?.value;
        },
    });
    // parseTasks catches YAML errors, so verify the callback outside it.
    const expected = yaml ? [yaml.text] : [];
    if (!isDeepStrictEqual(calls, expected)) {
        throw new Error(
            `${id}: expected YAML ${JSON.stringify(expected)}, received ${JSON.stringify(calls)}`,
        );
    }
    return tasks.map((task) => ({ ...project(task), subtasks: task.subtasks.map(project) }));
}

const approval = Schema.Struct({
    caseId,
    path: Schema.NonEmptyString,
    elm: Schema.Json,
    neo: Schema.Json,
    reason: Schema.String.check(Schema.isPattern(/\S/)),
});
const decodeApprovals = Schema.decodeUnknownSync(Schema.Array(approval), { onExcessProperty: 'error' });
type Approval = typeof approval.Type;
type Difference = Omit<Approval, 'reason'>;
type Row = Line & { readonly subtasks?: readonly Line[] };
type Comparison = { id: string; elm: readonly Task[]; neo: readonly Task[] };
const absent = { absent: true };

function differences({ id, elm, neo }: Comparison): Difference[] {
    const changes: Difference[] = [];
    function check(path: string, a: Schema.Json, b: Schema.Json) {
        if (!isDeepStrictEqual(a, b)) changes.push({ caseId: id, path, elm: a, neo: b });
    }

    function siblings(path: string, left: readonly Row[], right: readonly Row[]) {
        const byLine = (items: readonly Row[]) => new Map(items.map((item) => [item.line, item]));
        const a = byLine(left);
        const b = byLine(right);
        // A missing record accounts for its own line. A reversal or duplicate is a separate change.
        const ordered = (items: readonly Row[]) =>
            items.every((row, i) => row.line > (items[i - 1]?.line ?? -1));
        if (!ordered(left) || !ordered(right)) {
            check(
                `${path}.order`,
                left.map((row) => row.line),
                right.map((row) => row.line),
            );
        }
        for (const line of new Set([...a.keys(), ...b.keys()])) {
            const before = a.get(line);
            const after = b.get(line);
            const item = `${path}[line=${line}]`;
            if (!before || !after) {
                check(item, before ?? absent, after ?? absent);
                continue;
            }
            for (const key of ['title', 'tags', 'due', 'done', 'completedAt', 'autoComplete'] as const) {
                check(`${item}.${key}`, before[key], after[key]);
            }
            if (before.subtasks && after.subtasks) {
                siblings(`${item}.subtasks`, before.subtasks, after.subtasks);
            }
        }
    }
    siblings('tasks', elm, neo);
    return changes;
}

function key({ caseId, path }: Difference) {
    return `${caseId}: ${path}`;
}

function describe({ elm, neo }: Difference) {
    return `Elm=${JSON.stringify(elm)}, Neo=${JSON.stringify(neo)}`;
}

export function compare(cases: readonly Comparison[], approvals: unknown) {
    const pending = new Map<string, Approval>();
    for (const entry of decodeApprovals(approvals)) {
        if (pending.has(key(entry))) throw new Error(`Duplicate approval: ${key(entry)}`);
        pending.set(key(entry), entry);
    }

    let matches = 0;
    const approved: Approval[] = [];
    const failures: string[] = [];
    for (const item of cases) {
        const changes = differences(item);
        if (!changes.length) matches++;
        for (const change of changes) {
            const name = key(change);
            const entry = pending.get(name);
            if (!entry) {
                failures.push(`${name}: ${describe(change)}`);
            } else {
                pending.delete(name);
                if (isDeepStrictEqual(change.elm, entry.elm) && isDeepStrictEqual(change.neo, entry.neo)) {
                    approved.push(entry);
                } else {
                    failures.push(`${name}: ${describe(change)}; approval was ${describe(entry)}`);
                }
            }
        }
    }
    for (const entry of pending.values()) {
        failures.push(`Obsolete approval: ${key(entry)}: ${describe(entry)}`);
    }
    const summary = `Cases: ${cases.length}, exact matches: ${matches}, approved differences: ${approved.length}, failures: ${failures.length}`;
    return { matches, approved, failures, summary };
}
