# Biome

- [markdown.parser.frontmatter](https://biomejs.dev/reference/configuration/#markdownparserfrontmatter) and [2.6.12 configuration schema](https://github.com/biomejs/biome/blob/691c06857888c5107cf320e5441cf38f5b6ec0dc/packages/@biomejs/biome/configuration_schema.json#L3453-L3457) (L3453–3457) — enable YAML frontmatter parsing so `npm run format` preserves the skill description and its technology list.
- [2.6.12 npm launcher](https://github.com/biomejs/biome/blob/691c06857888c5107cf320e5441cf38f5b6ec0dc/packages/@biomejs/biome/bin/biome#L42-L80) (L42–80) — the Elm reference generator invokes the pinned launcher with Node. It forwards arguments, standard streams and the platform binary's exit status, so the generator can format JSON before replacing the reference.
