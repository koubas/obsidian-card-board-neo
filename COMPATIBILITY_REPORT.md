# CardBoard Neo compatibility report

This report compares CardBoard Neo with [roovo’s original CardBoard](https://github.com/roovo/obsidian-card-board). So far, it covers how the two plugins read tasks from Markdown.

## Markdown task parsing

**Last checked:** 2026-12-31 · [Neo `1582de8`](https://github.com/koubas/obsidian-card-board-neo/commit/1582de8ee8a426f2a45f08de983e2b69eb8fedfc) · [CardBoard 0.7.9 `fe34e81`](https://github.com/roovo/obsidian-card-board/tree/fe34e81163474dc8f12e67a2b720ab0f42e98f7b)

If you’re moving to Neo, **check subtasks whose only text is a tag**. Neo treats them as notes. You may also see fewer tasks from code examples and comments, and more tasks from lists with extra spaces or tabs.

Both parsers agreed on **69 of 100 synthetic notes**, including the examples with mixed bullet styles, nested tags and inherited deadlines. The other 31 notes produced [50 reviewed differences](tests/compatibility/differences.json), with no unexpected differences. One note can account for several differences: the parsers disagree on both the title and the tag in `- [ ] Learn #C++`.

| Area                                                                        |   Cases | Exact matches | Different cases | Original better | Neo better |
| --------------------------------------------------------------------------- | ------: | ------------: | --------------: | --------------: | ---------: |
| [Basic examples](tests/compatibility/fixtures/smoke.json)                   |       3 |             3 |               0 |               0 |          0 |
| [Tasks and hierarchy](tests/compatibility/fixtures/tasks.json)              |      30 |            22 |               8 |               1 |          7 |
| [Tags](tests/compatibility/fixtures/tags.json)                              |      13 |            11 |               2 |               0 |          2 |
| [Markdown](tests/compatibility/fixtures/markdown.json)                      |      12 |             1 |              11 |               0 |         11 |
| [Frontmatter](tests/compatibility/fixtures/properties.json)                 |       9 |             7 |               2 |               0 |          2 |
| [Deadlines](tests/compatibility/fixtures/deadlines.json)                    |      14 |            12 |               2 |               0 |          2 |
| [Completion and autocomplete](tests/compatibility/fixtures/completion.json) |      19 |            13 |               6 |               0 |          6 |
| **Total**                                                                   | **100** |        **69** |          **31** |           **1** |     **30** |

The tests measure agreement. The last two columns give a **manual assessment** of each differing note, based on preserving useful checkboxes, keeping Markdown intact and interpreting dates correctly. The examples deliberately explore edge cases, so the counts cannot predict how often a difference will occur in your vault.

### Where the original handles a subtask better

```text
- [ ] Parent
  - [ ] #child
  - [ ] Visible
```

In `hierarchy-empty-child-title`, CardBoard recognizes both children. Neo requires a title after removing metadata, so it keeps the `#child` line in the parent’s notes. Only `Visible` appears as a subtask. To keep the first checkbox available on the card, give it a title such as `- [ ] Call Sam #child`.

### Other differences you may notice

- **Checkboxes and spacing.** Neo accepts extra spaces or a tab between the bullet and checkbox, and a tab after the checkbox. It preserves repeated spaces and tabs inside titles. CardBoard joins words with single spaces.
- **Code, links and comments.** Neo skips checkboxes in fenced examples and multiline comments. It ignores hashtags inside code, link labels and comments when collecting task tags. In `code-inline`, CardBoard assigns a deadline from an `@due(...)` example inside backticks. Neo keeps that example literal.
- **Tags and punctuation.** Neo reads `Learn #C++` as title `Learn` and tag `C++`. CardBoard returns `Learn ++` and tag `C`. Neo also keeps commas and periods attached to the preceding word when removing tags from a title.
- **Frontmatter.** In `properties-crlf`, the checkbox is on the fourth line. CardBoard reports the fifth line and misses the `Work` property tag. Neo finds the checkbox on the fourth line and includes `Work`. Neo also accepts a quoted property tag with a leading `#`.
- **Deadlines.** Both parsers honor inherited file dates and `@due(none)`. Both leave `@due(2026-03-26).` in the title because of the period. Neo additionally recognizes `[due::2026-03-26]` and `📅2026-03-26` without a space before the date.
- **Completion history.** Neo reads both the default Dataview completion field and the configured field, including older text markers after switching to emoji or disabling tracking. Neo also reads fractional seconds and leaves an invalid time such as `25:30` visible. CardBoard rolls that time into the next day.
- **UTC offsets.** In `completion-negative-offset`, `23:58` at `-03:30` corresponds to `03:28 UTC` the next day. Neo returns that time. CardBoard applies the minus sign only to the hours and returns `02:28 UTC`.

### Scope and evidence

The [saved Elm results](tests/compatibility/expected/elm.json) include the complete input for each note. The [comparison](tests/compatibility/compare.ts) checks task order, parentage, source lines, titles, case-sensitive tag sets, effective deadlines, checkbox state, completion time and autocomplete. The fixtures supply file dates, Dataview settings and decoded YAML properties or a simulated YAML error. The test uses UTC for timestamps without an offset.

The comparison with CardBoard currently excludes Obsidian’s YAML decoder, board placement, filters, settings migration, the UI and note edits. See [how to reproduce and update the report](tests/compatibility/MAINTENANCE.md).
