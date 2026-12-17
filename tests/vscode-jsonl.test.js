import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  applyMutationEntry,
  parseVscodeJsonlText,
  parseVscodeJsonlFile,
} from '../src/parsers/vscode-jsonl.js';
import {
  initialEntry,
  setOp,
  pushOp,
  deleteOp,
  jsonlText,
  vscodeState,
  vscodeRequest,
  vscodeResponsePart,
  mkTmp,
  rmTmp,
  writeFixture,
} from './fixtures/builders.js';

// ---------------------------------------------------------------------------
// applyMutationEntry unit tests
// ---------------------------------------------------------------------------

test('applyMutationEntry: kind 0 replaces the state snapshot', () => {
  const ref = { state: { version: 3, sessionId: 'old' } };
  const next = { version: 3, sessionId: 'new' };
  const out = applyMutationEntry(ref, { kind: 0, v: next });
  assert.deepEqual(out.state, next);
  assert.deepEqual(out.warnings, []);
});

test('applyMutationEntry: kind 0 with non-object v warns invalid_initial_entry', () => {
  const ref = { state: { version: 3 } };
  const out = applyMutationEntry(ref, { kind: 0, v: 'not-an-object' });
  assert.deepEqual(out.warnings, ['invalid_initial_entry']);
  assert.deepEqual(out.state, { version: 3 });
});

test('applyMutationEntry: non-object entry warns invalid_entry', () => {
  const ref = { state: { version: 3 } };
  for (const entry of [null, 'set', 42, [1, 2]]) {
    const out = applyMutationEntry(ref, entry);
    assert.deepEqual(out.warnings, ['invalid_entry'], `entry=${JSON.stringify(entry)}`);
  }
});

test('applyMutationEntry: operations without a base state warn missing_initial_entry', () => {
  const ref = { state: null };
  const out = applyMutationEntry(ref, setOp(['customTitle'], 'x'));
  assert.deepEqual(out.warnings, ['missing_initial_entry']);
  assert.equal(out.state, null);
});

test('applyMutationEntry: kind 1 sets top-level and nested properties', () => {
  const ref = { state: { version: 3, requests: [] } };
  const a = applyMutationEntry(ref, setOp(['customTitle'], 'Hello'));
  assert.equal(a.state.customTitle, 'Hello');
  assert.deepEqual(a.warnings, []);
  // Nested paths resolve against existing intermediates only.
  applyMutationEntry(ref, setOp(['meta'], {}));
  const b = applyMutationEntry(ref, setOp(['meta', 'theme'], 'dark'));
  assert.equal(b.state.meta.theme, 'dark');
  assert.deepEqual(b.warnings, []);
});

test('applyMutationEntry: kind 1 with missing intermediate path warns structural_operation_error', () => {
  const ref = { state: { version: 3 } };
  const out = applyMutationEntry(ref, setOp(['missing', 'deep'], 'v'));
  assert.deepEqual(out.warnings, ['structural_operation_error']);
});

test('applyMutationEntry: invalid paths are rejected defensively', () => {
  const ref = { state: { version: 3 } };
  const notArray = applyMutationEntry(ref, { kind: 1, k: 'customTitle', v: 'x' });
  assert.deepEqual(notArray.warnings, ['invalid_operation_path']);
  const empty = applyMutationEntry(ref, { kind: 1, k: [], v: 'x' });
  assert.deepEqual(empty.warnings, []); // empty path is a no-op in the source
  for (const key of ['__proto__', 'prototype', 'constructor']) {
    const unsafe = applyMutationEntry(ref, { kind: 1, k: [key], v: 'x' });
    assert.deepEqual(unsafe.warnings, ['unsafe_or_invalid_operation_path'], `key=${key}`);
    assert.equal(Object.prototype.hasOwnProperty.call(ref.state, key), false);
  }
  const nonInteger = applyMutationEntry(ref, { kind: 2, k: ['requests', 1.5], v: [] });
  assert.deepEqual(nonInteger.warnings, ['unsafe_or_invalid_operation_path']);
});

test('applyMutationEntry: kind 2 pushes onto missing target by creating an array', () => {
  const ref = { state: { version: 3 } };
  const out = applyMutationEntry(ref, pushOp(['requests'], [{ requestId: 'r1' }]));
  assert.deepEqual(out.state.requests, [{ requestId: 'r1' }]);
  assert.deepEqual(out.warnings, []);
});

