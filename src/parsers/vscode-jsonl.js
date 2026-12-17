import { forEachLine, MAX_JSON_SNAPSHOT_BYTES, stripBom } from '../io.js';
import { createSchemaCollector } from '../schema.js';
import { normalizeVscodeState } from './vscode-json.js';

const MAX_PUSH_SPLICE_INDEX = 1_000_000;
const MAX_PUSH_BATCH = 1_000_000;
const UNSAFE_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isSafePath(pathValue) {
  return Array.isArray(pathValue) && pathValue.length > 0 && pathValue.every((seg) =>
    (typeof seg === 'string' && !UNSAFE_KEYS.has(seg)) || (typeof seg === 'number' && Number.isInteger(seg) && seg >= 0));
}

function parentFor(root, pathValue) {
  let current = root;
  for (let i = 0; i < pathValue.length - 1; i += 1) {
    const key = pathValue[i];
    if (current === null || typeof current !== 'object') {
      throw new Error('missing intermediate path');
    }
    current = current[key];
  }
  if (current === null || typeof current !== 'object') {
    throw new Error('missing parent object');
  }
  return { parent: current, key: pathValue[pathValue.length - 1] };
}

/**
 * Apply one already-parsed ObjectMutationLog entry following the semantics of
 * VS Code's objectMutationLog.ts:
 *   0 Initial {v}        complete state snapshot (also resets state if repeated)
 *   1 Set     {k,v}      assign property at object path
 *   2 Push    {k,i?,v?}  optionally truncate array to i, then append v[]
 *   3 Delete  {k}        delete property at object path
 * Returns warnings for defensive deviations instead of throwing.
 */
export function applyMutationEntry(stateRef, entry) {
  const warnings = [];
  if (!isPlainObject(entry)) return { state: stateRef.state, warnings: ['invalid_entry'] };
  const { kind } = entry;
  if (kind === 0) {
    if (!isPlainObject(entry.v)) {
      return { state: stateRef.state, warnings: ['invalid_initial_entry'] };
    }
    return { state: entry.v, warnings };
  }
  if (!isPlainObject(stateRef.state)) {
    return { state: stateRef.state, warnings: ['missing_initial_entry'] };
  }
  const state = stateRef.state;
  const { k } = entry;
  if (!Array.isArray(k)) return { state, warnings: ['invalid_operation_path'] };
  if (k.length === 0) return { state, warnings }; // Set/Delete with empty path is a no-op in the source.
  if (!isSafePath(k)) return { state, warnings: ['unsafe_or_invalid_operation_path'] };

  try {
    if (kind === 1) {
      const { parent, key } = parentFor(state, k);
      parent[key] = entry.v;
      return { state, warnings };
    }
    if (kind === 2) {
      const { parent, key } = parentFor(state, k);
      let arr = parent[key];
      if (arr === undefined || arr === null) arr = [];
      if (!Array.isArray(arr)) return { state, warnings: ['push_target_not_array'] };
      if (entry.i !== undefined) {
        if (typeof entry.i !== 'number' || !Number.isInteger(entry.i) || entry.i < 0 || entry.i > MAX_PUSH_SPLICE_INDEX) {
          return { state, warnings: ['invalid_push_splice_index'] };
        }
        arr.length = entry.i;
      }
      if (entry.v !== undefined && entry.v !== null) {
        if (!Array.isArray(entry.v)) return { state, warnings: ['invalid_push_values'] };
        if (entry.v.length > MAX_PUSH_BATCH) return { state, warnings: ['oversized_push_batch'] };
        for (const item of entry.v) arr.push(item);
      }
      parent[key] = arr;
      return { state, warnings };
    }
    if (kind === 3) {
      const { parent, key } = parentFor(state, k);
      delete parent[key];
      return { state, warnings };
    }
    return { state, warnings: [`unknown_operation_${String(kind).slice(0, 32)}`] };
  } catch (error) {
    return { state, warnings: ['structural_operation_error'] };
  }
}

function createReplayEngine() {
  return {
    state: null,
    hasBase: false,
    sawInitialInvalid: false,
    opsBeforeBase: false,
    meaningfulLines: 0,
    warnings: [],
    status: 'ok',
    parseFailures: [],
    unknownOperation: false,
    mutationKinds: [],
  };
}

function pushWarning(engine, warning) {
  if (!engine.warnings.includes(warning)) engine.warnings.push(warning);
  if (warning.startsWith('unknown_operation') || warning.startsWith('structural_') || warning.startsWith('invalid_') ||
      warning.startsWith('push_') || warning.startsWith('unsafe_') || warning === 'missing_initial_entry' ||
      warning === 'initial_entry_reset' || warning === 'truncated_final_line' || warning === 'malformed_line' ||
      warning === 'oversized_lines_skipped' || warning === 'missing_required_entries' ||
      warning === 'missing_base_snapshot') {
    engine.status = 'partial';
  }
}

