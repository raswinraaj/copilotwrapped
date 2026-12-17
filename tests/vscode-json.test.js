// Unit tests for the legacy VS Code chat-session JSON snapshot parser.
import test from 'node:test';
import assert from 'node:assert/strict';

import { parseVscodeJsonText, normalizeVscodeState } from '../src/parsers/vscode-json.js';
import {
  vscodeState,
  SECRET_PROMPT,
  SECRET_RESPONSE,
  SECRET_TOOL_ARG,
} from './fixtures/builders.js';

const WS_INFO = {
  workingDirectory: 'C:\\Code\\fixture-workspace',
  displayName: 'fixture-workspace',
  attributionConfidence: 'high',
};

function parseState(state, ctx = {}) {
  return parseVscodeJsonText(JSON.stringify(state), {
    workspaceInfo: WS_INFO,
    sessionIdFromPath: 'from-filename',
    ...ctx,
  });
}

// Raw request shape matching what normalizeVscodeState reads: timestamps,
// tokens and timing live directly on the request object.
function rawRequest(overrides = {}) {
  return {
    requestId: 'req-1',
    modelId: 'gpt-4.1',
    timestamp: Date.parse('2026-03-05T14:20:00.000Z'),
    response: [],
    ...overrides,
  };
}

test('parses a complete schema-v3 snapshot into normalized turns, models, tools and usage', () => {
  const state = vscodeState({
    sessionId: 'vs-json-001',
    extra: { customTitle: 'Fixture chat' },
    requests: [
      rawRequest({
        requestId: 'req-1',
        modelId: 'gpt-4.1',
        timestamp: Date.parse('2026-03-05T14:20:00.000Z'),
        responseTimestamp: Date.parse('2026-03-05T14:20:09.000Z'),
        response: [{ kind: 'markdown', value: SECRET_RESPONSE }],
        elapsedMs: 9000,
        promptTokens: 120,
        completionTokens: 45,
      }),
      rawRequest({
        requestId: 'req-2',
        modelId: 'claude-sonnet-4.5',
        timestamp: Date.parse('2026-03-05T14:35:00.000Z'),
        responseTimestamp: Date.parse('2026-03-05T14:35:12.000Z'),
        response: [
          { kind: 'toolInvocationSerialized', toolId: 'read_file', toolCallId: 'c1', success: true },
        ],
        editedFileEvents: [{ uri: 'file:///repo/src/app.py' }],
        promptTokens: 200,
        completionTokens: 80,
      }),
    ],
  });
  const result = parseState(state);
  assert.equal(result.ok, true);
  const session = result.session;
  assert.equal(session.source, 'vscode');
  assert.equal(session.sessionId, 'vs-json-001');
  assert.equal(session.title, 'Fixture chat');
  assert.equal(session.hasTitle, true);
  assert.equal(session.status, 'ok');
  assert.equal(session.project.displayName, 'fixture-workspace');
  assert.equal(session.project.attributionConfidence, 'high');

  // Two user turns + two assistant turns.
  const userTurns = session.turns.filter((t) => t.category === 'user');
  const assistantTurns = session.turns.filter((t) => t.category === 'assistant');
  assert.equal(userTurns.length, 2);
  assert.equal(assistantTurns.length, 2);
  assert.equal(userTurns[0].timestamp, '2026-03-05T14:20:00.000Z');
  assert.equal(assistantTurns[0].durationMs, 9000);
  assert.equal(assistantTurns[0].model, 'gpt-4.1');

  // Models and tools.
  const modelNames = session.models.map((m) => m.name).sort();
  assert.deepEqual(modelNames, ['claude-sonnet-4.5', 'gpt-4.1']);
  const readFile = session.tools.find((t) => t.name === 'read_file');
  assert.ok(readFile, 'read_file tool expected');
  assert.equal(readFile.count, 1);
  assert.equal(readFile.success, 1);

  // Extensions from editedFileEvents, no paths.
  const exts = session.touchedFileExtensions.map((e) => e.extension);
  assert.ok(exts.includes('.py'));
  assert.equal(JSON.stringify(session).includes('/repo/src'), false, 'raw file paths must not appear');

  // Usage: output fully recorded, input always partial (promptTokens mirrors latest call).
  assert.equal(session.usage.output, 125);
  assert.equal(session.usage.input, 320);
  assert.equal(session.usage.requestCount, 2);
  assert.equal(session.metricAvailability.output, 'available');
  assert.equal(session.metricAvailability.input, 'partial');
  assert.equal(session.metricAvailability.requestCount, 'available');
  assert.ok(session.warnings.includes('input_tokens_partial_semantics'));
});

