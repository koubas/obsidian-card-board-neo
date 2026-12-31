import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate, revision } from './reference.ts';

const require = createRequire(import.meta.url);

async function runReference(checkout, fixtures) {
    const build = mkdtempSync(join(tmpdir(), 'card-board-elm-'));
    try {
        const archive = join(build, 'upstream.tar');
        execFileSync('git', ['-C', checkout, 'archive', '--output', archive, revision]);
        execFileSync('tar', ['-xf', archive], { cwd: build });
        copyFileSync(
            new URL('./CompatibilityReference.elm', import.meta.url),
            join(build, 'src', 'CompatibilityReference.elm'),
        );
        execFileSync(
            'elm',
            ['make', 'src/CompatibilityReference.elm', '--optimize', '--output=reference.js'],
            {
                cwd: build,
                stdio: ['ignore', process.stderr, process.stderr],
            },
        );

        const { Elm } = require(join(build, 'reference.js'));
        const worker = Elm.CompatibilityReference.init({
            flags: fixtures.map(({ id, path, markdown, fileDate, dataview }) => ({
                id,
                filePath: path,
                fileContents: markdown,
                fileDate,
                dataview: {
                    taskCompletionTracking: dataview.tracking,
                    taskCompletionUseEmojiShorthand: dataview.emoji,
                    taskCompletionText: dataview.field,
                },
            })),
        });
        const output = await new Promise((resolve, reject) => {
            const timeout = setTimeout(() => reject(new Error('Elm did not return reference results')), 5000);
            worker.ports.result.subscribe((value) => {
                clearTimeout(timeout);
                resolve(value);
            });
        });
        if (!Array.isArray(output)) throw new Error(output?.error ?? 'Invalid Elm reference output');
        return output;
    } finally {
        rmSync(build, { recursive: true, force: true });
    }
}

try {
    const [checkout, ...extra] = process.argv.slice(2);
    if (!checkout || extra.length)
        throw new Error('Usage: npm run compatibility:generate -- <card-board-checkout>');
    const root = fileURLToPath(new URL('../../tests/compatibility/', import.meta.url));
    const count = await generate(root, {
        revision: () =>
            execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
        compilerVersion: () => execFileSync('elm', ['--version'], { encoding: 'utf8' }).trim(),
        parse: (fixtures) => runReference(checkout, fixtures),
    });
    console.log(`Wrote ${count} cases to tests/compatibility/expected/elm.json`);
} catch (error) {
    if (error.code === 'ENOENT' && error.path === 'elm') {
        console.error('Elm 0.19.1 is required on PATH. See scripts/elm-reference/README.md.');
    } else {
        console.error(error.message);
    }
    process.exitCode = 1;
}
