# Research notes

Grounding for `copilot-wrapped`'s discovery, parsing, and privacy behavior. Three kinds of input are recorded here, kept strictly separate: **(A)** officially documented facts, **(B)** implementation details verified directly in source, and **(C)** observed behavior and assumptions that are *not* contractual. Nothing in section C should be treated as a stable API.

## A. Official documented facts

From GitHub Copilot CLI configuration/session documentation (retrieved 2026-12-16):

- The CLI's configuration directory is `~/.copilot`.
- The `COPILOT_HOME` environment variable overrides that directory.
- CLI settings live in `settings.json` inside the configuration directory.
- Sessions are stored per session under `session-state/<session-id>/` folders, each containing an `events.jsonl` event log.
- An optional `session-store.db` may exist alongside session data.
- **There is no officially documented stable event schema for `events.jsonl`.** Event type names, field names, and payload shapes are not a published contract. This is why the parsers use feature detection and record schema fingerprints instead of validating against a fixed schema.

From VS Code documentation and source observation:

- VS Code chat persistence (chat session snapshots and mutation logs under user-data directories) is **not a stable public contract**. It is an implementation detail of VS Code's chat feature that can change between releases without notice. All handling of it is therefore defensive and version-tolerant.

## B. Implementation details verified in source

### Reference project

The story concept, slide sequence, animation rhythm, playback controls, 9:16 export behavior, and privacy posture were studied from the reference project **claudewrapped v1.3.2** at commit `8ee510ff89eb682200cb26503976e783f8f69e30` (Node >= 18, zero runtime dependencies, MIT). Its `hooks/` and `commands/` integrations were intentionally **not** ported — `copilot-wrapped` is a standalone CLI that only reads local session data.

### VS Code chat persistence

Studied at VS Code `main` commit `cd1a2b75268aaa853316a7f268362e769d52fe46` and the initial operation-log commit `5438d07dd307c360160fdf8761fc0119380e493a`:

- `workspaceStorage/<hash>/chatSessions/` holds per-workspace chat sessions as `.json` snapshots (the `version: 3` chat state schema: a `sessionId`, a `requests` array, and per-request `response` part arrays) and as `.jsonl` **object mutation logs**.
- `globalStorage/emptyWindowChatSessions/` holds the same two formats for folderless ("empty window") chat sessions.
- A `.json` file is a complete state snapshot; a `.jsonl` file is an append-only log of mutations that must be replayed to reconstruct the final state.

### Mutation-log semantics (as implemented in `src/parsers/vscode-jsonl.js`, verified by `tests/vscode-jsonl.test.js`)

Each line of a `.jsonl` mutation log is one `ObjectMutationLog` entry with a numeric `kind`:

- **Kind 0 — Initial `{ v }`**: a complete state snapshot; `v` replaces the entire state. It must be the log's base: operations arriving before any kind-0 entry cannot be replayed and fail with `E_MISSING_BASE` ("operations before its initial snapshot entry"), and a log with no kind-0 entry at all also fails with `E_MISSING_BASE`. A kind-0 entry whose `v` is not an object fails with `E_INVALID_BASE`. A **later** kind-0 entry is treated as a fresh complete state (reset) — the replay succeeds but is marked `partial` (`initial_entry_reset` warning, source confidence downgraded to `medium`), because it usually indicates the log covers more than one session state.
- **Kind 1 — Set `{ k, v }`**: assigns property `v` at the object path `k`. Paths are arrays of string keys and/or non-negative integer indices. An empty path is a no-op (matching the source implementation). A missing intermediate path yields a `structural_operation_error` warning. Path segments `__proto__`, `prototype`, and `constructor` are rejected with `unsafe_or_invalid_operation_path` (prototype-pollution guard; verified by tests that assert no such property is ever created).
- **Kind 2 — Push `{ k, i?, v? }`**: optionally truncates the target array to length `i` first (splice semantics — `i` must be an integer in `[0, 1_000_000]`; anything else is rejected with `invalid_push_splice_index`), then appends every element of `v`. `v` must be an array (non-array → `invalid_push_values`; batches larger than 1,000,000 → `oversized_push_batch`). A missing or null target is created as an array; a non-array target yields `push_target_not_array`. `i: 0` with no values truncates the array to empty; `v: null` is a no-op.
- **Kind 3 — Delete `{ k }`**: deletes the property at the object path.

