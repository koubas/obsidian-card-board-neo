# Tasks

Complete stage 1 as a separate commit in this PR before starting stage 2. See the [design](design.md) and [movement scenarios](specs/card-movement/spec.md).

## 1. Stage 1: Refactor placement, editing and rendering

- [x] 1.1 Extract single-task placement in `src/board.ts` and reuse it in `buildBoard` and `DueDialog`. In `tests/board.test.ts`, verify matching columns for overlapping tags and dates, filters and completion through subtasks.
- [x] 1.2 Retain property tags separately on `Task`. In `tests/markdown.test.ts`, verify the same tag can come from the parent, properties and a child simultaneously, including the existing fallback for malformed YAML.
- [x] 1.3 Share parse options between the note reader and writer. Verify with a fake YAML parser that the current task read during a write includes the same property tags as the indexed task.
- [x] 1.4 Extract snapshot lookup, token editing and line replacement in `src/edits.ts` and `src/task-line.ts`. Run `tests/edits.test.ts` and `tests/task-update.test.ts` to verify existing edits, conflict handling and line endings.
- [x] 1.5 Extract column rendering in `BoardView` and return the card element from `renderCard`. Check empty lists, pagination, scroll restoration, due date previews and header/tab reordering in Obsidian.
- [x] 1.6 Run `npm run check` and review the refactoring diff for unchanged user behavior before adding move actions.

## 2. Stage 2: Plan tag moves

- [x] 2.1 Implement the pure tag transformation using token spans. In `tests/edits.test.ts`, compare exact output for repeated and mixed-case tags, an existing target, links, code, comments, mixed date formats, block IDs and mixed CRLF/LF.
- [x] 2.2 Implement `planCardMove` in `src/card-move.ts`. In `tests/card-move.test.ts`, cover exact nested tags, Untagged in both directions, equivalent tags, collapsed columns and unsupported endpoints.
- [x] 2.3 Recalculate membership for the candidate. Verify that inherited tags, matching children, completion and filters block ineffective moves, while a move from one of several columns preserves unrelated memberships.
- [x] 2.4 Collect the exact removals for Untagged. Verify one token needs no prompt, multiple occurrences include every hidden tag in source order, and blocked moves never request confirmation.

## 3. Stage 2: Save a single guarded edit

- [x] 3.1 Extend `Edit` and handle the move through `TaskEditRequested`. Test `update` for changed board definitions, a pending parent line and one `WriteTask` for an accepted move.
- [x] 3.2 Recheck the plan and approval inside `Vault.process`. Use `tests/services.ts` to change the parent, property tags or child tags after planning. Verify stale moves preserve the current note, including tags added during confirmation.
- [x] 3.3 Test the runtime with a delayed or failed write. Verify a duplicate request cannot write twice, failure refreshes the note and permits retry, and a queued callback after unload cannot edit Markdown.
- [x] 3.4 Round-trip a successful move through the writer, `parseTasks` and `buildBoard`. Verify one note edit, no settings write, correct placements on two boards and automatic ordering.

## 4. Stage 2: Connect the board controls

- [x] 4.1 Allow dragging from the entire card background and show the drag cursor only after a primary mouse press. Add **Move to column** to the card context menu. Verify each entry point offers the same eligible destinations and explains blocked moves.
- [x] 4.2 Connect native drag events in `src/ui/card-drag.ts` and style the feedback in `styles.css`. Check an empty column accepts drops and hovering, cancelling or dropping on an invalid target leaves the note untouched.
- [x] 4.3 Route both entry points through the same confirmation and submission logic. Verify the dialog lists hidden tags, dismissal sends no edit, and accepting sends only the reviewed change.
- [x] 4.4 Clear the drag on redraw, drop, cancellation and unload. Check two views, switching boards, editor drags, text selection, links, checkboxes and header/tab reordering for interference.
- [x] 4.5 Update **Working with cards** and **Boards and filters** in `README.md`. Check the examples against the supported columns, menu, protected tags, confirmation and automatic sorting.

## 5. Stage 2: Verify the integrated feature

- [x] 5.1 Build the test vault with `npm --prefix ../.. run build` and launch `../../obsidian`. Move a card visible in two columns, check both views and the source note, then repeat with an unsaved editor change and verify the move is rejected.
- [x] 5.2 Run `npm run check` on the complete change and resolve any lint, formatting, OpenSpec, test, type or build failures.