test('applyMutationEntry: kind 2 onto non-array target warns push_target_not_array', () => {
  const ref = { state: { version: 3, requests: 'oops' } };
  const out = applyMutationEntry(ref, pushOp(['requests'], [1]));
  assert.deepEqual(out.warnings, ['push_target_not_array']);
  assert.equal(ref.state.requests, 'oops');
});

test('applyMutationEntry: kind 2 validates the splice index strictly', () => {
  const ref = { state: { version: 3, items: ['a', 'b', 'c'] } };
  for (const bad of [-1, 1.5, '1', NaN, 1_000_001]) {
    const out = applyMutationEntry(ref, pushOp(['items'], ['z'], bad));
    assert.deepEqual(out.warnings, ['invalid_push_splice_index'], `i=${String(bad)}`);
    assert.deepEqual(ref.state.items, ['a', 'b', 'c']);
  }
});

test('applyMutationEntry: kind 2 truncates to i before appending (splice semantics)', () => {
  const ref = { state: { version: 3, items: ['a', 'b', 'c'] } };
  const out = applyMutationEntry(ref, pushOp(['items'], ['z'], 1));
  assert.deepEqual(out.state.items, ['a', 'z']);
  const zero = applyMutationEntry(ref, pushOp(['items'], undefined, 0));
  assert.deepEqual(zero.state.items, []);
});

test('applyMutationEntry: kind 2 rejects non-array and oversized push values', () => {
  const ref = { state: { version: 3, items: [] } };
  const notArray = applyMutationEntry(ref, pushOp(['items'], 'not-an-array'));
  assert.deepEqual(notArray.warnings, ['invalid_push_values']);
  const oversized = applyMutationEntry(ref, pushOp(['items'], new Array(1_000_001).fill(0)));
  assert.deepEqual(oversized.warnings, ['oversized_push_batch']);
  const nullValues = applyMutationEntry(ref, pushOp(['items'], null));
  assert.deepEqual(nullValues.warnings, []);
});

test('applyMutationEntry: kind 3 deletes the property at the path', () => {
  const ref = { state: { version: 3, customTitle: 'x', keep: 1 } };
  const out = applyMutationEntry(ref, deleteOp(['customTitle']));
  assert.equal('customTitle' in out.state, false);
  assert.equal(out.state.keep, 1);
  assert.deepEqual(out.warnings, []);
});

test('applyMutationEntry: unknown kinds are recorded, not thrown', () => {
  const ref = { state: { version: 3 } };
  const out = applyMutationEntry(ref, { kind: 9, k: ['x'] });
  assert.deepEqual(out.warnings, ['unknown_operation_9']);
});

// ---------------------------------------------------------------------------
// parseVscodeJsonlText replay tests
// ---------------------------------------------------------------------------

function baseState(overrides = {}) {
  return vscodeState({
    sessionId: 'vs-sess-jsonl-001',
    extra: { customTitle: 'Original title' },
    requests: [
      vscodeRequest({
        requestId: 'req-1',
        modelId: 'gpt-4.1',
        timestamp: Date.parse('2026-03-05T14:20:00.000Z'),
        response: [vscodeResponsePart({ kind: 'markdown' })],
      }),
    ],
    ...overrides,
  });
}

test('parseVscodeJsonlText: replays base + set + push + delete into a normalized session', () => {
  const text = jsonlText([
    initialEntry(baseState()),
    setOp(['customTitle'], 'Updated via mutation'),
    pushOp(['requests'], [
      vscodeRequest({
        requestId: 'req-2',
        modelId: 'claude-sonnet-4.5',
        timestamp: Date.parse('2026-03-05T14:25:00.000Z'),
        response: [vscodeResponsePart({ kind: 'markdown' })],
      }),
    ]),
    deleteOp(['isImported']),
  ]);
  const result = parseVscodeJsonlText(text);
  assert.equal(result.ok, true, JSON.stringify(result.error));
  const session = result.session;
  assert.equal(session.source, 'vscode');
  assert.equal(session.sessionId, 'vs-sess-jsonl-001');
  assert.equal(session.title, 'Updated via mutation');
  assert.equal(session.turns.length, 4); // two requests, each user + assistant
  assert.equal(session.models.length, 2);
  assert.equal(result.replay.status, 'ok');
  assert.deepEqual(result.replay.mutationKinds, [0, 1, 2, 3]);
  assert.equal(session.privateData.replayFormat, 'object-mutation-log');
  assert.deepEqual([...session.privateData.mutationKinds].sort(), [0, 1, 2, 3]);
  assert.equal(session.sourceConfidence, 'high');
});

