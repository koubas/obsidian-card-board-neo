import { defineConfig, globalIgnores } from 'eslint/config';
import obsidianmd from 'eslint-plugin-obsidianmd';

export default defineConfig([
    globalIgnores(['dist/', 'coverage/', 'main.js', 'tsconfig.json', 'package.json', 'package-lock.json']),
    ...obsidianmd.configs.recommended,
    {
        files: ['**/*.ts', 'eslint.config.mjs'],
        languageOptions: {
            parserOptions: {
                projectService: { allowDefaultProject: ['eslint.config.mjs'] },
            },
        },
    },
]);
