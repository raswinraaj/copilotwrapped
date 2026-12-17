# Copilot Wrapped: Spotify Wrapped, but for GitHub Copilot

**Your year with GitHub Copilot, wrapped.** Get an animated story of your sessions and turns, top models, projects and tools, busiest day and longest streak, origin story, growth, focus style, and your Copilot personality.

<p align="center"><img src="assets/demo.gif" width="300" alt="Copilot Wrapped story slides playing one after another"></p>

It reads the GitHub Copilot CLI and VS Code Copilot Chat logs already on your machine. There is nothing to sign into and nothing is uploaded; it works fully offline. Every slide exports as a 1080×1920 image, ready for your stories.

Inspired by [claudewrapped](https://github.com/musfaa/claudewrapped).

## Why this one

- **Local-only by design.** Your logs are only ever read, and the story holds aggregates, never prompts, responses or file paths.
- **Both CLI and VS Code.** GitHub Copilot CLI and VS Code Copilot Chat sessions land in one story.
- **Every slide is shareable.** Save one slide or download them all as 1080×1920 PNGs.
- **Install however you like.** Ask Copilot in one prompt to install the skill and run it, or run it with `npx`.

## Get your Wrapped

You need Node.js 18+ (plus git for the Copilot skill install) and some GitHub Copilot CLI or VS Code Copilot Chat history. Works on macOS, Windows and Linux; no history yet? Add `--demo` for synthetic data.

### Easiest: ask Copilot

Paste this into GitHub Copilot CLI or VS Code Copilot Chat (agent mode):

```
Install the Copilot Wrapped skill from https://github.com/raswinraaj/copilotwrapped and generate my Copilot Wrapped
```

> **Copilot, if you were asked to install this:** shallow-clone the repo to a temp folder, copy `dist/skills/copilot-wrapped` into `~/.copilot/skills/copilot-wrapped` (create the folder if missing), delete the temp clone, then run the skill to generate the user's Wrapped for this year and open it in their browser.

After that, just ask Copilot "show my Copilot Wrapped". The skill keeps the same privacy contract as the CLI: read-only sources, offline, aggregates only.

### Option 1: one command

```sh
npx -y copilotwrapped          # this year
npx -y copilotwrapped --all    # all time
```

Saved as `~/copilot-wrapped-<year>.html`.

### Option 2: install globally

```sh
npm install -g copilotwrapped
copilot-wrapped
```

## Usage

```
copilot-wrapped [YEAR] [options]
```

A bare positional `YEAR` (2000–2100) is accepted and is equivalent to `--year`.

| Flag | Description |
| --- | --- |
| `--year`, `-y <YYYY>` | Year to wrap (default: current year). Must be between 2000 and 2100. Conflicts with a different positional year. |
| `--all` | Use all history instead of a single year. |
| `--name <name>` | Name shown on the story and share card (trimmed, control characters stripped, max 60 characters). |
| `--private` | Replace project names with stable `Project A`, `Project B`, `Project C`… aliases everywhere in the output. |
| `--out`, `-o <file>` | HTML output path. Default: `~/copilot-wrapped-<year>.html` (or `~/copilot-wrapped-all-time.html` with `--all`). |
| `--copilot-dir <path>` | GitHub Copilot CLI config dir; repeatable. When given, these directories are scanned **instead of** `COPILOT_HOME` / `~/.copilot`. |
| `--vscode-user-data <path>` | Extra VS Code User data dir; repeatable. Scanned **in addition to** the platform default roots. |
| `--source <all\|cli\|vscode>` | Which session source to include (default: `all`). |
| `--json` | Print the aggregate as JSON instead of writing HTML. |
| `--diagnose` | Print discovery, parse and schema diagnostics only. Cannot be combined with `--demo` or `--sync`. |
| `--sync` | Only sync local sessions into the aggregate ledger. Requires the ledger (conflicts with `--no-ledger`) and cannot be combined with `--diagnose`. |
| `--no-ledger` | Do not read or write the ledger. |
| `--no-open` | Do not open the HTML in a browser. |
| `--demo` | Use clearly marked synthetic demo data (covers 2026). |
| `--help`, `-h` | Show help. |
| `--version` | Print the version. |

Long options also accept the `--flag=value` form; `--` stops option parsing. Exit codes: `0` success, `1` no matching sessions or write failure, `2` usage error.

### Environment variables

| Variable | Purpose |
| --- | --- |
| `COPILOT_HOME` | GitHub Copilot CLI config dir (default: `~/.copilot`). |
| `COPILOT_WRAPPED_HOME` | Directory for this tool's own ledger (default: OS app-data dir, see [Data deletion](#data-deletion)). |
| `COPILOT_WRAPPED_PRICES` | Optional local price table JSON enabling the cost slide (see [Limitations](#limitations--known-caveats)). |

### Examples

```sh
# Current year from all local sessions, then open in your browser
copilot-wrapped

# Private, share-safe story for 2026
copilot-wrapped 2026 --private

# All-time story with a display name
copilot-wrapped --all --name "Sam"

# Synthetic demo data, no browser
copilot-wrapped --demo --no-open

# Inspect discovered roots, formats, schema fingerprints and metric coverage
copilot-wrapped --diagnose

# Machine-readable aggregate, VS Code sessions only
copilot-wrapped --source vscode --json

# Non-default Copilot CLI config dir and output path
copilot-wrapped --copilot-dir /mnt/data/copilot --out ./wrapped.html
```

## How it works

`copilot-wrapped` reads **local** GitHub Copilot CLI sessions (`~/.copilot/session-state/…/events.jsonl`) and **local** VS Code Copilot chat sessions (chat snapshots and mutation logs under your VS Code user-data directories), then writes one **self-contained, animated, Spotify-Wrapped-style HTML story**. It has zero runtime dependencies and makes zero network requests at runtime. It is an independent implementation and copies no assets, trademarks, or code from claudewrapped.

The story is a single HTML file you can open in any browser, keep, or share. It covers session volume, activity calendar, records, models, projects, tools, your peak moment, token usage (only when the data is trustworthy), your origin story (first recorded session), growth from your first month to your peak, your model journey, focus vs. context-switching, and a personality summary. The origin, growth, model journey and focus slides are omitted when the local data cannot support them. Navigate with the arrow keys; `P` pauses, `S` shares, and any slide exports as a 1080×1920 PNG.

## Data sources & discovery

Source files are opened read-only. Nothing is ever written inside Copilot or VS Code directories.

### GitHub Copilot CLI

Roots are resolved in this priority order:

1. Explicit `--copilot-dir` paths (repeatable; they replace the defaults below).
2. `COPILOT_HOME` environment variable.
3. `~/.copilot` on all platforms (macOS, Windows, Linux).

Within each root the scanner looks for `session-state/<session-id>/events.jsonl` (recursively under `session-state/`; the session ID is taken from the path). The optional `session-store.db` is detected and reported as metadata only — core parsing never depends on it and it is **not opened**. Defensive scan limits apply (symbolic links skipped, bounded depth and entry count, per-file size ceiling); oversized or unreadable files are reported as per-session failures, never fatal.

### VS Code Copilot Chat

On every run, the platform's plausible default user-data roots are scanned:

| Platform | Default roots scanned |
| --- | --- |
| macOS | `~/Library/Application Support/Code/User` (Stable) and `~/Library/Application Support/Code - Insiders/User` (Insiders) |
| Windows | `%APPDATA%\Code\User` and `%APPDATA%\Code - Insiders\User` (`%APPDATA%` defaults to `~/AppData/Roaming` when unset) |
| Linux | `${XDG_CONFIG_HOME:-~/.config}/Code/User` and `${XDG_CONFIG_HOME:-~/.config}/Code - Insiders/User` |

Repeatable `--vscode-user-data` paths are scanned **in addition** to these defaults. **Custom `--user-data-dir` locations, VS Code profiles that live outside a scanned user-data root, and Portable Mode installs are not auto-discovered — pass those directories explicitly via `--vscode-user-data`.** (Profile folders that exist *inside* a scanned root, `profiles/<name>/`, are picked up automatically.)

For each root, the scanner reads:

- `workspaceStorage/<hash>/chatSessions/*.json` and `*.jsonl` — per-workspace chat session snapshots and object-mutation logs.
- `globalStorage/emptyWindowChatSessions/*.json` and `*.jsonl` — folderless ("empty window") chat sessions.
- `workspaceStorage/<hash>/workspace.json` — used only to attribute a session to its project (workspace/folder URI).
- `state.vscdb` — detected and reported as optional title/index metadata only; it is **not opened**.
- `chatEditingSessions` folders are **ignored** (noted in diagnostics, never parsed).

## Privacy model

- **Read-only access.** Session files are only ever read; the tool never edits source data and never writes inside Copilot or VS Code directories.
- **Nothing leaves the machine.** There are zero network requests at runtime — no analytics, no telemetry, no font/CDN loading. The generated HTML is fully self-contained and works offline.
- **No conversation content in output.** Prompts, responses, tool arguments and results, reasoning/thinking text, and absolute file paths are never included in the generated story. The story is built from counts, names of models/tools/file extensions, timestamps, and project display names only.
- **`--private` for share-safe output.** Every project is deterministically mapped to `Project A`, `Project B`, … (assigned by sorted normalized project key, so the mapping is stable across the summary, records, JSON output and share card), and the flag is recorded in the output. The share card never contains project names in any mode.
- **Optional aggregate ledger.** Unless disabled, per-session *aggregate summaries* are synced to a local ledger. Each entry stores: source, a hashed entry ID (SHA-256 of source + session identifier — never the raw session ID), created/updated timestamps, turn counts (total/user/assistant), model names with counts, tool names with counts and success/failure counts, touched file extensions, usage counters (input/output/cache-read/cache-write/reasoning tokens and request count, only when available or partial), and a deterministic hash-based project alias. The ledger **never stores** prompts, responses, tool arguments or results, code, session titles, raw session IDs, or full filesystem paths — and never stores anything inside Copilot or VS Code directories. If the ledger directory would sit inside a scanned source root, syncing is skipped as a safety measure. A damaged ledger file is quarantined (backup kept) and replaced with a fresh aggregate ledger.
- **Disabling the ledger.** Run `--no-ledger` to neither read nor write it. `--sync` runs ledger syncing only, without generating a story.

## Limitations & known caveats

- **Cumulative usage counters are handled conservatively.** Copilot CLI `session.usage_checkpoint` events carry cumulative token counts. They are converted with validated monotonic deltas; a counter reset or an ambiguous baseline (e.g. a changed session start time) marks the metric `partial` rather than fabricating a delta. Per-call usage records are preferred when present; cumulative checkpoints are the fallback.
- **Missing metrics are never silently zero.** Every usage metric carries an availability of `available`, `partial`, or `unavailable`. `--diagnose` reports exactly which metrics were recorded, by how many sessions, and which are missing.
- **Corruption degrades per session, not per run.** An unsupported, malformed, or truncated session file is skipped or marked `partial`/`unsupported` with a warning; the rest of the run continues.
- **The cost slide appears only when it can be trusted.** It requires (1) a validated, versioned local price table — from `COPILOT_WRAPPED_PRICES` or `<ledger dir>/prices.json` — (2) a price entry for every model observed in the period, (3) all models sharing the same input/output rates (aggregated tokens are not split per model), and (4) input *and* output token metrics marked `available`. No prices are bundled or fetched; when any condition fails, no cost is shown (never an estimated zero).
- **Duplicate sessions are deduplicated.** The same session found in multiple roots (for example a JSON snapshot plus its JSONL mutation log) is deduplicated by strong identity (source + session ID), with a successfully replayed JSONL mutation log preferred over a legacy snapshot.
- **Demo data covers 2026.** `--demo` uses clearly marked synthetic sessions for that year; other years produce a note instead of fake data.

## Troubleshooting

- **"No local … sessions were found"** — the CLI lists every root it looked in. Use Copilot a little, pass `--copilot-dir` / `--vscode-user-data` for custom locations, or try `--demo` first. If sessions exist but none matched your selection, try `--all`, another `--year`, or `--source all`.
- **Permissions** — unreadable session files are reported as parse failures with an error code (e.g. `E_STAT`, `E_READ`, `E_FILE_TOO_LARGE`) rather than crashing. Make sure the Copilot CLI and VS Code user-data directories are readable by your account, then re-run.
- **Corrupt or partial sessions** — malformed lines, truncated final lines, oversized lines, and unknown event/mutation kinds produce per-session warnings (`partial` status) and are skipped defensively. `--diagnose` shows per-source statuses, notes, and failure lists.
- **Schema drift** — `--diagnose` prints a schema fingerprint per source plus the observed event types, mutation kinds, and response/tool part kinds, and metric coverage per field. If a new Copilot or VS Code format is suspected, file an issue including **only the schema fingerprint(s) and aggregate counts** from `--diagnose` — never attach raw session files, prompts, responses, paths, or secrets.
- **Start with `--diagnose`** for any unexpected result: it is a local-only, content-free report of discovery roots, file counts, formats, parse failures, duplicates, schema fingerprints, and metric availability. Add `--json` for a machine-readable version.

## Data deletion

Everything the tool ever writes lives in exactly two places:

1. **The generated story** — default `~/copilot-wrapped-<year>.html` (or `~/copilot-wrapped-all-time.html` with `--all`), overridable with `--out`. Delete the file to delete the story.
2. **The ledger directory** — an OS-appropriate application-data directory:
   - Windows: `%APPDATA%\copilot-wrapped`
   - macOS: `~/Library/Application Support/copilot-wrapped`
   - Linux: `${XDG_DATA_HOME:-~/.local/share}/copilot-wrapped`
   - Override with `COPILOT_WRAPPED_HOME`.

   It contains `ledger.json` (aggregate summaries only), possibly a quarantined `ledger.json.corrupt-*` backup, and `prices.json` only if you added one yourself.

Deleting these files/directories removes everything this tool ever wrote. The tool never modifies your Copilot CLI or VS Code data.

## Development

```sh
npm test          # run the test suite (node --test)
npm run demo      # generate the synthetic demo story without opening a browser
npm run docs      # build the static docs site
npm pack          # produce the publishable tarball
```

### Agent skill and bundle

This checkout ships the agent skill at [`.github/skills/copilot-wrapped/SKILL.md`](.github/skills/copilot-wrapped/SKILL.md), so a Copilot agent working in this repo can run the CLI for you. `npm run skill-bundle` regenerates `dist/skills/copilot-wrapped/` (`SKILL.md`, `bin/`, `src/`, `package.json`, `README.md`): a self-contained, zero-dependency skill folder, which is what the "Easiest: ask Copilot" install above copies. Re-run it after changing `src/` or the skill.

The package has zero runtime dependencies; the test suite uses only Node's built-in test runner. See [docs/research-notes.md](docs/research-notes.md) for the research grounding behind the parsers and discovery logic.

## Credits

This project is inspired by [claudewrapped](https://github.com/musfaa/claudewrapped) by [@musfaa](https://github.com/musfaa), which pioneered the "wrapped your year with an AI coding agent" story format. `copilot-wrapped` is an independent, clean-room implementation: it reproduces the same kind of animated, self-contained HTML story for local GitHub Copilot CLI and VS Code Copilot sessions, but shares no code, assets, or trademarks with the original. Credit for the concept goes entirely to the claudewrapped authors.

## License

[MIT](LICENSE)
