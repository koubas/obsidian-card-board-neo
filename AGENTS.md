# Maintenance

- Run commands from the repository root. Use English and `type(component): description` commits.
- If present, read `AGENTS.local.md` for local development instructions.
- Use the `external-docs` skill in `.agents/skills/` before consulting documentation. Check version-specific behavior and record verified sources there.
- Install with `npm ci`. Run `npm run format` for Biome (four spaces), `npm run lint:fix` for ESLint fixes, and `npm run check` for lint, formatting, OpenSpec validation, Vitest, type checking, and the `dist/` build.
- Use `npx openspec` for every `openspec` command in agent skills so the CLI matches the project lockfile. See [OpenSpec setup](README.md#openspec).
- Use `npm run typecheck` for TypeScript 7. The unaliased TypeScript 6 dependency is for typescript-eslint.
- Preserve roovo’s MIT notice in `LICENSE` and the bundle.

## Architecture

- Follow the [Elm message flow](README.md#how-changes-flow). The native UI and vault listeners dispatch `Input`. Keep `update` and domain calculations pure. Execute typed commands with Effect in `src/runtime.ts` and feed results back as `Msg`.
- Commands from one transition can run concurrently. Sequence dependent steps within one Effect (backup before save) or issue the next command from a result message. Scope background work to the plugin or view that owns it.
- Validate external data with Effect Schema. Map rejected Obsidian promises to tagged failures with `Effect.tryPromise`. Keep Markdown authoritative and check task snapshots inside `Vault.process`.
- Serialize settings edits and external reloads with the same semaphore. Compute each edit after acquiring the permit and publish it only after a successful write.

## UI

- In dialogs with an action and a Cancel button, place the action first and Cancel last.

## What to test

Before adding or removing a test, ask: **Could Neo get this wrong while TypeScript passes and Effect works as documented?**

- Skip tests that only repeat a static constraint or a documented library guarantee. Examples: forcing an impossible `Input` through a cast, or checking that `withPermit` releases its permit after failure.
- `E` in `Effect<A, E, R>` describes expected failures. Even `E = never` allows defects and interruption. Test how Neo maps failures, recovers, and protects user data. Include malformed external inputs and callbacks that arrive after unload.
- Test pure transitions directly. For I/O and races, use [fake services](tests/services.ts). Verify that a queued edit uses the last successful save even if the preceding write failed, and that stale reads cannot restore deleted tasks.
- Keep task edits lossless. Cover block IDs, mixed date formats, and CRLF.
