# univerlab-onboarding

Onboarding skill for UniverLab's installable tools.

Teaches an agent what to do when a person wants to start with one of the
lab's tools (Canopy, Letria, GitKit, ghScaff, DemoStage, facetMedia): pick
the tool's section, paste that starter prompt verbatim, and walk the person
from install to first result one step at a time.

The prompts are the same texts the tool pages show under "Starter prompt"
and the `get_starter_prompt` WebMCP/MCP tool serves — quoted here because a
static SKILL.md cannot import TypeScript. The source of truth is
`src/i18n/en-starter-prompts.ts`; when it changes, copy the English texts
over verbatim.

## Contents

- [SKILL.md](SKILL.md) — when to use it and the six starter prompts.
- [LICENSE](LICENSE) — MIT.

## License

MIT — see [LICENSE](LICENSE).
