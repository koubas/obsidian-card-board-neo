import { join } from 'node:path';
import { test, vi } from 'vitest';
import { checkReference, readFixtures, readJson } from '../../scripts/elm-reference/reference';
import { compare, parseNeo } from './compare';

test('Neo matches CardBoard 0.7.9 except for the reviewed differences', ({ onTestFinished }) => {
    vi.stubEnv('TZ', 'UTC');
    onTestFinished(() => {
        vi.unstubAllEnvs();
    });
    const root = import.meta.dirname;
    const fixtures = readFixtures(root);
    const reference = readJson(join(root, 'expected', 'elm.json'), (data) => checkReference(fixtures, data));
    const cases = reference.cases.map(({ id, input, tasks }) => ({
        id,
        elm: tasks,
        neo: parseNeo({ id, ...input }),
    }));
    const report = readJson(join(root, 'differences.json'), (data) => compare(cases, data));
    if (report.failures.length) throw new Error([report.summary, ...report.failures].join('\n'));
    console.info(`CardBoard 0.7.9: ${report.summary}`);
});
