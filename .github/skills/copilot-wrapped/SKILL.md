---
name: copilot-wrapped
description: "Generate a Spotify-Wrapped-style, self-contained animated HTML 'year in review' story from the user's LOCAL GitHub Copilot CLI and VS Code Copilot chat sessions. Use when the user asks for a Copilot Wrapped, a year/activity retrospective, or to summarize their Copilot usage from local session data. Fully offline and read-only; it never uploads, edits, or moves session data."
argument-hint: "[YEAR] [flags]  e.g. 2026"
---

# Copilot Wrapped

Turns local GitHub Copilot CLI sessions (`~/.copilot`) and local VS Code Copilot
chat sessions into one animated, 9:16, self-contained HTML story in the
Spotify-Wrapped style. The tool is `copilot-wrapped` (Node.js >= 18, zero runtime
dependencies). It reads source data read-only and makes no network requests.

## Before you run

- Confirm Node.js 18+ is available: `node --version`.
- The story is built from the user's OWN local Copilot data on THIS machine. If
  they have little or no Copilot/VS Code chat history, the run still succeeds but
  reports low coverage; do not invent data to fill the gap.
- Respect the privacy contract below. Never ask for, paste, or print raw prompts,
  responses, tool arguments/outputs, or absolute home paths.

## Locate and run the CLI

Try these in order and use the first that works:

1. On PATH (installed via `npm install -g github:raswinraaj/copilotwrapped`): `copilot-wrapped ...`
2. From the `copilotwrapped` checkout that contains this skill (two levels up
   from this file): `node <repo-root>/bin/copilot-wrapped ...`
3. If this skill directory also ships `bin/` and `src/` (bundled distribution):
   `node <skill-dir>/bin/copilot-wrapped ...`
4. Fallback (needs Node 18+ and git, fetches from GitHub):
   `npx -y github:raswinraaj/copilotwrapped ...`

Verify with `--version`. If the tool is not present anywhere, help the user get
it: `npm install -g github:raswinraaj/copilotwrapped` (it is not published to
npm) or clone the project and run from the checkout. Do not fabricate a run when
the tool cannot be located.

## Common invocations

| Goal | Command |
| --- | --- |
| Current year, all sources | `copilot-wrapped` |
| Specific year | `copilot-wrapped 2026` (or `--year 2026`) |
| All history | `copilot-wrapped --all` |
| Share-safe / anonymized | `copilot-wrapped --private` |
| Personalized share card | `copilot-wrapped --name "Sam"` |
| Only VS Code, or only CLI | `copilot-wrapped --source vscode` / `--source cli` |
| Synthetic preview (marked) | `copilot-wrapped --demo --no-open` |
| Inspect coverage WITHOUT content | `copilot-wrapped --diagnose` |
| Machine-readable aggregates | `copilot-wrapped --json` |
| Custom output path | `copilot-wrapped --out story.html` |
| Extra data roots | repeat `--copilot-dir` / `--vscode-user-data` |

By default the story shows the user's real project folder names so they can
recognize their own work. `--private` is an explicit opt-in: it replaces names
with Project A/B/C aliases for share-safe output. Do not add `--private` unless
the user asks for anonymized output.

Default output is `~/copilot-wrapped-<year>.html`; it opens in a browser unless
`--no-open` is passed. Report the output path back to the user.

## Privacy contract (non-negotiable)

- Source Copilot/VS Code files are read-only. Never edit, rename, delete,
  migrate, vacuum, or reindex them, and never open their SQLite database for
  writes.
- Everything runs offline. No uploads, analytics, CDNs, or network requests.
- Generated HTML/JSON contains aggregates only — never raw prompts, responses,
  tool arguments/outputs, or code.
- It is the user's own data on their own machine: keep real project folder
  names visible by default. `--private` is opt-in for share-safe output only —
  projects become Project A/B/C and the share card never includes project names
  or absolute paths.
- To answer "what data did you find?" use `--diagnose` (roots, counts, formats,
  metric coverage) — it prints no conversation content.

## Edge cases

- No sessions found: the tool says so and suggests `--demo`, `--copilot-dir`, or
  `--vscode-user-data`. Offer the demo or a custom root rather than inventing data.
- Partial or unknown metrics are labeled partial/unavailable; never treat them as 0.
- Corrupt or changed session files degrade per session, not the whole run.
- The ledger (aggregate-only cache) lives outside Copilot/VS Code folders; use
  `--no-ledger` to skip it or `COPILOT_WRAPPED_HOME` to relocate it.