function processLine(engine, rawLine, lineNo, collector) {
  if (rawLine.trim() === '') return;
  engine.meaningfulLines += 1;
  let entry;
  try {
    entry = JSON.parse(rawLine);
  } catch {
    engine.parseFailures.push(lineNo);
    return;
  }
  if (!isPlainObject(entry)) {
    pushWarning(engine, 'invalid_entry');
    return;
  }
  collector.addFields(entry, 0);
  collector.addMutationKind(entry.kind);
  engine.mutationKinds.push(entry.kind);
  if (entry.kind === 0 && !isPlainObject(entry.v)) {
    engine.sawInitialInvalid = true;
    pushWarning(engine, 'invalid_initial_entry');
    return;
  }
  if (!engine.hasBase) {
    if (entry.kind !== 0) {
      // Operations before a base snapshot cannot be replayed safely.
      engine.opsBeforeBase = true;
      pushWarning(engine, 'missing_base_snapshot');
      return;
    }
    engine.state = entry.v;
    engine.hasBase = true;
    return;
  }
  if (entry.kind === 0) {
    // The source treats a later Initial entry as a fresh complete state.
    pushWarning(engine, 'initial_entry_reset');
    engine.state = entry.v;
    return;
  }
  const result = applyMutationEntry(engine, entry);
  engine.state = result.state;
  for (const warning of result.warnings) pushWarning(engine, warning);
}

function finishReplay(engine, parseFailures, lineCount, oversizedLines, ctx, endedWithNewline = true) {
  if (oversizedLines > 0) pushWarning(engine, 'oversized_lines_skipped');
  for (const lineNo of parseFailures) {
    if (lineNo === lineCount && !endedWithNewline) pushWarning(engine, 'truncated_final_line');
    else pushWarning(engine, 'malformed_line');
  }
  if (engine.meaningfulLines === 0) {
    return { ok: false, error: { code: 'E_EMPTY_LOG', message: 'Mutation log has no entries' } };
  }
  if (!engine.hasBase || engine.opsBeforeBase) {
    if (engine.sawInitialInvalid && !engine.hasBase) {
      return { ok: false, error: { code: 'E_INVALID_BASE', message: 'Initial entry is not an object snapshot' } };
    }
    return {
      ok: false,
      error: {
        code: 'E_MISSING_BASE',
        message: engine.opsBeforeBase
          ? 'Mutation log contains operations before its initial snapshot entry'
          : 'Mutation log is missing an initial snapshot entry',
      },
    };
  }
  const collector = ctx.collector || createSchemaCollector();
  for (const kind of engine.mutationKinds) collector.addMutationKind(kind);
  const normalized = normalizeVscodeState(engine.state, { ...ctx, collector, format: 'object-mutation-log' }, {
    warnings: engine.warnings,
    status: engine.status,
    sourceConfidence: engine.status === 'ok' ? 'high' : 'medium',
  });
  if (!normalized.ok) {
    return { ok: false, error: { ...normalized.error, warnings: engine.warnings } };
  }
  const session = normalized.session;
  session.privateData.mutationKinds = [...new Set(engine.mutationKinds)];
  session.privateData.replayFormat = 'object-mutation-log';
  return { ok: true, session, replay: { warnings: engine.warnings, status: engine.status, mutationKinds: [...new Set(engine.mutationKinds)] } };
}

/**
 * Parse a JSONL mutation log held in memory (used by tests and small callers).
 */
export function parseVscodeJsonlText(text, ctx = {}) {
  const engine = createReplayEngine();
  const collector = ctx.collector || createSchemaCollector();
  const raw = stripBom(String(text ?? ''));
  const endedWithNewline = /\r?\n$/.test(raw);
  const lines = raw.split(/\r?\n/);
  // A trailing newline produces a final empty element; it is not a physical line.
  if (lines.length && lines[lines.length - 1] === '' && endedWithNewline) lines.pop();
  const parseFailures = [];
  for (let i = 0; i < lines.length; i += 1) {
    const before = engine.parseFailures.length;
    processLine(engine, lines[i], i + 1, collector);
    if (engine.parseFailures.length > before) parseFailures.push(engine.parseFailures[engine.parseFailures.length - 1]);
  }
  return finishReplay(engine, parseFailures, lines.length, 0, { ...ctx, collector }, endedWithNewline);
}

/**
 * Stream a VS Code .jsonl object mutation log and replay its final state.
 * Oversized lines are discarded as bytes before decoding.
 */
export async function parseVscodeJsonlFile(filePath, ctx = {}, options = {}) {
  const engine = createReplayEngine();
  const collector = ctx.collector || createSchemaCollector();
  const parseFailures = [];
  let result;
  try {
    result = await forEachLine(filePath, {
      // VS Code's initial snapshot entry is a complete chat state and may carry
      // large inline payloads, so it shares the JSON-snapshot ceiling. Base64
      // and binary values inside parsed records are skipped, never decoded.
      maxLineBytes: options.maxLineBytes ?? MAX_JSON_SNAPSHOT_BYTES,
      onLine: (line, lineNo) => {
        const before = engine.parseFailures.length;
        processLine(engine, line, lineNo, collector);
        if (engine.parseFailures.length > before) parseFailures.push(engine.parseFailures[engine.parseFailures.length - 1]);
      },
    });
  } catch (error) {
    return { ok: false, error: { code: 'E_READ', message: error.message } };
  }
  return finishReplay(engine, parseFailures, result.lineCount, result.oversizedLines, { ...ctx, collector }, result.endedWithNewline);
}
