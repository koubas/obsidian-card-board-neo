import { defineConfig, globalIgnores } from 'eslint/config';
import obsidianmd from 'eslint-plugin-obsidianmd';

export default defineConfig([
    globalIgnores(['dist/', 'coverage/', 'main.js', 'tsconfig.json', 'package.json', 'package-lock.json']),
    ...obsidianmd.configs.recommended,
    {
        files: ['build.mjs', 'scripts/elm-reference/*.{mjs,ts}', 'tests/compatibility/*.ts'],
        rules: {
            'obsidianmd/no-nodejs-modules': ['error', { isDesktopOnly: true }],
        },
    },
    {
        files: ['**/*.ts', 'eslint.config.mjs'],
        languageOptions: {
            parserOptions: {
                projectService: { allowDefaultProject: ['eslint.config.mjs'] },
            },
        },
    },
]);