test('parseVscodeJsonlText: thinking parts never reach the normalized session', () => {
  const thinking = 'FIXTURE-SECRET-THINKING-5x1y must never appear';
  const state = baseState();
  state.requests[0].response = [
    vscodeResponsePart({ kind: 'thinking', text: thinking }),
    vscodeResponsePart({ kind: 'markdown' }),
  ];
  const result = parseVscodeJsonlText(jsonlText([initialEntry(state)]));
  assert.equal(result.ok, true);
  assert.equal(JSON.stringify(result.session).includes(thinking), false);
});

test('parseVscodeJsonlText: missing base snapshot fails with E_MISSING_BASE', () => {
  const result = parseVscodeJsonlText(jsonlText([setOp(['customTitle'], 'x')]));
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'E_MISSING_BASE');
});

test('parseVscodeJsonlText: operations before the base snapshot fail with E_MISSING_BASE', () => {
  const result = parseVscodeJsonlText(jsonlText([
    setOp(['customTitle'], 'orphan'),
    initialEntry(baseState()),
  ]));
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'E_MISSING_BASE');
  assert.match(result.error.message, /operations before/i);
});

test('parseVscodeJsonlText: invalid initial entry fails with E_INVALID_BASE', () => {
  const result = parseVscodeJsonlText('{"kind":0,"v":"not-an-object"}\n');
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'E_INVALID_BASE');
});

test('parseVscodeJsonlText: a second base entry resets state and marks replay partial', () => {
  const first = baseState({ sessionId: 'first-sess' });
  const second = baseState({ sessionId: 'second-sess' });
  second.requests = [];
  const result = parseVscodeJsonlText(jsonlText([initialEntry(first), initialEntry(second)]));
  assert.equal(result.ok, true);
  assert.equal(result.session.sessionId, 'second-sess');
  assert.ok(result.replay.warnings.includes('initial_entry_reset'));
  assert.equal(result.replay.status, 'partial');
  assert.equal(result.session.sourceConfidence, 'medium');
});

test('parseVscodeJsonlText: BOM, CRLF and trailing newline are handled', () => {
  const text = '\uFEFF' + jsonlText([initialEntry(baseState())]).replace(/\n/g, '\r\n');
  const result = parseVscodeJsonlText(text);
  assert.equal(result.ok, true);
  assert.equal(result.session.sessionId, 'vs-sess-jsonl-001');
});

test('parseVscodeJsonlText: truncated final line warns truncated_final_line and keeps replay', () => {
  const text = jsonlText([initialEntry(baseState()), setOp(['customTitle'], 'T')])
    + '{"kind":1,"k":["customTitle"],'; // no trailing newline
  const result = parseVscodeJsonlText(text);
  assert.equal(result.ok, true);
  assert.ok(result.replay.warnings.includes('truncated_final_line'));
  assert.equal(result.replay.status, 'partial');
  assert.equal(result.session.title, 'T');
});

test('parseVscodeJsonlText: malformed line mid-file warns malformed_line and replay continues', () => {
  const text = jsonlText([initialEntry(baseState())]) + '{oops not json}\n'
    + jsonlText([setOp(['customTitle'], 'Recovered')]);
  const result = parseVscodeJsonlText(text);
  assert.equal(result.ok, true);
  assert.ok(result.replay.warnings.includes('malformed_line'));
  assert.equal(result.replay.status, 'partial');
  assert.equal(result.session.title, 'Recovered');
});

test('parseVscodeJsonlText: empty or blank-only logs fail with E_EMPTY_LOG', () => {
  for (const text of ['', '\n', '\n\n   \n']) {
    const result = parseVscodeJsonlText(text);
    assert.equal(result.ok, false, `text=${JSON.stringify(text)}`);
    assert.equal(result.error.code, 'E_EMPTY_LOG');
  }
});

