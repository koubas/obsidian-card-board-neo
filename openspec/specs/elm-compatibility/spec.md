# elm-compatibility Specification

## Purpose

Help maintainers detect changes in how Neo interprets Markdown compared with the original Elm CardBoard. Explain the practical effects of reviewed differences to users migrating to Neo.

## Requirements

### Requirement: Generate a reproducible Elm reference

`npm run compatibility:generate` SHALL run the original CardBoard 0.7.9 parser at revision `fe34e81163474dc8f12e67a2b720ab0f42e98f7b` on the synthetic fixtures. It MUST produce deterministic JSON that identifies the revision, inputs and results. Generation MUST leave fixtures and accepted differences untouched.

#### Scenario: Repeat a successful generation

- **WHEN** a maintainer generates the reference twice from the same inputs, adapter and pinned toolchain
- **THEN** the two outputs are byte-for-byte identical
- **AND** every case has exactly one result, including cases with no tasks

#### Scenario: Generation fails

- **WHEN** the source revision is wrong, the toolchain is unavailable, the parser cannot run or the output is incomplete or invalid
- **THEN** the command exits unsuccessfully with a diagnostic and preserves the previous reference

### Requirement: Check the committed reference offline

`npm run test:compatibility` and the normal test suite SHALL compare Neo's parsing of every fixture with the committed reference. After dependency installation the comparison MUST run without Elm, network access, Obsidian or a vault. Test runs MUST leave all reference files unchanged.

#### Scenario: Run the suite in CI

- **GIVEN** a checkout with installed project dependencies and no Elm compiler
- **WHEN** CI runs `npm test`
- **THEN** the compatibility cases run alongside the existing tests and any compatibility failure fails the command

#### Scenario: Stale or invalid reference

- **WHEN** the reference revision or format is unexpected, the corpus is empty, a case ID is duplicated, missing or extra, or an input changes without regeneration
- **THEN** the check fails and identifies the invalid data even if Neo would still produce the saved result

### Requirement: Report parser differences

The comparison SHALL check task presence, source locations, parent and child relationships, titles, tags, effective deadlines, completion state and time, and autocomplete behavior. It MUST preserve meaningful differences in text, tag spelling and task order. Each unexpected difference MUST identify the case, affected value and both results.

#### Scenario: A deadline disappears

- **GIVEN** a case where Elm recognizes a deadline on a task
- **WHEN** Neo returns no deadline and the difference has no approval
- **THEN** the check fails and reports the case ID, task, deadline field, Elm date and Neo's missing date

#### Scenario: An extra task appears

- **GIVEN** an input for which the reference contains no tasks
- **WHEN** Neo recognizes a task
- **THEN** the check reports the unexpected task and fails unless that exact difference is approved

### Requirement: Limit approvals to reviewed differences

Each approval MUST identify one case and one specific difference, both expected values and a nonempty reason. The check SHALL accept only the recorded difference and reject duplicate, changed, unused or obsolete approvals.

#### Scenario: An approved difference remains stable

- **GIVEN** a reviewed difference in how a tag is parsed
- **WHEN** both values match the approval and all other results agree
- **THEN** the case passes and the approved difference is distinguishable from an exact match

#### Scenario: A case with an approval regresses

- **WHEN** either approved value changes or an additional field differs in that case
- **THEN** the check fails and identifies the changed or additional difference

#### Scenario: An approval becomes obsolete

- **WHEN** both parsers now agree on the approved field or the referenced case disappears
- **THEN** the check fails and names the approval that requires removal or review

### Requirement: Publish a compatibility report for migrating users

The root `COMPATIBILITY_REPORT.md` SHALL identify the compared revisions, scope and practical effects of parser differences. It MUST distinguish measured agreement per note from the manual assessment of which parser handles a differing note better. The update procedure SHALL live outside the root `README.md`.

#### Scenario: One note differs in several fields

- **GIVEN** a note for which the parsers return different titles and tags
- **WHEN** the report summarizes its fixture group
- **THEN** that note counts once as a differing case and once in the manual assessment
- **AND** the individual difference count includes both fields

#### Scenario: A maintainer refreshes the report

- **WHEN** a maintainer follows the documentation links in the root `README.md`
- **THEN** they can find the report and a separate guide to reproducing the results, reviewing differences and updating the table
