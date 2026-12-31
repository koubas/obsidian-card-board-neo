# CardBoard Neo

> [!WARNING]
> CardBoard Neo is experimental. My goal is to make it a maintained successor to the original CardBoard, with a seamless transition for existing users.
>
> You may need to migrate back to the original plugin later. If that happens, I’m committed to making the migration painless.

CardBoard Neo is an independent TypeScript reimplementation by Jakub Husák, with its own settings and command IDs.

It is based on [CardBoard by roovo](https://github.com/roovo/obsidian-card-board), [version 0.7.9, revision `fe34e81`](https://github.com/roovo/obsidian-card-board/tree/fe34e81163474dc8f12e67a2b720ab0f42e98f7b).

I chose Effect out of respect for the robustness of the original Elm implementation. Typed errors, explicit handling of side effects, and validation with Effect Schema help me work toward the same standard in TypeScript. Since more developers are familiar with TypeScript, I hope the port will make it easier for a wider community to contribute.

## Manual installation

Requires Obsidian 1.13 or newer.

1. Open the [latest release](https://github.com/koubas/obsidian-card-board-neo/releases/latest). Under **Assets**, download `card-board-neo-<version>.zip`. The **Source code (zip)** archive lacks the compiled plugin.
2. Open your vault folder in your file manager. Show hidden files if you can't see `.obsidian`, then open `.obsidian/plugins/`. Create the `plugins` folder if needed.
3. Extract the ZIP into `plugins/`. It already contains the `card-board-neo/` folder. Check that `main.js` is at `.obsidian/plugins/card-board-neo/main.js`.
4. Restart Obsidian and open **Settings → Community plugins**. Turn on community plugins if prompted, then enable **CardBoard Neo**.

## Getting started

1. Click the columns icon in the ribbon or run **CardBoard Neo: Open boards**. Choose a date, tag, or empty board.
2. Use the **+** in the top toolbar to add boards. Use the **+** after the last column or **More options → Add column** to add a column. Each saved board gets a command of its own.

The board reads tasks from Markdown files across the vault. Try this in a note:

```text
---
tags: [travel]
---

- [ ] Plan a day hike #status/doing @autocomplete(true)
    - [x] Pick a route
    - [ ] Pack lunch #errands

    Check the forecast in [[Trip notes]].

- [ ] Book train tickets #status/backlog @due(2027-01-15) ^tickets
```

Top-level tasks start at the beginning of a line with `-`, `*`, or `+` and a `[ ]`, `[x]`, or `[X]` checkbox. Indented checkboxes appear as subtasks, and other indented content renders as Markdown notes. The parser skips frontmatter and fenced code blocks.

## Working with cards

- Check a task or subtask to update its source note. With `@autocomplete(true)`, checking the last unfinished subtask completes the parent. Reopening a subtask leaves the parent as it was.
- Use the calendar button or **Edit due date** in the card’s context menu. Type `YYYY-MM-DD`, pick a day, or clear the date. The dialog previews matching columns.
- Drag from any blank area of a card to a highlighted column. The drag cursor appears when you press the mouse button. You can also right-click the card and choose **Move to column**. Moving from `#todo` to `#doing` replaces `#todo` on the main task line and keeps other tags.
- Moving from **Untagged** adds the destination tag. Moving to **Untagged** clears the main task’s inline tags. If more than one tag occurrence would be removed, the dialog lists every removal, including hidden tags, before saving.
- Click the file name to open the note at the task line. Use the usual page-preview modifier while hovering over the source or a wiki link. Click a tag to search the vault.
- **Delete card** asks for confirmation, then wraps the parent line in `<del>…</del>`. Remove those tags in the note to restore the card.

Edits use `Vault.process` and check the current line before writing. A changed task or an unsaved edit in a neighboring editor stops the write. Save any pending changes in the note, review the refreshed card, and retry. Block IDs, line endings, and unrelated text are preserved.

If some notes cannot be read, the board shows a warning and keeps displaying tasks from the other notes. Choose **Retry** to scan the vault again.

## Boards and filters

Drag board tabs and column headers to reorder them. Click a column header to collapse it. Board settings also offer reorder buttons, filters, and tag visibility controls.

- **Date range:** days relative to today (`0`). **Before** and **After** exclude the boundary. **Between** includes both ends. The default Today column uses Before `1`, so it includes overdue tasks.
- **Undated:** tasks without an effective due date.
- **Tag:** a case-insensitive match on the task, note properties, or subtasks. `status` matches only that tag. `status/` also matches `status/doing` and deeper tags.
- **Other tags:** tasks with at least one tag outside the board’s named tag columns.
- **Untagged:** tasks without tags on the parent or subtasks.
- **Completed:** the most recent completions that belong to this board. The default limit is 10.

You can mix column types and show a task in several columns. Direct card moves work within one board view between expanded exact-tag columns (for example `status/doing`) and **Untagged**. Date columns, **Undated**, **Other tags**, **Completed**, and prefix queries like `status/` are not move destinations or sources. A move is blocked if a note property or subtask tag would keep the card in the source, or if the board’s filters or the destination’s completion rules would keep it out. Note properties and subtasks are preserved.

A tag column considers a parent finished when all its matching subtasks are complete. A card moves to Completed only when it is finished for every matching column. Cards sort automatically after a move; dropping a card does not set its position. Drag the headers to change column order.

An **Allow** filter requires a match in each configured group: files/folders and tags. A **Deny** filter excludes a task on any match. Tag scope can target parents, subtasks, or both. Hiding filter or column tags only affects exact tags displayed on cards.

## Global settings and compatibility

Use **More options → Global settings** or **Settings → CardBoard Neo**. You can exclude files and folders from indexing, customize names for new boards, choose the first day of the week, or configure date handling. **Rescan vault** refreshes the index after changing another plugin’s settings.

| Format    | Due date             | Completion                              |
| --------- | -------------------- | --------------------------------------- |
| CardBoard | `@due(2027-01-15)`   | `@completed(2027-01-13T16:30:00+01:00)` |
| Dataview  | `[due:: 2027-01-15]` | `[completion:: 2027-01-13]`             |
| Tasks     | `📅 2027-01-15`      | `✅ 2027-01-13`                         |
| None      | `@due(2027-01-15)`   | Checkbox only                           |

All three date syntaxes can coexist. The selected format controls new markers. CardBoard timestamps support local or UTC time and an optional offset. Dataview mode honors its completion tracking, custom field, and emoji preferences when available.

By default a date in the filename supplies the deadline, using the daily format from Periodic Notes or Daily Notes, falling back to `YYYY-MM-DD`. An explicit date wins. `@due(none)` suppresses an inherited deadline.

**Recurring tasks:** as in the original CardBoard, checking a recurring task here does not create its next occurrence. Use the Tasks plugin in the source note for that operation.

### Importing an existing configuration

Use **Import CardBoard settings** to read `<configDir>/plugins/card-board/data.json` (settings versions `0.1.0`–`0.13.0`). Confirming replaces the boards and global preferences in **CardBoard Neo**. It first saves a `data.backup-<timestamp>.json` in Neo’s directory. The original plugin’s settings file stays untouched. Both plugins operate on the same Markdown notes.

Neo stores its own configuration in `<configDir>/plugins/card-board-neo/data.json`. It keeps the `0.13.0` format and adds board IDs so assigned hotkeys survive renames and reordering. When loading an older file, Neo backs up the original before using the migrated settings.

If Neo cannot read its own `data.json` or encounters an unsupported settings version, it leaves the file intact. At startup this stops the plugin from loading. If it happens during sync, open boards retain their last valid settings and settings writes are blocked. Restore a compatible file, then choose **Retry** on the board or re-enable the plugin.

### CSS snippets

The view retains the `.card-board-view`, `.card-board-column`, `.card-board-card`, and `.card-board-card-highlight-area` selectors. Due date highlights use `.critical`, `.important`, and `.good`. The `data-tags` attribute includes hidden tags and replaces `/` with `-`.

```css
.card-board-card[data-tags~="status-doing"] .card-board-card-highlight-area {
    background-color: var(--color-yellow);
}
```

## Development

Use Node.js 24 or 26 and npm. From this repository:

```sh
npm ci
npm run check
```

`check` runs ESLint with the official Obsidian rules, Biome formatting checks (four spaces), OpenSpec validation, Vitest, TypeScript, and esbuild. `npm run format` formats files; `npm run lint:fix` applies safe lint fixes. Use `npm run test:watch` while working on tests.

`npm run build` produces `dist/main.js`, `manifest.json`, `styles.css`, and `LICENSE`. Copy the contents of `dist/` into `<vault>/.obsidian/plugins/card-board-neo/` for manual installation.

The compiler runs through the `typescript7` npm alias. `typescript` 6 is installed for the peer dependency of `typescript-eslint`. The `minimatch` override is limited to the old 9.x dependency of `eslint-plugin-n`. These are development tools. The plugin uses Obsidian’s native `ItemView`, `MarkdownRenderer`, `Modal`, `Menu`, and settings components at runtime.

### Parser compatibility

`npm run test:compatibility` compares Neo's `parseTasks` with [saved CardBoard 0.7.9 results](tests/compatibility/expected/elm.json) for the [synthetic notes](tests/compatibility/fixtures/). The report counts exact matches per note and approved differences per field or missing task. The same check runs in `npm test` and CI. After `npm ci` it works offline without Elm, Obsidian or a vault.

The check compares task order, parentage, zero-based source lines, titles (including whitespace), case-sensitive tag sets, effective deadlines, checkbox state, completion time and autocomplete. The fixtures supply file dates, Dataview options and decoded YAML properties or a YAML error. Neo must pass the expected text to the YAML callback. Zone-less timestamps use UTC in this test. Coverage is limited to these parser inputs; Obsidian's YAML decoder, board placement and note edits are outside the comparison.

To add a case, give it a unique ID and preserve the exact Markdown with JSON escapes such as `\t` and `\r\n`. Only maintainers refreshing the reference need the [pinned CardBoard checkout and Elm compiler](scripts/elm-reference/README.md).

```sh
npm run compatibility:generate -- /path/to/obsidian-card-board
git diff -- tests/compatibility/expected/elm.json
npm run test:compatibility
```

Review the inputs and parsed tasks in the diff. Regenerate after changing a fixture or the adapter, and bump `formatVersion` in [`reference.ts`](scripts/elm-reference/reference.ts) if the shared fields change. A second run with the same inputs must give identical bytes. The generator only replaces `elm.json` after validating every result.

Investigate each mismatch in the note and both parsers. For an intentional difference, add one entry by hand to [`differences.json`](tests/compatibility/differences.json) with `caseId`, `path`, the exact `elm` and `neo` values and a `reason`. For example, `tasks[line=3].subtasks[line=4].due` identifies one child's deadline. A missing task uses `{ "absent": true }` opposite the complete task record. The check fails for unapproved differences, changes to either value, duplicate approvals and unused approvals. Keep any case that risks losing user data as a failing example for separate review.

### OpenSpec

We use [OpenSpec](https://github.com/Fission-AI/OpenSpec) for new changes. The [project configuration](openspec/config.yaml) limits specs to behavior introduced or changed by a proposal.

`npm ci` installs the project CLI. To use the optional agent skills, run this once from the repository root, replacing `opencode` with [your tool ID](https://github.com/Fission-AI/OpenSpec/blob/v2.5.0/docs-lab/reference/supported-tools.md#support-matrix):

```sh
npx openspec init --scope global --tools opencode
```

The skills are shared across projects on your machine. Run `npx openspec update` to refresh them after a CLI upgrade.

`npm run check:openspec` validates active changes and specs in strict mode, then checks archived changes for unfinished tasks. Both `npm run check` and CI run these checks without agent skills.

### Releases

GitHub Actions runs each part of `npm run check` as a separate step on pull requests and pushes to `main`. Download the `card-board-neo` artifact to try a build.

To publish a release, update `manifest.json`, `package.json`, and `package-lock.json` together. Tag the merged commit with the exact version (e.g. `1.0.0`, without `v`) and push the tag. CI checks the tagged build and publishes `main.js`, `manifest.json`, `styles.css`, and `LICENSE` both individually and in the installation ZIP.

### How changes flow

The plugin follows the Elm pattern **message → update → command → result message**. [`model.ts`](src/model.ts) defines the shared model and pure `update` function. [`runtime.ts`](src/runtime.ts) executes commands with Effect. Each tab keeps its own selection and pagination in [`view-model.ts`](src/view-model.ts).

For example, checking a card sends `TaskEditRequested`. The update marks that line as pending and returns `WriteTask`. Inside `Vault.process`, [`editMarkdown`](src/edits.ts) compares the snapshot with the current text and calculates the replacement. `TaskSaved` and `TaskSaveFailed` both trigger a refresh of the affected note. Markdown remains the source of truth. [`buildBoard`](src/board.ts) derives the columns from the indexed tasks, a board configuration, and the calendar day.

Settings changes and external reloads share one Effect semaphore. Each change runs against the last confirmed settings after acquiring the permit. [`settings-schema.ts`](src/settings-schema.ts) validates the file shape; [`settings-file.ts`](src/settings-file.ts) handles migrations. Only a successful write publishes the new settings. Vault scans run separately, with bounded parallel reads and per-note errors. Closing the plugin interrupts background work.

For examples that run without Obsidian, see the [task and vault tests](tests/task-index.test.ts) and [settings tests](tests/settings-update.test.ts). The [documentation index](.agents/skills/external-docs/SKILL.md) links the upstream Elm behavior and version-specific API references.

## License

Distributed under the [MIT License](LICENSE). CardBoard Neo copyright © 2026 Jakub Husák. Original CardBoard copyright © 2021 roovo. The distribution includes the upstream copyright and permission notice, along with the MIT notice for the bundled Effect library.
