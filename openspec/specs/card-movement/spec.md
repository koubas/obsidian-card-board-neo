# card-movement Specification

## Purpose

Let users move a card between tag columns by editing the tags on its main task line, with control over which tags the move removes.

## Requirements

### Requirement: Choose a destination in the current board view

Users SHALL be able to drag a card or choose **Move to column** from its context menu to request the same moves within one board view. Both endpoints MUST be expanded columns for an exact tag or Untagged. Dragging SHALL highlight eligible destinations, including empty ones.

#### Scenario: Drag from the card background

- **GIVEN** a card in an eligible source column
- **WHEN** the user presses the primary mouse button anywhere on the card background
- **THEN** the drag cursor appears only after the press and moving the pointer can start a card drag
- **AND** releasing without dragging restores the normal cursor and makes no edit

#### Scenario: Interact with card content

- **WHEN** the user selects text or interacts with a link, tag, checkbox or button
- **THEN** the interaction keeps its usual behavior without starting a card drag

#### Scenario: Drop into an empty column

- **GIVEN** a card in `#status/todo` and an empty `#status/doing` column
- **WHEN** the user drags the card over the empty column
- **THEN** the column is highlighted and accepts the drop
- **AND** hovering alone leaves the note unchanged

#### Scenario: Move without dragging

- **WHEN** the user chooses **Move to column** from the card's context menu
- **THEN** the user can choose any eligible drop destination without dragging
- **AND** choosing it applies the same checks and confirmation rules as a drop

#### Scenario: Unsupported endpoints

- **WHEN** either endpoint is a date column, Undated, Completed, Other Tags, a prefix query such as `#status/`, or a collapsed column
- **THEN** the move is unavailable and cannot change the note

#### Scenario: Equivalent destinations

- **WHEN** the user drops a card on its own column or another column for the same tag ignoring case
- **THEN** the note and board settings remain unchanged

### Requirement: Isolate card drags

The board SHALL accept only a card drag begun in the same live view. It SHALL clear drag feedback when the drag ends, the board redraws or the view closes. A card drag MUST NOT reorder columns or tabs.

#### Scenario: Foreign drag

- **WHEN** a user drags a card from another view, text from an editor, a link, a column header or a board tab over a column
- **THEN** the board does not interpret it as a card move

#### Scenario: Abandoned drag

- **WHEN** the user cancels the drag, releases outside a destination or switches boards before dropping
- **THEN** no edit occurs and no destination remains highlighted
- **AND** a later drop cannot reuse the abandoned drag

### Requirement: Update the main task's inline tags

For a move to an exact tag, the board SHALL replace the source column's inline tag on the main task or add the target tag when moving from Untagged. It SHALL match tags case-insensitively, remove all occurrences of the source tag and avoid adding a duplicate target tag on that line.

#### Scenario: Move one occurrence of a card shown in several columns

- **GIVEN** `- [ ] Ship #Todo #work` appears in the `#todo` and `#work` columns
- **WHEN** the user moves the card from `#todo` to `#doing`
- **THEN** the line becomes `- [ ] Ship #doing #work`
- **AND** the card belongs to `#doing` and `#work` and leaves `#todo`

#### Scenario: Target tag already present

- **WHEN** the user moves `- [ ] Ship #todo #Doing #TODO` from `#todo` to `#doing`
- **THEN** the line becomes `- [ ] Ship #Doing`

#### Scenario: Assign the first tag

- **WHEN** the user moves `- [ ] Ship ^ship` from Untagged to `#status/doing`
- **THEN** the line becomes `- [ ] Ship #status/doing ^ship`

### Requirement: Confirm clearing multiple tags

Moving to Untagged SHALL remove the main task's only inline tag without a prompt. If the move would clear multiple inline tag occurrences, the board MUST identify the task, list every removal including hidden tags, and require explicit confirmation before writing.

#### Scenario: Clear a single tag

- **WHEN** the user moves `- [ ] Ship #todo` to Untagged
- **THEN** the line becomes `- [ ] Ship` without a confirmation dialog

#### Scenario: Confirm all removals

- **GIVEN** `- [ ] Ship #todo #work` appears in `#todo` with the column tag hidden
- **WHEN** the user moves it to Untagged
- **THEN** the dialog lists both `#todo` and `#work` for Ship and the note remains unchanged
- **AND** confirming removes both tags in one edit

#### Scenario: Cancel removal

- **WHEN** the user cancels or dismisses the confirmation
- **THEN** the board leaves all tags and card placements intact

### Requirement: Reject moves that cannot reach the requested column

A move MUST leave the source column and qualify for the destination under the board's filters and completion rules using only edits to the main task line. If this is impossible, the board SHALL explain the reason and leave the note unchanged, without offering to remove protected tags.

#### Scenario: Source tag also inherited

- **GIVEN** `#todo` appears in the note properties and on the main task
- **WHEN** the user attempts to move the card from `#todo` to `#doing`
- **THEN** the board explains that the note still supplies `#todo` and makes no edit

#### Scenario: Subtask supplies the source tag

- **GIVEN** only an open subtask supplies `#todo`
- **WHEN** the user attempts to move its parent card from `#todo` to `#doing`
- **THEN** the board explains that the tag belongs to a subtask and edits neither line

#### Scenario: Clearing the main task would leave tags

- **GIVEN** a main task with `#todo #work` and a tag in the note properties or on any subtask
- **WHEN** the user attempts to move the card to Untagged
- **THEN** the board explains why the card would still have tags and offers no removal confirmation

#### Scenario: Destination would exclude the task

- **WHEN** a move would fail a board filter or the destination treats the task as complete because all matching subtasks are done
- **THEN** the board explains why the card cannot appear in that column and makes no edit

### Requirement: Preserve unrelated Markdown

A move SHALL change only the requested inline tag tokens and their adjacent separators on the main task line. It MUST preserve unrelated text, formatting, line endings, metadata, block IDs, note properties and subtasks.

#### Scenario: Literal tags and mixed metadata

- **GIVEN** a note with mixed CRLF and LF endings and a task containing inline code `#todo`, a link with `#todo` in its label, a real `#todo` tag, date markers and a block ID
- **WHEN** the user moves the card to `#doing`
- **THEN** only the real tag changes and all other bytes of the note are preserved

### Requirement: Commit only the requested move

The board SHALL save a move as a single note edit, reject stale or overlapping changes to the same task and derive the resulting card placements and order from the saved note. A failed move SHALL report the problem and allow a retry against refreshed data.

#### Scenario: Approval becomes stale

- **GIVEN** a dialog lists `#todo` and `#work` for removal
- **WHEN** someone adds `#urgent` to the task before the user confirms
- **THEN** the move is rejected and all three tags remain

#### Scenario: Context changes without changing the main line

- **WHEN** the destination is reconfigured before submission or a new property or subtask tag invalidates the move before the note is written
- **THEN** the board rejects the stale move without changing the note

#### Scenario: Repeated request or failed save

- **WHEN** a second move targets the same task while the first save is pending
- **THEN** only the first save can change the note
- **AND** if that save fails, the board reports the error, refreshes the card and permits a retry

#### Scenario: Successful save in a shared note

- **WHEN** the move succeeds and the note is reread
- **THEN** each open view reflects the updated tags according to its own columns, filters and automatic ordering
- **AND** the drop position does not change board settings or the order of lines in the note
