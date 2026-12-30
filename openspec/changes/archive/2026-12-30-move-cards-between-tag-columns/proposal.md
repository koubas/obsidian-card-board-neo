# Proposal

## Why

Moving a task from `#todo` to `#doing` currently requires opening the note and editing its tags. A card can appear in several columns, so moving it from the board should change only the tags the user intends to edit.

## What Changes

- First, isolate column membership, tag origins, Markdown edits and column rendering in a behavior-preserving refactoring commit.
- Then let users drag a card between exact tag columns and Untagged in the same board view. Offer the same destinations through **Move to column** in the card's context menu.
- Replace the source tag on the main task line while preserving unrelated tags. Moving from Untagged adds a tag. Moving to Untagged clears the line's tags. When clearing multiple tags, list all of them, including hidden ones, and ask for confirmation.
- Explain and block moves that would require editing note properties or subtasks, leave the card in the source column, or hide it from the destination. Reject stale moves before changing the note.
- Keep date columns, Completed, Other Tags and tag queries ending in `/` outside the first release. Cards keep their automatic order.

## Capabilities

### New Capabilities

- `card-movement`: Move a card between eligible columns by safely editing the main task's inline tags.

### Modified Capabilities

## Impact

- Board placement and the due date preview, Markdown parsing and editing, and the task write path through `Vault.process`.
- Board and card controls, drag feedback in `styles.css`, regression and movement tests, and the README's instructions for moving cards.
- No new dependency, settings change, migration or persistent card position.
