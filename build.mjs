import { copyFile, readFile } from 'node:fs/promises';
import { build } from 'esbuild';

await build({
    entryPoints: ['src/main.ts'],
    outfile: 'dist/main.js',
    bundle: true,
    format: 'cjs',
    target: 'es2021',
    external: ['obsidian'],
    banner: { js: `/*!\n${await readFile('LICENSE', 'utf8')}*/` },
    logLevel: 'info',
});

for (const file of ['manifest.json', 'styles.css', 'LICENSE']) {
    await copyFile(file, `dist/${file}`);
}
