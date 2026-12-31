# Tasks

## 1. Prove the Elm reference works

- [x] 1.1 Add three synthetic fixtures under `tests/compatibility/fixtures/`: a plain task, a note without tasks and a parent with frontmatter and a child. Verify their IDs are unique and the input strings preserve tabs and line endings.
- [x] 1.2 Build a small adapter in `scripts/elm-reference/` against the pinned upstream commit. Run the original parser on all three fixtures and inspect the empty result, source lines, parent and child tags and completion state.
- [x] 1.3 Document the source checkout, compiler version, dependencies and build steps in `scripts/elm-reference/README.md`. Repeat the run from a clean checkout and confirm the upstream working tree stays clean.

## 2. Generate the committed reference

- [x] 2.1 Add `npm run compatibility:generate` and the versioned JSON format from the [design](design.md). Generate `tests/compatibility/expected/elm.json` twice and compare the files byte for byte.
- [x] 2.2 Validate source revision, input IDs and complete output before replacing the reference. Test a wrong revision, missing compiler, failed process, malformed output and missing or duplicate results using temporary files and a fake runner. Verify failures preserve the previous file and never edit approvals.
- [x] 2.3 Document regeneration and review in `tests/compatibility/MAINTENANCE.md` and link to it from `README.md`. Follow the instructions on the three fixtures and check the diff contains only expected reference changes.

## 3. Compare Neo offline

- [x] 3.1 Decode fixtures and reference data with Effect Schema. Test invalid formats, wrong revision, empty corpus, duplicate and unmatched IDs, and a changed input with the same ID and result.
- [x] 3.2 Run `parseTasks` on each input and compare the shared fields. Test source offsets, missing and extra tasks, changed parentage, task order, tag case, title whitespace and a lost deadline. Check failures identify the case, field and both values.
- [x] 3.3 Add `differences.json` and exact matching of reviewed differences. Test an accepted difference, an unrelated regression in the same case, changes on either side, a missing reason, duplicate approvals and obsolete entries. Check the report separates matches, approved differences and failures.
- [x] 3.4 Add `npm run test:compatibility` and document the approval workflow and comparison limits. Verify the focused command and `npm test` both detect a deliberately altered result in a temporary checkout without Elm or network access.

## 4. Expand and review the parser corpus

- [x] 4.1 Add task recognition and hierarchy cases covering bullet styles, extra spaces, tabs, orphan subtasks, notes, block IDs, fenced examples, empty titles, LF and CRLF. Inspect the generated task counts and line numbers.
- [x] 4.2 Add tag and Markdown cases covering `#C++`, numeric tags, nested and repeated tags, Unicode, links with nested parentheses, inline code, HTML and Obsidian comments, property tags and malformed YAML. Verify the comparison exposes any differences in tags and titles.
- [x] 4.3 Add date and completion cases covering file dates, `@due(none)`, `@due(2026-03-26).`, mixed marker formats, invalid dates, completion offsets, custom Dataview fields and autocomplete. Verify the same results under two host time zones.
- [x] 4.4 Review the full corpus of about 100 cases. Investigate every mismatch against the original input and upstream implementation. Record only intentional differences with exact values and reasons. Verify no unreviewed differences or unused approvals remain.

## 5. Verify integration

- [x] 5.1 Regenerate the full reference from the pinned source and verify a clean diff. Run `npm run check` with Elm unavailable and confirm all existing tests and the compatibility suite pass and the build contains no reference tooling or fixtures.
- [x] 5.2 Publish `COMPATIBILITY_REPORT.md` with the tested revisions, scope, results by fixture group, manual assessments and migration examples. Check the table against the fixtures and approved differences, verify the documentation links and keep the update procedure in `tests/compatibility/MAINTENANCE.md`.
