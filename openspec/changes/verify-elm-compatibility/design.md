# Design

## Context

See the [proposal](proposal.md) and [compatibility scenarios](specs/elm-compatibility/spec.md). Neo exposes a pure `parseTasks` function in `src/markdown.ts`. The original [Elm worker](https://github.com/roovo/obsidian-card-board/blob/fe34e81163474dc8f12e67a2b720ab0f42e98f7b/src/Worker.elm#L90-L98) calls `TaskList.fromMarkdown` for a new file. These entry points let us compare a whole note without opening Obsidian.

## Goals / Non-Goals

- Give reviewers a reproducible answer to “What did the original plugin do with this input?” Keep a failing case small enough to reproduce on its own.
- Keep all file access and compiler execution in development tooling. The comparison stays pure; no plugin `Input`, `Msg`, Effect service or runtime command changes are needed.
- Limit the first comparison to parser behavior. Exclude host integration, UI gestures, board placement, settings and note writes. Keep Neo's safety tests authoritative for data preservation.

## Decisions

### Run the original parser only when refreshing the reference

Use a small Elm worker under `scripts/elm-reference/` with a Node launcher. Accept a local checkout of `roovo/obsidian-card-board`, verify the full revision in the spec and export that commit into a temporary directory. Compile the adapter there with the upstream Elm project and its pinned dependencies. Leave the upstream checkout untouched. Document the required compiler version and prerequisites.

First prove the adapter works with a plain task, an empty result and a note with frontmatter and a child. Use the original `MarkdownFile.decoder` and `TaskList.fromMarkdown` so the comparison exercises the upstream handling of file contents and line offsets. If the build requires generated modules, document and reproduce that step. Stop if the original parser cannot run. A second TypeScript implementation would make the reference depend on our interpretation of Elm.

Use one versioned `tests/compatibility/expected/elm.json` containing the upstream revision, adapter format version and an ordered list of case IDs, exact inputs and Elm outputs. Sort cases by ID; omit generation times and machine paths. Validate the entire result before replacing the file via a temporary sibling and rename. Keep the compiler output outside `dist/`. Running Elm in every CI job would add a second toolchain and dependency download to the normal test path.

### Share inputs and compare observable results

Group synthetic JSON fixtures under `tests/compatibility/fixtures/`. Each case has a unique stable ID, vault-relative path, exact Markdown string, file date or `null` and explicit Dataview completion settings. JSON escapes preserve tabs and CRLF across checkouts. Include the same input values in the reference so editing a fixture under an existing ID invalidates stale results.

For frontmatter, pass the whole note to both parsers. Supply Neo's `parseYaml` callback with a fixture-defined decoded value or a simulated YAML error and check the YAML text it receives. This tests Neo's extraction and handling of properties without claiming coverage of Obsidian's YAML implementation. Use explicit offsets for timestamps and a fixed test time zone for zone-less cases.

Project both results independently onto a small shared shape:

- Ordered tasks and children with zero-based source line numbers, title and case-preserving tags for each line. Convert Elm's row numbering at the adapter boundary. Compare tags as sets in a fixed order; keep a child's tags separate from its parent's.
- Effective due date as `YYYY-MM-DD` or `null`, checked state, completion time in epoch milliseconds or `null`, and whether autocomplete is enabled.

Keep exact title whitespace and source locations. Exclude implementation-specific IDs and Neo-only token spans. Never trim away a difference or derive one parser's result from the other's. For example, `#C++`, extra spaces before a checkbox and `@due(2026-03-26).` are inputs to measure, not assumptions about the expected Elm output.

### Make every accepted difference reviewable

Decode fixtures, reference data and `tests/compatibility/differences.json` with Effect Schema at the test boundary. Check revision, format, case IDs and exact inputs before comparing. Match tasks by source line and parent, check order, and report a missing task as one difference containing the complete unmatched record. Distinguish an absent record from a present field whose value is `null`.

Store approvals as a list of `{ caseId, path, elm, neo, reason }` records. A path identifies one field or an entire missing record. Match each actual difference to exactly one approval, compare both values exactly and require every approval to be consumed. A case-wide skip could hide an unrelated date regression in a case with a known tag difference. Report counts for exact matches, approved differences and failures, with the case ID and values for each failure.

Keep generation separate from approval. Review the Elm output first, investigate mismatches, and document each decision manually. When a difference threatens user data, preserve the failing example and address the behavior separately before accepting the baseline.

### Explain the results to users migrating from CardBoard

Group the Markdown results in `COMPATIBILITY_REPORT.md` by fixture file. Count each differing note once using its case ID, even when several fields differ. State the individual difference count separately. Explain the practical effects and label the last two columns as manual judgments. Recording a known difference in the test suite leaves room to prefer the original behavior, as with a tag-only subtask.

Link the report and the maintenance guide from the root `README.md`. Keep instructions for reviewing changes and updating the report in `tests/compatibility/MAINTENANCE.md`.

## Risks / Trade-offs

- **A broken adapter can make a whole corpus misleading.** Check the small initial examples against the upstream source and confirm line offsets, task ordering and child tags before expanding coverage.
- **Committed output can drift from the generator.** Repeat generation and inspect the diff whenever the pinned revision, adapter or inputs change. Bump the format version when the projection changes. Offline tests verify consistency; reproducing the Elm run remains a maintainer step.
- **A finite corpus can miss cases.** Start with about 100 curated examples, including malformed inputs. Later, run seeded differential generation separately and promote minimized failures to fixtures. Report coverage of this corpus only.
