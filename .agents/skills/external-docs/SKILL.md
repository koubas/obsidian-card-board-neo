---
name: external-docs
description: |-
    Load before consulting external documentation for implementation or research, including technologies not yet indexed. Update the index with verified references.
    Documented tech:
    - Biome
    - CardBoard (Elm)
    - Daily Notes and Periodic Notes
    - Dataview
    - Effect
    - Electron
    - Moment
    - Obsidian
    - OpenCode
    - OpenSpec
    - Playwright
    - TypeScript
---

# External Documentation

Before consulting external documentation, read the relevant technology index below if one exists. Prefer checking the documentation for the installed version over relying on memory. Follow up with the package source, declarations, or upstream tests when an API or behavior is unclear.

## Maintaining the index

Whenever you use external documentation to answer a concrete question or solve a problem in this project, record the verified reference in the matching technology file.

For the first reference to a new technology:

1. Create `reference-<technology>.md` beside this file using a lowercase, hyphenated slug. Start with the technology name as an H1 and add the verified entry.
2. Link the file under **Technology indexes** below using a relative link.
3. Add the technology to the `Documented tech:` list in the frontmatter `description`.

Keep each entry specific:

- Link directly to the section or subpage you verified, including the anchor when available.
- State the concrete case it answered so future lookups can match the problem.
- Include the line range or section number when the source provides one.
- Merge duplicates and update stale entries.

Entry format:

```markdown
- [Section title](https://example.com/page#anchor) (L120-L148) — <concrete case this resolved>
```

## Technology indexes

- [Biome](./reference-biome.md)
- [CardBoard (Elm)](./reference-cardboard.md)
- [Daily Notes and Periodic Notes](./reference-daily-notes.md)
- [Dataview](./reference-dataview.md)
- [Effect](./reference-effect.md)
- [Electron](./reference-electron.md)
- [Moment](./reference-moment.md)
- [Obsidian](./reference-obsidian.md)
- [OpenCode](./reference-opencode.md)
- [OpenSpec](./reference-openspec.md)
- [Playwright](./reference-playwright.md)
- [TypeScript](./reference-typescript.md)