test('parseVscodeJsonlText: unknown operation kinds degrade to partial, not failure', () => {
  const result = parseVscodeJsonlText(jsonlText([
    initialEntry(baseState()),
    { kind: 9, k: ['customTitle'] },
    setOp(['customTitle'], 'After unknown op'),
  ]));
  assert.equal(result.ok, true);
  assert.ok(result.replay.warnings.some((w) => w.startsWith('unknown_operation_9')));
  assert.equal(result.replay.status, 'partial');
  assert.equal(result.session.title, 'After unknown op');
});

test('parseVscodeJsonlText: duplicate operations are idempotent', () => {
  const op = setOp(['customTitle'], 'Same');
  const result = parseVscodeJsonlText(jsonlText([initialEntry(baseState()), op, op]));
  assert.equal(result.ok, true);
  assert.equal(result.replay.status, 'ok');
  assert.equal(result.session.title, 'Same');
});

test('parseVscodeJsonlText: unknown future fields in the snapshot do not crash parsing', () => {
  const state = baseState();
  state.futureUnknownField = { nested: [1, 2, 3], deep: { a: true } };
  state.requests[0].futureRequestField = 'whatever';
  const result = parseVscodeJsonlText(jsonlText([initialEntry(state)]));
  assert.equal(result.ok, true);
  assert.equal(result.replay.status, 'ok');
});

test('parseVscodeJsonlText: normalized session carries no raw prompt/response content', () => {
  const result = parseVscodeJsonlText(jsonlText([initialEntry(baseState())]));
  assert.equal(result.ok, true);
  const serialized = JSON.stringify(result.session);
  assert.equal(serialized.includes('FIXTURE-SECRET-RESPONSE'), false);
  assert.equal(serialized.includes('FIXTURE-SECRET-PROMPT'), false);
});

// ---------------------------------------------------------------------------
// parseVscodeJsonlFile streaming tests
// ---------------------------------------------------------------------------

test('parseVscodeJsonlFile: streams a written mutation log identically to text parsing', async () => {
  const tmp = mkTmp('cw-jsonl-file-');
  try {
    const text = jsonlText([
      initialEntry(baseState()),
      setOp(['customTitle'], 'Streamed title'),
      deleteOp(['isImported']),
    ]);
    const file = writeFixture(tmp, 'chatSessions/vs-sess-jsonl-001.jsonl', text);
    const result = await parseVscodeJsonlFile(file);
    assert.equal(result.ok, true, JSON.stringify(result.error));
    assert.equal(result.session.title, 'Streamed title');
    assert.equal(result.session.sessionId, 'vs-sess-jsonl-001');
    assert.equal(result.replay.status, 'ok');
  } finally {
    rmTmp(tmp);
  }
});

test('parseVscodeJsonlFile: oversized lines are skipped as bytes and reported', async () => {
  const tmp = mkTmp('cw-jsonl-oversize-');
  try {
    // Minimal base so only the huge line exceeds the 200-byte ceiling.
    const base = JSON.stringify({
      kind: 0,
      v: { version: 3, sessionId: 'vs-sess-oversize', requests: [] },
    });
    const huge = JSON.stringify(setOp(['customTitle'], 'A'.repeat(400)));
    const tail = JSON.stringify(setOp(['customTitle'], 'Tail applied'));
    const file = writeFixture(tmp, 'log.jsonl', `${base}\n${huge}\n${tail}\n`);
    const result = await parseVscodeJsonlFile(file, {}, { maxLineBytes: 200 });
    assert.equal(result.ok, true, JSON.stringify(result.error));
    assert.ok(result.replay.warnings.includes('oversized_lines_skipped'));
    assert.equal(result.replay.status, 'partial');
    assert.equal(result.session.title, 'Tail applied'); // huge set skipped, tail applied
  } finally {
    rmTmp(tmp);
  }
});

test('parseVscodeJsonlFile: unreadable file fails with E_READ', async () => {
  const tmp = mkTmp('cw-jsonl-read-');
  try {
    const result = await parseVscodeJsonlFile(path.join(tmp, 'does-not-exist.jsonl'));
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'E_READ');
  } finally {
    rmTmp(tmp);
  }
});