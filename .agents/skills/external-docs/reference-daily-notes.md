# Daily Notes and Periodic Notes

- [Daily note preferences](https://github.com/liamcain/obsidian-daily-notes-interface/blob/502ede9670f8c1bb1e588318afe62b3e04ac5b3a/src/settings.ts#L11-L46) (L11–46) — the interface used by CardBoard 0.7.9 checks whether Periodic Notes has daily notes enabled, then falls back to the core plugin.
- [Date from filename](https://github.com/liamcain/obsidian-daily-notes-interface/blob/502ede9670f8c1bb1e588318afe62b3e04ac5b3a/src/parse.ts#L47-L78) (L47–78) — match the basename strictly against the final component of the date format when the format includes folders.
