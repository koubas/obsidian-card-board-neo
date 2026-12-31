# Elm parser reference

The adapter passes each [synthetic note](../../tests/compatibility/fixtures/) through CardBoard 0.7.9's `MarkdownFile.decoder`, `DataviewTaskCompletion.decoder` and `TaskList.fromMarkdown`.

## Regenerate the reference

Use Node.js as specified in the root `package.json`, the project dependencies (`npm ci`), Git, `tar`, and Elm 0.19.1. From the Neo repository root, clone CardBoard outside this repository and check out the pinned commit:

```sh
git clone https://github.com/roovo/obsidian-card-board.git /path/to/obsidian-card-board
git -C /path/to/obsidian-card-board switch --detach fe34e81163474dc8f12e67a2b720ab0f42e98f7b
npm run compatibility:generate -- /path/to/obsidian-card-board
```

If `elm` is not on `PATH`, run the same adapter with the upstream npm compiler wrapper:

```sh
npm exec --yes --package elm@0.19.1-6 -- npm run compatibility:generate -- /path/to/obsidian-card-board
```

The launcher verifies the checkout revision and compiler version, exports the commit into a temporary directory, copies in the adapter and runs `elm make --optimize` with the upstream `elm.json`. Elm downloads any missing pinned dependencies into its package cache. The adapter needs no upstream `npm install` or generated interop files. The temporary export is removed after the run.

The generator checks the case IDs and result shapes, sorts cases by ID and formats the reference with the project's pinned Biome. It writes a temporary sibling of [`elm.json`](../../tests/compatibility/expected/elm.json) and renames it over the previous file. A failed generation leaves the previous file in place. Review the diff before committing it.

## Check the [smoke cases](../../tests/compatibility/fixtures/smoke.json)

The plain task appears at zero-based line `0`, and the note without tasks returns `[]`. For the frontmatter case, the parent and child appear at lines `4` and `5`, respectively. Both inherit `Release`, and their own `Parent` and `Child` tags remain separate. The parent is unchecked with autocomplete enabled; the child is checked and its offset timestamp resolves to `1774459800000` milliseconds.
