// Synthetic, privacy-safe fixture builders for copilot-wrapped tests.
// Every string here is fabricated; markers like FIXTURE-SECRET-* exist only so
// tests can prove raw content never leaks into generated output.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export const SECRET_PROMPT = 'FIXTURE-SECRET-PROMPT-9f3k refactor my secrets module';
export const SECRET_RESPONSE = 'FIXTURE-SECRET-RESPONSE-7q2z here is the refactored code';
export const SECRET_TOOL_ARG = 'FIXTURE-SECRET-TOOLARG-4b8n apiKey=sk-fixture-not-real';
export const SECRET_PATH = path.join('C:', 'Users', 'fixture-user', 'secret-project');

let tmpCounter = 0;
export function mkTmp(prefix = 'cw-test-') {
  tmpCounter += 1;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}${process.pid}-${tmpCounter}-`));
  return dir;
}

export function rmTmp(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
}

let eventSeq = 0;
/** Build one Copilot CLI events.jsonl line object. */
export function ev(type, data = {}, opts = {}) {
  eventSeq += 1;
  const event = {
    type,
    data,
    id: opts.id ?? `evt-${eventSeq.toString().padStart(6, '0')}`,
    timestamp: opts.timestamp ?? '2026-03-05T14:22:00.000Z',
  };
  if (opts.parentId) event.parentId = opts.parentId;
  if (opts.agentId) event.agentId = opts.agentId;
  return event;
}

export function evLines(events) {
  return events.map((e) => JSON.stringify(e)).join('\n') + '\n';
}

/** A minimal but complete CLI session event list. */
export function cliSession({
  sessionId = 'sess-complete-001',
  cwd = SECRET_PATH,
  branch = 'main',
  model = 'gpt-5-codex',
  start = '2026-03-05T14:20:00.000Z',
  shutdown = true,
  usageRecords = [],
  checkpoints = [],
  withTools = true,
} = {}) {
  const events = [
    ev('session.start', {
      sessionId,
      context: { cwd, branch },
      startTime: start,
    }, { timestamp: start }),
    ev('user.message', { content: SECRET_PROMPT }, { timestamp: '2026-03-05T14:20:05.000Z' }),
    ev('assistant.turn_start', { turnId: 'turn-1', model }, { timestamp: '2026-03-05T14:20:06.000Z' }),
    ev('assistant.message', {
      model,
      content: SECRET_RESPONSE,
      toolRequests: withTools ? [{ name: 'read_file', arguments: SECRET_TOOL_ARG }] : [],
    }, { timestamp: '2026-03-05T14:20:07.000Z' }),
  ];
  if (withTools) {
    events.push(
      ev('tool.execution_start', { toolName: 'read_file', toolCallId: 'call-1', turnId: 'turn-1' }, { timestamp: '2026-03-05T14:20:08.000Z' }),
      ev('tool.execution_complete', {
        toolCallId: 'call-1',
        success: true,
        fileEdits: [{ uri: 'file:///repo/src/app.ts' }, { uri: 'file:///repo/README.md' }],
      }, { timestamp: '2026-03-05T14:20:09.000Z' }),
    );
  }
  events.push(ev('assistant.turn_end', { turnId: 'turn-1' }, { timestamp: '2026-03-05T14:20:10.000Z' }));
  for (const [i, u] of usageRecords.entries()) {
    events.push(ev('session.usage_record', {
      usageId: `usage-${i}`,
      usage: u,
    }, { timestamp: `2026-03-05T14:21:${String(10 + i).padStart(2, '0')}.000Z` }));
  }
  for (const [i, snap] of checkpoints.entries()) {
    events.push(ev('session.usage_checkpoint', {
      accountingSnapshot: snap,
    }, { timestamp: `2026-03-05T14:22:${String(10 + i).padStart(2, '0')}.000Z` }));
  }
  if (shutdown) {
    events.push(ev('session.shutdown', {
      codeChanges: { filesModified: ['src/app.ts', 'docs/readme.md'] },
    }, { timestamp: '2026-03-05T14:23:00.000Z' }));
  }
  return events;
}

/** Cumulative checkpoint snapshot with tokenDetails. */
export function checkpoint(totalByField, start = '2026-03-05T14:20:00.000Z') {
  const tokenDetails = {};
  const keys = { input: 'input', output: 'output', cacheRead: 'cache_read', cacheWrite: 'cache_write', reasoning: 'reasoning' };
  for (const [field, key] of Object.entries(keys)) {
    if (totalByField[field] !== undefined) tokenDetails[key] = { tokenCount: totalByField[field] };
  }
  return { sessionStartTime: start, tokenDetails };
}

// ---------------------------------------------------------------------------
// VS Code chat session fixtures (state.vscdb-independent JSON form, schema v3)
// ---------------------------------------------------------------------------

export function vscodeRequest({
  requestId = 'req-1',
  modelId = 'gpt-4.1',
  timestamp = 1772720400000, // 2026-03-05T14:20:00Z
  response = [],
  toolIds = [],
  editedFileEvents = [],
  responseMetadata,
} = {}) {
  return {
    requestId,
    modelId,
    timestamp,
    response,
    toolIds,
    editedFileEvents,
    ...(responseMetadata ? { responseMetadata } : {}),
  };
}

export function vscodeResponsePart({ kind = 'markdown', text = SECRET_RESPONSE, modelId } = {}) {
  return { kind, value: text, ...(modelId ? { modelId } : {}) };
}

/** A complete legacy VS Code chat session state object (schema version 3). */
export function vscodeState({
  sessionId = 'vs-sess-001',
  title = 'Fixture chat',
  creationDate = 1772720400000,
  isImported = false,
  requests = [],
  extra = {},
} = {}) {
  return {
    version: 3,
    sessionId,
    creationDate,
    isImported,
    requests,
    ...extra,
  };
}

// ---------------------------------------------------------------------------
// VS Code object-mutation-log (.jsonl) builders, matching the installed
// VS Code chatSessionOperationLog format: kind 0 initial entry, kind 1 set,
// kind 2 push, kind 3 delete.
// ---------------------------------------------------------------------------

export function initialEntry(state) {
  return { kind: 0, v: state };
}

export function setOp(keyPath, value) {
  return { kind: 1, k: keyPath, v: value };
}

export function pushOp(keyPath, values, index) {
  const op = { kind: 2, k: keyPath, v: values };
  if (index !== undefined) op.i = index;
  return op;
}

export function deleteOp(keyPath) {
  return { kind: 3, k: keyPath };
}

export function jsonlText(entries) {
  return entries.map((e) => JSON.stringify(e)).join('\n') + '\n';
}

export function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

/** Write a fixture file under dir and return its absolute path. */
export function writeFixture(dir, relPath, content) {
  const full = path.join(dir, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  return full;
}

/** Standard hermetic env: all platform roots point inside a temp dir. */
export function hermeticEnv(tmpDir) {
  const fakeAppData = path.join(tmpDir, 'appdata');
  const fakeHome = path.join(tmpDir, 'home');
  const fakeXdg = path.join(tmpDir, 'xdg');
  fs.mkdirSync(fakeAppData, { recursive: true });
  fs.mkdirSync(fakeHome, { recursive: true });
  fs.mkdirSync(fakeXdg, { recursive: true });
  return {
    ...process.env,
    APPDATA: fakeAppData,
    LOCALAPPDATA: path.join(fakeAppData, 'Local'),
    USERPROFILE: fakeHome,
    HOME: fakeHome,
    XDG_CONFIG_HOME: fakeXdg,
    COPILOT_HOME: '',
    COPILOT_WRAPPED_HOME: path.join(tmpDir, 'ledger'),
  };
}

/** Build a VS Code user-data root scaffold with one workspaceStorage session. */
export function vscodeRootFixture(tmpDir, {
  root = path.join(tmpDir, 'vscode'),
  workspaceHash = 'abcdef1234567890',
  workspaceJson = true,
  sessionId = 'vs-sess-001',
} = {}) {
  const userDir = path.join(root, 'User');
  const wsDir = path.join(userDir, 'workspaceStorage', workspaceHash);
  fs.mkdirSync(path.join(wsDir, 'chatSessions'), { recursive: true });
  if (workspaceJson) {
    fs.writeFileSync(path.join(wsDir, 'workspace.json'), JSON.stringify({
      folder: 'file:///C:/Code/fixture-workspace',
    }));
  }
  const state = vscodeState({
    sessionId,
    requests: [
      vscodeRequest({
        requestId: 'req-1',
        modelId: 'gpt-4.1',
        timestamp: Date.parse('2026-03-05T14:20:00.000Z'),
        response: [vscodeResponsePart({ kind: 'markdown' })],
      }),
      vscodeRequest({
        requestId: 'req-2',
        modelId: 'claude-sonnet-4.5',
        timestamp: Date.parse('2026-03-05T14:35:00.000Z'),
        response: [vscodeResponsePart({ kind: 'thinking', text: 'FIXTURE-SECRET-THINKING-5x1y must never appear' }), vscodeResponsePart({ kind: 'markdown' })],
        toolIds: ['tool-read-file-1'],
      }),
    ],
  });
  const jsonPath = path.join(wsDir, 'chatSessions', `${sessionId}.json`);
  fs.writeFileSync(jsonPath, JSON.stringify(state, null, 2));
  return { userDir, wsDir, jsonPath, state, root };
}