test('thinking parts are never inspected or emitted', () => {
  const state = vscodeState({
    requests: [
      rawRequest({
        response: [
          { kind: 'thinking', value: 'FIXTURE-SECRET-THINKING-5x1y must never appear' },
          { kind: 'markdown', value: SECRET_RESPONSE },
        ],
      }),
    ],
  });
  const result = parseState(state);
  assert.equal(result.ok, true);
  const serialized = JSON.stringify(result.session);
  assert.equal(serialized.includes('FIXTURE-SECRET-THINKING'), false, 'thinking text leaked');
  assert.equal(serialized.includes('must never appear'), false);
  // The assistant turn still exists (markdown part present) but carries no text.
  const assistant = result.session.turns.find((t) => t.category === 'assistant');
  assert.ok(assistant);
  assert.equal(assistant.text, undefined);
});

test('schema version drift marks the session partial without failing', () => {
  const drifted = { ...vscodeState({ requests: [] }), version: 2 };
  const r2 = parseState(drifted);
  assert.equal(r2.ok, true);
  assert.equal(r2.session.status, 'partial');
  assert.equal(r2.session.sourceConfidence, 'medium');
  assert.ok(r2.session.warnings.includes('schema_version_2'));

  const noVersion = { ...vscodeState({ requests: [] }) };
  delete noVersion.version;
  const r3 = parseState(noVersion);
  assert.equal(r3.ok, true);
  assert.equal(r3.session.status, 'partial');
  assert.ok(r3.session.warnings.some((w) => w.startsWith('schema_version_')));
});

test('missing request timestamps degrade to partial instead of inventing time', () => {
  const state = vscodeState({
    requests: [{ requestId: 'req-x', modelId: 'gpt-4.1', response: [] }],
  });
  const result = parseState(state);
  assert.equal(result.ok, true);
  assert.equal(result.session.status, 'partial');
  assert.ok(result.session.warnings.includes('request_timestamp_missing'));
  const userTurn = result.session.turns.find((t) => t.category === 'user');
  assert.equal(userTurn, undefined);
});

test('malformed JSON fails cleanly with E_JSON_PARSE; BOM is stripped', () => {
  const bad = parseVscodeJsonText('{not json', {});
  assert.equal(bad.ok, false);
  assert.equal(bad.error.code, 'E_JSON_PARSE');

  const bom = '\uFEFF' + JSON.stringify(vscodeState({ requests: [] }));
  const ok = parseVscodeJsonText(bom, {});
  assert.equal(ok.ok, true);
});

test('missing requests array is E_INVALID_STRUCTURE', () => {
  const result = normalizeVscodeState({ version: 3, sessionId: 'x' }, {});
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'E_INVALID_STRUCTURE');
  const nonObject = normalizeVscodeState('nope', {});
  assert.equal(nonObject.ok, false);
});

test('a request with no response yields a user turn only and lowers confidence', () => {
  // No response field, no result, no responseTimestamp => user turn only.
  const request = { requestId: 'req-nr', modelId: 'gpt-4.1', timestamp: Date.parse('2026-03-05T14:20:00.000Z') };
  const state = vscodeState({ requests: [request] });
  const result = parseState(state);
  assert.equal(result.ok, true);
  assert.equal(result.session.turns.filter((t) => t.category === 'user').length, 1);
  assert.equal(result.session.turns.filter((t) => t.category === 'assistant').length, 0);
  assert.equal(result.session.sourceConfidence, 'medium');
});

test('entireResponse object form is recognized as a response', () => {
  const state = vscodeState({ requests: [] });
  state.requests = [{
    requestId: 'req-e',
    modelId: 'gpt-4.1',
    timestamp: Date.parse('2026-03-05T14:20:00.000Z'),
    response: { entireResponse: [] },
  }];
  const result = parseState(state);
  assert.equal(result.ok, true);
  assert.equal(result.session.turns.filter((t) => t.category === 'assistant').length, 1);
});

test('session id falls back to the filename when state omits it', () => {
  const state = vscodeState({ requests: [] });
  delete state.sessionId;
  const result = parseState(state, { sessionIdFromPath: 'file-name-sess' });
  assert.equal(result.ok, true);
  assert.equal(result.session.sessionId, 'file-name-sess');
  assert.ok(result.session.warnings.includes('missing_session_id_using_filename'));
});

test('no fixture secret markers ever appear in the parsed session', () => {
  const state = vscodeState({
    requests: [
      rawRequest({
        response: [{ kind: 'markdown', value: SECRET_RESPONSE }],
        promptTokens: 10,
        completionTokens: 5,
      }),
    ],
  });
  const result = parseState(state);
  const serialized = JSON.stringify(result.session);
  for (const marker of [SECRET_PROMPT, SECRET_RESPONSE, SECRET_TOOL_ARG]) {
    assert.equal(serialized.includes(marker), false, `leaked marker: ${marker}`);
  }
});