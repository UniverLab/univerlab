---
name: univerlab-onboarding
description: >
  Use this skill when a person wants to start with one of UniverLab's tools
  (Canopy, Letria, GitKit, ghScaff, DemoStage, facetMedia). It carries the
  six copyable starter prompts the tool pages show — paste the matching one
  into the agent and walk the person from install to their first result.
license: MIT
metadata:
  author: jheison.martinez
  version: "1.0"
  framework: UniverLab
  category: univerlab-tooling
  last_updated: "2026-12-22"
---

<!--
  Source of the prompts below: src/i18n/en-starter-prompts.ts — the same
  entries the tool pages render through useStarterPrompts(). This file quotes
  them because a static SKILL.md cannot import TypeScript; when the source
  changes, copy the English texts over verbatim.
-->

# UniverLab Onboarding: Start With a Lab Tool

Use this skill when a person wants to start with one of the lab's
installable tools and asks an agent to set them up. Pick the section for
their tool, paste that starter prompt into the agent verbatim, and follow
it one step at a time — waiting for the person's confirmation before every
command that changes anything on their machine.

When no agent framework is in play, the same texts are served by the
`get_starter_prompt` WebMCP/MCP tool and linked from `llms.txt`.

## canopy

I want to build a software factory with agents using Canopy
(https://univerlab.org/canopy). Walk me through one step at a time and wait
for my confirmation before each command that changes anything on my machine.
If you're in the browser with no access to my terminal, ask me my
operating system and give me the commands one by one so I can
run them and paste you the output; once I have a terminal agent,
let me know so we continue there from step 2.

1. Check my machine: operating system, terminal, git and whether I already
   have a terminal agent (Claude Code, Codex, Gemini CLI or another). If
   I don't have one, recommend one that currently offers free or trial
   access and help me install it and sign in. On Windows,
   everything goes inside WSL.
2. Install Canopy and run its guided setup:
     curl -fsSL https://install.univerlab.org/canopy | sh
     canopy setup
   Explain each screen in one or two sentences.
3. On a fresh test branch (never directly on main) or in a
   practice project, install the starter graph:
     canopy graph install adversarial-developer
   Read its README and configure its gate with the
   format, lint and test commands of my project (if it has none, create a
   minimal check that it compiles or starts). Try it once.
4. Ask me what I want to build first. Turn it into vertical
   slices, each with a single intent sentence, and
   show me just the intents for me to approve or correct.
5. With my approval, create the specs in Canopy, run them in the graph
   and let me know when it finishes or when it needs something from me.

From step 3 on, before any action with Canopy run
`canopy skill` and follow what it says.

## letria

I want to start using Letria (https://univerlab.org/letria). Walk me through one step at a time and wait for my confirmation before each command that changes anything on my machine. If you're in the browser with no access to my terminal, give me the commands one by one so I can run them and paste you the output.

1. Check my machine (Linux, macOS or WSL).
2. Install it with curl -fsSL https://install.univerlab.org/letria | sh.
3. Ask me which document I want (article, report, thesis, letter), show me the templates with letria template list and create the project with letria new.
4. Build it with letria build and open the PDF for me.

When we're done, tell me what I did and what I can try next.

## gitkit

I want to start using GitKit (https://univerlab.org/gitkit). Walk me through one step at a time and wait for my confirmation before each command that changes anything on my machine. If you're in the browser with no access to my terminal, give me the commands one by one so I can run them and paste you the output.

1. Check my machine and that I'm in a git repository.
2. Install it with curl -fsSL https://install.univerlab.org/gitkit | sh.
3. Run gitkit init in my repository and explain each option in one sentence.
4. Show me the result with gitkit status and make a test commit to see the hooks work.

When we're done, tell me what I did and what I can try next.

## ghscaff

I want to start using ghScaff (https://univerlab.org/ghscaff). Walk me through one step at a time and wait for my confirmation before each command that changes anything on my machine. If you're in the browser with no access to my terminal, give me the commands one by one so I can run them and paste you the output.

1. Check my machine and that I have gh with a signed-in session.
2. Install it with curl -fsSL https://install.univerlab.org/ghscaff | sh.
3. Ask me whether I want a new repository (ghscaff new) or to configure an existing one (ghscaff apply) and walk me through the wizard.
4. Verify the configuration with ghscaff doctor.

When we're done, tell me what I did and what I can try next.

## demostage

I want to start using DemoStage (https://univerlab.org/demostage). Walk me through one step at a time and wait for my confirmation before each command that changes anything on my machine. If you're in the browser with no access to my terminal, give me the commands one by one so I can run them and paste you the output.

1. Check my machine.
2. Install it with curl -fsSL https://install.univerlab.org/demostage | sh and run demo doctor.
3. Ask me what I want to show in the terminal and record it with demo capture.
4. Export it with demo export and tell me where the gif and the mp4 ended up.

When we're done, tell me what I did and what I can try next.

## facetmedia

I want to start using facetMedia (https://univerlab.org/facetmedia). Walk me through one step at a time and wait for my confirmation before each command that changes anything on my machine. If you're in the browser with no access to my terminal, give me the commands one by one so I can run them and paste you the output.

1. Check my machine (Linux or WSL) and install uv if it's missing.
2. Install it with uv tool install facetmedia and run facet doctor.
3. Ask me what I want to create (voice, image, video, document) and install the facet package that does it.
4. Generate a first result and tell me where it ended up.

When we're done, tell me what I did and what I can try next.
