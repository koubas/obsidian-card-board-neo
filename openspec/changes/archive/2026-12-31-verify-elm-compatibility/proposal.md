# Proposal

## Why

People migrating from CardBoard depend on Neo finding the same tasks, tags and deadlines in their notes. Our tests describe Neo's behavior, but they cannot tell us which differences from CardBoard 0.7.9 are intentional or alert us when a new one appears.

## What Changes

- Add a maintainer command to run the original Elm parser at revision `fe34e81163474dc8f12e67a2b720ab0f42e98f7b` against synthetic Markdown fixtures and save its results as reviewable JSON.
- Start with about 100 hand-written cases covering task recognition, subtasks, tags, dates, completion and Markdown that resembles task metadata.
- Compare Neo with the committed Elm results in Vitest. Include the comparison in the existing local and CI test runs without requiring Elm, network access or an Obsidian vault.
- Record each accepted difference with its case, exact values on both sides and rationale. Fail on new, changed or obsolete differences and on stale reference data.
- Publish a compatibility report for people migrating from CardBoard. Separate measured agreement from the review of which parser handles each differing note better.
- Keep the existing Neo tests. Use later proposals for board placement, filters, edits, settings migration and generated inputs once the parser comparison is proven.

## Capabilities

### New Capabilities

- `elm-compatibility`: Generate reproducible reference results and check Neo against them with explicit, reviewable exceptions.

### Modified Capabilities

## Impact

- `scripts/elm-reference/` for the adapter and generator, `tests/compatibility/` for fixtures, reference results, accepted differences and Vitest checks.
- `package.json` for the two commands, with TypeScript and ESLint configuration for the Node development tools. Only maintainers refreshing the reference need the Elm toolchain.
- `COMPATIBILITY_REPORT.md` for findings and migration advice. Link it and `tests/compatibility/MAINTENANCE.md` from `README.md`. Keep regeneration, review and report updates in the maintenance guide.
- No changes to the plugin runtime, bundle, vault, settings or users' Markdown notes. A mismatch prompts investigation; changing how Neo handles a user's note requires a separate decision.
