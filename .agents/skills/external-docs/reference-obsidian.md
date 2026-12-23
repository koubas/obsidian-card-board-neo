# Obsidian

- [Plugin data and external changes](https://github.com/obsidianmd/obsidian-api/blob/3dd534d82a0bba0cc383657c95d83fa351646d72/obsidian.d.ts#L7376-L7413) (L7376–7413) — `loadData` returns `null` on a fresh install. Reload through the same validated settings path when `onExternalSettingsChange` fires after sync.
- [Vault: modify files](https://github.com/obsidianmd/obsidian-developer-docs/blob/main/en/Plugins/Vault.md#L66-L97) (L66–97) and [Vault.process](https://github.com/obsidianmd/obsidian-api/blob/3dd534d82a0bba0cc383657c95d83fa351646d72/obsidian.d.ts#L10432-L10447) (L10432–10447) — the atomic callback receives the current text and must return the changed Markdown synchronously. Check the snapshot inside this callback.
