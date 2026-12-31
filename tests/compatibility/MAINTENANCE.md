# Maintaining the CardBoard compatibility report

Run commands from the repository root. After `npm ci`, `npm run test:compatibility` checks the [saved Elm reference](expected/elm.json) offline. The same check runs in `npm test` and CI.

## Change the parser examples

1. Add a synthetic note to the appropriate [fixture file](fixtures/). Give it a unique, stable ID. Preserve tabs and line endings with JSON escapes such as `\t` and `\r\n`. For frontmatter, include the YAML text Neo should pass to the callback and either its decoded value or `"error": true`.
2. When a fixture or the Elm adapter changes, follow the [Elm setup instructions](../../scripts/elm-reference/README.md). If the shared fields change, bump `formatVersion` in [`reference.ts`](../../scripts/elm-reference/reference.ts).
3. Generate the reference and inspect the inputs and parsed tasks. A second run with the same inputs must give identical bytes.

```sh
npm run compatibility:generate -- /path/to/obsidian-card-board
git diff -- tests/compatibility/expected/elm.json
npm run test:compatibility
```

## Review differences

Investigate each mismatch in the original note and both parsers. For an intentional difference, add one entry by hand to [differences.json](differences.json) with `caseId`, `path`, the exact `elm` and `neo` values and a `reason`. For example, `tasks[line=3].subtasks[line=4].due` identifies one child’s deadline using zero-based lines. A missing task uses `{ "absent": true }` opposite the complete task record.

The check fails for unapproved differences, changes to either value, duplicate approvals and unused approvals. Keep any case that risks losing user data as a failing example for separate review.

## Update the report

1. Run `npm run test:compatibility`. Once it passes, use the snippet below to count notes by fixture file. Each note whose ID appears in `differences.json` counts once under **Different cases**. The test output also counts individual approvals, so that number can be higher.
2. Review each differing note once for **Original better** or **Neo better**. Explain the practical effect and any trade-off in the [report](../../COMPATIBILITY_REPORT.md). An approval records the current behavior; a review can still favor the other parser.
3. Check that the two assessment columns add up to **Different cases** in each row. Check the overall totals against the test output. Update the date, the revisions tested, the examples and any migration advice. Run `npm run check` before committing.

```sh
node --input-type=module <<'JS'
import { readdirSync, readFileSync } from 'node:fs';
import approvals from './tests/compatibility/differences.json' with { type: 'json' };

const changed = new Set(approvals.map(({ caseId }) => caseId));
const dir = 'tests/compatibility/fixtures';
const files = readdirSync(dir).filter(name => name.endsWith('.json'));
console.table(files.map(file => {
    const notes = JSON.parse(readFileSync(`${dir}/${file}`, 'utf8'));
    const different = notes.filter(({ id }) => changed.has(id)).length;
    return { file, cases: notes.length, exact: notes.length - different, different };
}));
JS
```

When a new area such as board placement gets its own comparison, give it a separate section with its own inputs, results and limits. Keep the parser totals specific to Markdown notes.
