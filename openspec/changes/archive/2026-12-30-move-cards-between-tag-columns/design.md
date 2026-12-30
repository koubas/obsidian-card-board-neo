# Design

## Context

See [the proposal](proposal.md) for motivation and [card movement](specs/card-movement/spec.md) for the behavior.

`buildBoard` derives several possible placements for a task. Matching subtasks can even make a particular column treat an unchecked parent as complete. A card's path and line identify the task, but only the column where the gesture began tells us which tag to replace.

The index reads YAML properties. `editMarkdown` currently reparses the note without the YAML parser. Also, `TaskLine.tags` merges property and inline tags into a set. Subtracting `inlineTags` from that set loses a property tag when the same tag appears in both places.

## Goals / Non-Goals

**Goals:**

- Make placement and editing independently testable before introducing a gesture.
- Use the same move decision for feedback, confirmation and the final note edit.
- Keep transient input local to one view and share saved changes through the task index.

**Non-Goals:**

- Persisting card positions, adding column IDs or migrating board settings.
- Building a general drag framework, editing several task lines or implementing a custom touch gesture.

## Decisions

### Stage 1: Refactor without changing behavior

1. **Extract single-task placement in `src/board.ts`.** Prepare the board filters, named tags and day once per board evaluation. Return the column indices a given task belongs to, including the existing completion decision. `buildBoard` collects the results, sorts and limits cards; `DueDialog` uses the same calculation for its preview. Calling `buildBoard` for each candidate would allocate and sort lanes during the gesture.
2. **Preserve tag origins and share parsing options.** Keep the note's property tags on the parsed `Task` alongside the existing merged and inline tags. Share the file-level list across tasks. Supply the same YAML parser, file date and completion field to indexing and the synchronous edit callback through the vault adapters. Keep malformed YAML handling and existing edit conflict checks covered by regression tests.
3. **Separate line editing from note access.** Extract the current-task lookup, token operations and replacement of a line with its original terminator from `src/edits.ts`. Reuse `task-line.ts` token spans and block ID handling. Reconstructing a line from its display title would discard formatting and metadata.
4. **Expose the column and card elements.** Extract the column renderer in `BoardView` and have `renderCard` return its element. Expose the list even when it contains only “No tasks”. Keep the existing `reorderList` behavior for headers and tabs; its list indices describe a settings edit.

Review this stage as a separate commit in the same PR. Run the existing suite plus the new regression cases before introducing movement.

### Stage 2: Plan a move from its source column

Add a pure `planCardMove` in `src/card-move.ts`. Inputs include the board snapshot, source and destination indices, task snapshot and day. Resolve indices against that snapshot; column labels can change and a card can occur more than once. Return `NoChange`, `Blocked(reason)`, `Ready(edit)` or `NeedsConfirmation(edit, removals)`.

Check endpoint eligibility and source membership first. Build the candidate with a pure line transformation:

- For an exact tag, replace the first source token in place and remove repeated source tokens. If the destination already occurs on the line, keep its original spelling and remove only source tokens.
- From Untagged, insert the destination before any block ID or trailing whitespace.
- To Untagged, collect every inline tag occurrence in source order, including hidden ones. Count tokens because the displayed set loses repetitions.

Reparse the candidate line with its property tags, keep the subtasks, and evaluate placement again. Require the destination to be present and the source absent. This catches inherited tags, filters and completion rules before requesting confirmation. A second set of tag-only predicates would miss these cases. Placement is independent of pagination.

### Bind approval to one edit

Both entry points use `confirmAction` for multiple removals. Capture the original task, board, endpoints and exact removal list. Cancellation dispatches nothing. At submission, reject changed board definitions or an expired view interaction. Carry the move as a typed `Edit` through the existing flow:

```text
TaskEditRequested --> update --> WriteTask --> writeTask --> Vault.process
                                                            |
Task index refresh <-- TaskSaved / TaskSaveFailed <----------+
```

In `update`, compare the board snapshot with the current configuration and use the parent line's pending check. Inside `Vault.process`, validate the task snapshot and repeat the plan on the current note, including properties and children. Require the same edit and any required approval for that exact list. Abort on a conflict through the existing typed failure path. Separate remove and add commands could leave a task half moved after a failure.

Keep the write in the runtime's Effect scope. The existing result messages clear the pending line and refresh the note. Moving DOM nodes optimistically would leave other occurrences and views inconsistent.

### Scope drag state to the rendered board

In `src/ui/card-drag.ts`, enable native dragging and show the drag cursor only after a primary mouse press on the card background. Keep selectable text, links, tags, checkboxes and buttons outside the gesture. Mouse release or loss of window focus ends the press but can occur before a native drop. Keep the active drag and its feedback independent of the press. Offer **Move to column** in the card context menu.

Keep the source in a closure per board render. Accept only that session; put no note data in the drag payload. Bind expanded lists before the empty-list return. Compute feedback once per drag, explain blocked destinations and recheck on drop. Clear state on drop, drag end and renderer unload. Keep hover feedback local because `BoardView.dispatch` replaces the rendered elements on every view message.

## Risks / Trade-offs

- **A property or subtask changes during confirmation** → Recheck placement in the note transaction even when the parent line still matches. Reject an invalidated move without expanding the approved edit.
- **A syntactically valid edit changes unrelated text** → Verify exact Markdown output and round-trip placement with links, comments, code, repeated tags, mixed date syntax, block IDs and mixed line endings.
- **A redraw interrupts a drag** → Cancel the gesture and require a fresh drag. This avoids applying an old column index to a new board.
- **Native drag support varies by device** → Exercise the context menu with the same planner and confirmation flow as dragging.

## Migration Plan

Ship both stages in one PR. The refactoring commit can stand alone if the interaction needs to be reverted. No stored data migration is required. Reverting the feature leaves previously saved Markdown edits in the notes.