**Base-snapshot requirements and defensive replay.** A kind-0 base is mandatory; without it nothing is replayed (`E_MISSING_BASE`). A log with no meaningful lines fails with `E_EMPTY_LOG`. Replay is otherwise deliberately forgiving, and every deviation is recorded as a warning that marks the replay `partial` (and the session's source confidence `medium`) instead of failing the file:

- Malformed JSON lines are skipped (`malformed_line`); a broken final line without a trailing newline is reported as `truncated_final_line`; replay continues after both (verified: a mid-file garbage line does not prevent later operations from applying).
- Unknown future mutation kinds are recorded as `unknown_operation_<n>` and skipped, never thrown (verified: replay stays usable and later operations still apply).
- Oversized lines are discarded as raw bytes before decoding (`oversized_lines_skipped`) so a single huge line cannot exhaust memory.
- Duplicate operations are idempotent (verified: applying the same Set twice leaves `status: ok`).
- Unknown future fields inside snapshots never crash parsing (verified with nested unknown fields on the state and on a request).
- BOM, CRLF line endings, and trailing newlines are handled (verified).
- Normalized sessions are verified to contain no raw prompt/response content, and `thinking` response parts are never inspected or emitted.
- The streaming file parser (`parseVscodeJsonlFile`) produces identical results to in-memory text parsing (verified), and an unreadable file fails with `E_READ`.

Legacy `.json` snapshots are parsed with the same normalizer: a missing `requests` array is a hard per-file failure, while a `version` other than 3 (or missing) only adds a `schema_version_<n>` drift warning and parsing continues. When both formats exist for one session, deduplication (`src/dedupe.js`, applied in both discovery modules) prefers the successfully replayed JSONL over the JSON snapshot.

## C. Observed / undocumented assumptions

These are behaviors the implementation relies on that are **observations, not contracts**:

- **CLI event type names are observed, not contractual.** The parsers recognize the event types observed in real `events.jsonl` logs — `session.start`, `session.resume`, `session.model_change`, `user.message`, `assistant.turn_start`, `assistant.message`, `assistant.turn_end`, `tool.execution_start`, `tool.execution_complete`, `session.usage_record`, `model.model_call_success`, `session.usage_checkpoint`, `session.shutdown` — but treat every unrecognized type as ignorable (recorded in the schema fingerprint, otherwise skipped). Renames or additions upstream must not break parsing.
- **Cumulative usage checkpoints are handled with validated monotonic deltas.** `session.usage_checkpoint` entries carry cumulative token counters (`tokenDetails.{input,output,cache_read,cache_write,reasoning}.tokenCount`). The tracker accepts a value only as a non-negative delta over the last seen value; a value that decreases marks a counter reset (`checkpoint_counter_reset_<field>` → `partial`), and a changed session-start baseline marks the counters ambiguous (`checkpoint_baseline_changed` → `partial`). No delta is ever manufactured. Per-call usage is preferred in the order `session.usage_record` → `model.model_call_success` → cumulative checkpoints, and the source actually used is recorded as a warning.
- **Subagent events are skipped to avoid double-counting.** Events carrying an `agentId` are counted and skipped (`subagentEventsSkipped`), and parent-side `subagent.*`-prefixed events (which duplicate child work) contribute only schema information, never turns or usage.
- **Real-machine validation numbers** (from running the discovery/parsing pipeline against a real machine's session corpus): **1870 files scanned, 1145 sessions, 724 duplicates removed, 0 parse failures, 221 `.json` + 924 `.jsonl` files**.

## Parser compatibility notes

- **Feature detection, not schema validation.** Parsers branch on observed structure — presence of a `requests` array, the `kind` of each response part, the numeric `kind` of each mutation entry, the presence of known event types — instead of rejecting anything unknown. Unknown event types, unknown mutation kinds, and unknown response/tool part kinds are tolerated: the former are skipped, the latter two are recorded and skipped. A `version: 3` VS Code snapshot with a different `version` value still parses, with a drift warning.
- **Monotonic schema fingerprint.** Every parsed session contributes to a schema collector that accumulates the sorted sets of: observed event type names, observed field names (top level plus shallow nesting — sensitive payload keys such as `content`, `arguments`, `result`, `prompt`, `path`, `uri`, etc. are never recursed into, only their presence at the parent level is fingerprinted), observed mutation kinds, and observed response/tool part kinds. `mergeSchemaFeatures` unions these across sessions and hashes the stable, key-sorted serialization to a `sha256:` fingerprint. Because features only accumulate and are sorted before hashing, the fingerprint is deterministic and order-independent; a change between runs indicates schema drift. Per-source and per-session fingerprints are both reported.
- **Per-session degradation.** Parse outcomes are per session: `ok`, `partial`, or `unsupported`, plus per-session warnings (duplicate event IDs, counter resets, missing shutdown, missing workspace context, etc.) and source confidence (`high`/`medium`/`low`). One corrupt, oversized, or unreadable file is recorded as a failure and skipped; it never aborts the run, and the aggregate simply reports lower coverage.
- **New fields never crash parsing.** Unknown JSON fields at any level are ignored by the normalizers (and, where shallow, recorded by the schema collector under strict depth/size/count limits). The mutation-log replay rejects only structurally unsafe operations (prototype-pollution keys, invalid paths, invalid splice indices, non-array push values) and degrades everything else to warnings.
- **`--diagnose` instead of raw data.** Diagnostics print discovery roots, file/session counts, formats, statuses, failures, notes, optional-metadata status, schema fingerprints with feature counts, and metric coverage — never conversation content, titles, or session IDs. When drift or partial sessions are detected, the report's recommendation is to file an issue with the schema fingerprint(s) and aggregate counts only, explicitly instructing users to never attach raw session files, prompts, responses, paths, or secrets.
