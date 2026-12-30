# OpenSpec

- [2.5.0: openspec init](https://github.com/Fission-AI/OpenSpec/blob/v2.5.0/docs-lab/reference/cli.md#openspec-init) (L72-L149) — `--tools none` initializes the project without installing agent skills.
- [Install the skills once for every project](https://github.com/Fission-AI/OpenSpec/blob/v2.5.0/docs-lab/start/setup.md#install-the-skills-once-for-every-project) (L140-L148) — contributors select their tools with `--scope global --tools <ids>` and refresh skills with `openspec update`.
- [Support matrix](https://github.com/Fission-AI/OpenSpec/blob/v2.5.0/docs-lab/reference/supported-tools.md#support-matrix) (L41-L98) — the `opencode` target reads the shared `.agents/skills/` directory.
- [Project configuration](https://github.com/Fission-AI/OpenSpec/blob/v2.5.0/docs-lab/customize/project-config.md#the-fields) (L61-L103) — `context` reaches all artifacts; `rules` can target individual artifacts such as `design` and `tasks`.
