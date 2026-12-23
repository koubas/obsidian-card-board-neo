# Maintenance

- Run commands from the repository root. Use English and `type(component): description` commits.
- If present, read `AGENTS.local.md` for local development instructions.
- Use the `external-docs` skill in `.agents/skills/` before consulting documentation. Check version-specific behavior and record verified sources there.
- Keep `update` and domain calculations pure. Describe work as typed commands, run it with Effect, and validate external data with Effect Schema.
- Install with `npm ci`. Run `npm run format` for Biome formatting, `npm run lint:fix` for ESLint fixes, and `npm run check` to verify lint, formatting, tests, and types.
- Preserve roovo’s MIT notice in `LICENSE` and the bundle. Keep task edits lossless; test changes against Markdown with block IDs, mixed date formats, and CRLF.
