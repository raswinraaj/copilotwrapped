import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  resolveCopilotCliRoots,
  scanCopilotCli,
} from '../src/discovery/copilot-cli.js';
import {
  defaultVscodeUserDataPaths,
  resolveVscodeRoots,
  scanVscode,
  isEphemeralWorkspacePath,
  deriveUntitledWorkspaceName,
} from '../src/discovery/vscode.js';
import { dedupeSessions, sessionIdentityKey } from '../src/dedupe.js';
import {
  cliSession, evLines, initialEntry, setOp, mkTmp, rmTmp, writeFixture,
  vscodeRootFixture, vscodeState,
} from './fixtures/builders.js';

// ---------------------------------------------------------------------------
// Copilot CLI root resolution
// ---------------------------------------------------------------------------

test('resolveCopilotCliRoots: explicit dirs win over COPILOT_HOME and default', () => {
  const tmp = mkTmp('cw-disc-');
  try {
    const explicit = path.join(tmp, 'cli-explicit');
    fs.mkdirSync(explicit, { recursive: true });
    const roots = resolveCopilotCliRoots({
      copilotDirs: [explicit],
      env: { COPILOT_HOME: path.join(tmp, 'ignored-env') },
      homeDir: tmp,
      platform: 'win32',
    });
    assert.equal(roots.length, 1);
    assert.equal(roots[0].origin, 'explicit');
    assert.equal(roots[0].exists, true);
    assert.equal(roots[0].path, path.resolve(explicit));
  } finally {
    rmTmp(tmp);
  }
});

test('resolveCopilotCliRoots: COPILOT_HOME used when no explicit dirs', () => {
  const tmp = mkTmp('cw-disc-');
  try {
    const envHome = path.join(tmp, 'cli-env');
    fs.mkdirSync(envHome, { recursive: true });
    const roots = resolveCopilotCliRoots({
      env: { COPILOT_HOME: envHome },
      homeDir: tmp,
      platform: 'win32',
    });
    assert.equal(roots.length, 1);
    assert.equal(roots[0].origin, 'env');
    assert.equal(roots[0].exists, true);
  } finally {
    rmTmp(tmp);
  }
});

test('resolveCopilotCliRoots: falls back to homeDir/.copilot and reports existence', () => {
  const tmp = mkTmp('cw-disc-');
  try {
    const roots = resolveCopilotCliRoots({ env: {}, homeDir: tmp, platform: 'win32' });
    assert.equal(roots.length, 1);
    assert.equal(roots[0].origin, 'default');
    assert.equal(roots[0].path, path.resolve(tmp, '.copilot'));
    assert.equal(roots[0].exists, false);
  } finally {
    rmTmp(tmp);
  }
});

test('resolveCopilotCliRoots: dedupes duplicate and blank explicit entries', () => {
  const tmp = mkTmp('cw-disc-');
  try {
    const a = path.join(tmp, 'cli-a');
    fs.mkdirSync(a, { recursive: true });
    const roots = resolveCopilotCliRoots({
      copilotDirs: [a, a, '   ', path.join(tmp, 'missing')],
      env: {},
      homeDir: tmp,
      platform: 'win32',
    });
    assert.equal(roots.length, 2);
    assert.equal(roots[0].exists, true);
    assert.equal(roots[1].exists, false);
  } finally {
    rmTmp(tmp);
  }
});

// ---------------------------------------------------------------------------
// VS Code root resolution
// ---------------------------------------------------------------------------

test('defaultVscodeUserDataPaths: windows stable + insiders under APPDATA', () => {
  const paths = defaultVscodeUserDataPaths({
    platform: 'win32',
    env: { APPDATA: 'C:\\Users\\x\\AppData\\Roaming' },
    homeDir: 'C:\\Users\\x',
  });
  assert.deepEqual(paths.map((p) => p.origin), ['windows-stable', 'windows-insiders']);
  assert.equal(paths[0].path, path.join('C:\\Users\\x\\AppData\\Roaming', 'Code', 'User'));
  assert.equal(paths[1].path, path.join('C:\\Users\\x\\AppData\\Roaming', 'Code - Insiders', 'User'));
});

test('defaultVscodeUserDataPaths: windows falls back to home when APPDATA unset', () => {
  const paths = defaultVscodeUserDataPaths({
    platform: 'win32',
    env: {},
    homeDir: 'C:\\Users\\x',
  });
  assert.equal(paths[0].path, path.join('C:\\Users\\x', 'AppData', 'Roaming', 'Code', 'User'));
});

test('defaultVscodeUserDataPaths: macos uses Library/Application Support', () => {
  const paths = defaultVscodeUserDataPaths({ platform: 'darwin', env: {}, homeDir: '/Users/x' });
  assert.deepEqual(paths.map((p) => p.origin), ['macos-stable', 'macos-insiders']);
  assert.equal(paths[0].path, path.join('/Users/x', 'Library', 'Application Support', 'Code', 'User'));
});

test('defaultVscodeUserDataPaths: linux uses XDG_CONFIG_HOME or ~/.config', () => {
  const withXdg = defaultVscodeUserDataPaths({ platform: 'linux', env: { XDG_CONFIG_HOME: '/xdg' }, homeDir: '/home/x' });
  assert.equal(withXdg[0].path, path.join('/xdg', 'Code', 'User'));
  const without = defaultVscodeUserDataPaths({ platform: 'linux', env: {}, homeDir: '/home/x' });
  assert.equal(without[0].path, path.join('/home/x', '.config', 'Code', 'User'));
  assert.equal(without[1].path, path.join('/home/x', '.config', 'Code - Insiders', 'User'));
});

test('resolveVscodeRoots: explicit roots are additive and deduplicated', () => {
  const tmp = mkTmp('cw-disc-');
  try {
    const custom = path.join(tmp, 'portable-data', 'User');
    fs.mkdirSync(custom, { recursive: true });
    const roots = resolveVscodeRoots({
      platform: 'win32',
      env: { APPDATA: path.join(tmp, 'appdata') },
      homeDir: tmp,
      vscodeUserData: [custom, custom, '  '],
    });
    // 2 platform defaults + 1 unique explicit (blank filtered, duplicate removed)
    assert.equal(roots.length, 3);
    const explicit = roots.filter((r) => r.origin === 'explicit');
    assert.equal(explicit.length, 1);
    assert.equal(explicit[0].exists, true);
    assert.equal(roots.filter((r) => r.origin !== 'explicit').every((r) => r.exists === false), true);
  } finally {
    rmTmp(tmp);
  }
});

test('resolveVscodeRoots: includeDefaults false keeps only explicit roots', () => {
  const tmp = mkTmp('cw-disc-');
  try {
    const custom = path.join(tmp, 'custom', 'User');
    fs.mkdirSync(custom, { recursive: true });
    const roots = resolveVscodeRoots({
      platform: 'win32',
      env: { APPDATA: path.join(tmp, 'appdata') },
      homeDir: tmp,
      vscodeUserData: [custom],
      includeDefaults: false,
    });
    assert.equal(roots.length, 1);
    assert.equal(roots[0].origin, 'explicit');
  } finally {
    rmTmp(tmp);
  }
});

// ---------------------------------------------------------------------------
// scanCopilotCli
// ---------------------------------------------------------------------------

test('scanCopilotCli: parses valid session logs, reports empty logs as failures, marks session-store.db optional', async () => {
  const tmp = mkTmp('cw-scan-cli-');
  try {
    const root = path.join(tmp, '.copilot');
    const stateDir = path.join(root, 'session-state');
    writeFixture(stateDir, 'sess-good/events.jsonl', evLines(cliSession({ sessionId: 'sess-good' })));
    writeFixture(stateDir, 'sess-empty/events.jsonl', '');
    fs.writeFileSync(path.join(root, 'session-store.db'), 'not-really-sqlite');

    const result = await scanCopilotCli({ copilotDirs: [root], env: {}, homeDir: tmp, platform: 'win32' });
    assert.equal(result.source, 'copilot-cli');
    assert.equal(result.sessions.length, 1);
    assert.equal(result.sessions[0].sessionId, 'sess-good');
    assert.equal(result.sessions[0].privateData.relativePath, 'sess-good/events.jsonl');
    assert.equal(result.failures.length, 1);
    assert.equal(result.failures[0].code, 'E_EMPTY_LOG');
    assert.equal(result.failures[0].format, 'events.jsonl');
    assert.equal(result.optionalMetadata.length, 1);
    assert.equal(result.optionalMetadata[0].key, 'session-store.db');
    assert.equal(result.optionalMetadata[0].present, true);
    assert.equal(result.optionalMetadata[0].used, false);
    assert.equal(result.duplicates.length, 0);
  } finally {
    rmTmp(tmp);
  }
});

test('scanCopilotCli: missing root yields root_missing note, not a crash', async () => {
  const tmp = mkTmp('cw-scan-cli-');
  try {
    const result = await scanCopilotCli({
      copilotDirs: [path.join(tmp, 'nope')],
      env: {},
      homeDir: tmp,
      platform: 'win32',
    });
    assert.equal(result.sessions.length, 0);
    assert.ok(result.notes.some((n) => n.code === 'root_missing'));
  } finally {
    rmTmp(tmp);
  }
});

test('scanCopilotCli: duplicate input roots are scanned once', async () => {
  const tmp = mkTmp('cw-scan-cli-');
  try {
    const root = path.join(tmp, '.copilot');
    writeFixture(root, 'session-state/sess-dup/events.jsonl', evLines(cliSession({ sessionId: 'sess-dup' })));
    const result = await scanCopilotCli({
      copilotDirs: [root, root],
      env: {},
      homeDir: tmp,
      platform: 'win32',
    });
    assert.equal(result.roots.length, 1);
    assert.equal(result.sessions.length, 1);
  } finally {
    rmTmp(tmp);
  }
});

// ---------------------------------------------------------------------------
// scanVscode
// ---------------------------------------------------------------------------

test('scanVscode: workspace sessions get high-confidence attribution from workspace.json', async () => {
  const tmp = mkTmp('cw-scan-vs-');
  try {
    const fixture = vscodeRootFixture(tmp, { root: path.join(tmp, 'vscode') });
    const result = await scanVscode({
      vscodeUserData: [fixture.userDir],
      includeDefaults: false,
      platform: 'win32',
      env: {},
      homeDir: tmp,
    });
    assert.equal(result.source, 'vscode');
    assert.equal(result.failures.length, 0, JSON.stringify(result.failures));
    assert.equal(result.sessions.length, 1);
    const session = result.sessions[0];
    assert.equal(session.sessionId, 'vs-sess-001');
    assert.equal(session.privateData.storageKind, 'workspaceStorage');
    assert.equal(session.privateData.candidateFormat, 'json');
    assert.equal(session.project.displayName, 'fixture-workspace');
    assert.equal(session.project.attributionConfidence, 'high');
    assert.equal(result.workspaceDirs, 1);
  } finally {
    rmTmp(tmp);
  }
});

test('scanVscode: JSON and JSONL for the same session dedupe with JSONL preferred', async () => {
  const tmp = mkTmp('cw-scan-vs-');
  try {
    const fixture = vscodeRootFixture(tmp, { root: path.join(tmp, 'vscode') });
    // Same session also persisted as a mutation log: base + one set op.
    const jsonlPath = path.join(path.dirname(fixture.jsonPath), 'vs-sess-001.jsonl');
    fs.writeFileSync(jsonlPath, [
      JSON.stringify(initialEntry(fixture.state)),
      JSON.stringify(setOp(['customTitle'], 'Mutation log title')),
    ].join('\n') + '\n');

    const result = await scanVscode({
      vscodeUserData: [fixture.userDir],
      includeDefaults: false,
      platform: 'win32',
      env: {},
      homeDir: tmp,
    });
    assert.equal(result.sessions.length, 1);
    const session = result.sessions[0];
    assert.equal(session.privateData.candidateFormat, 'jsonl');
    assert.equal(session.privateData.replayFormat, 'object-mutation-log');
    assert.equal(session.title, 'Mutation log title');
    assert.equal(result.duplicates.length, 1);
    assert.equal(result.duplicates[0].format, 'json');
    assert.equal(result.duplicates[0].keptFormat, 'jsonl');
  } finally {
    rmTmp(tmp);
  }
});

test('scanVscode: emptyWindowChatSessions are folderless with medium attribution', async () => {
  const tmp = mkTmp('cw-scan-vs-');
  try {
    const userDir = path.join(tmp, 'vscode', 'User');
    const state = vscodeState({ sessionId: 'folder-sess-1' });
    writeFixture(userDir, 'globalStorage/emptyWindowChatSessions/folder-sess-1.json', JSON.stringify(state));
    const result = await scanVscode({
      vscodeUserData: [userDir],
      includeDefaults: false,
      platform: 'win32',
      env: {},
      homeDir: tmp,
    });
    assert.equal(result.sessions.length, 1);
    const session = result.sessions[0];
    assert.equal(session.privateData.storageKind, 'globalStorage/emptyWindowChatSessions');
    assert.equal(session.project.displayName, 'Folderless');
    assert.equal(session.project.attributionConfidence, 'medium');
  } finally {
    rmTmp(tmp);
  }
});

test('scanVscode: profile storage is discovered when present', async () => {
  const tmp = mkTmp('cw-scan-vs-');
  try {
    const userDir = path.join(tmp, 'vscode', 'User');
    const profileWs = path.join(userDir, 'profiles', 'myprofile', 'workspaceStorage', 'deadbeef');
    const state = vscodeState({ sessionId: 'profile-sess-1' });
    writeFixture(profileWs, 'chatSessions/profile-sess-1.json', JSON.stringify(state));
    writeFixture(profileWs, 'workspace.json', JSON.stringify({ folder: 'file:///C:/Code/profile-workspace' }));
    const result = await scanVscode({
      vscodeUserData: [userDir],
      includeDefaults: false,
      platform: 'win32',
      env: {},
      homeDir: tmp,
    });
    assert.equal(result.sessions.length, 1);
    assert.equal(result.sessions[0].privateData.profileId, 'profiles/myprofile');
    assert.equal(result.sessions[0].project.displayName, 'profile-workspace');
  } finally {
    rmTmp(tmp);
  }
});

test('scanVscode: chatEditingSessions are noted and ignored; state.vscdb stays optional', async () => {
  const tmp = mkTmp('cw-scan-vs-');
  try {
    const userDir = path.join(tmp, 'vscode', 'User');
    const wsDir = path.join(userDir, 'workspaceStorage', 'hash1');
    fs.mkdirSync(path.join(wsDir, 'chatEditingSessions'), { recursive: true });
    fs.writeFileSync(path.join(wsDir, 'state.vscdb'), 'db-bytes');
    const state = vscodeState({ sessionId: 'vs-sess-edit' });
    writeFixture(wsDir, 'chatSessions/vs-sess-edit.json', JSON.stringify(state));
    const result = await scanVscode({
      vscodeUserData: [userDir],
      includeDefaults: false,
      platform: 'win32',
      env: {},
      homeDir: tmp,
    });
    assert.equal(result.sessions.length, 1); // editing sessions contribute nothing
    assert.ok(result.notes.some((n) => n.code === 'chat_editing_sessions_ignored'));
    assert.ok(result.optionalMetadata.some((m) => m.key === 'state.vscdb' && m.used === false));
  } finally {
    rmTmp(tmp);
  }
});

test('scanVscode: corrupt snapshot fails per-file without breaking the scan', async () => {
  const tmp = mkTmp('cw-scan-vs-');
  try {
    const fixture = vscodeRootFixture(tmp, { root: path.join(tmp, 'vscode') });
    const chatDir = path.dirname(fixture.jsonPath);
    fs.writeFileSync(path.join(chatDir, 'broken.json'), '{not json at all');
    const result = await scanVscode({
      vscodeUserData: [fixture.userDir],
      includeDefaults: false,
      platform: 'win32',
      env: {},
      homeDir: tmp,
    });
    assert.equal(result.sessions.length, 1); // good file still parsed
    assert.equal(result.failures.length, 1);
    assert.equal(result.failures[0].code, 'E_JSON_PARSE');
    assert.equal(result.failures[0].format, 'json');
  } finally {
    rmTmp(tmp);
  }
});

test('scanVscode: missing root yields root_missing note', async () => {
  const tmp = mkTmp('cw-scan-vs-');
  try {
    const result = await scanVscode({
      vscodeUserData: [path.join(tmp, 'missing', 'User')],
      includeDefaults: false,
      platform: 'win32',
      env: {},
      homeDir: tmp,
    });
    assert.equal(result.sessions.length, 0);
    assert.ok(result.notes.some((n) => n.code === 'root_missing'));
  } finally {
    rmTmp(tmp);
  }
});

// ---------------------------------------------------------------------------
// Untitled (unsaved) workspace naming
// ---------------------------------------------------------------------------

test('isEphemeralWorkspacePath: matches only <epoch-ms>/workspace.json shapes', () => {
  assert.equal(isEphemeralWorkspacePath('C:\\Users\\x\\AppData\\Roaming\\Code\\Workspaces\\1788801503218\\workspace.json'), true);
  assert.equal(isEphemeralWorkspacePath('/c:/Code/Workspaces/1788801503218/workspace.json'), true);
  assert.equal(isEphemeralWorkspacePath('C:\\Code\\repo\\workspace.json'), false); // parent not numeric
  assert.equal(isEphemeralWorkspacePath('C:\\Code\\Workspaces\\not-a-ts\\workspace.json'), false);
  assert.equal(isEphemeralWorkspacePath('C:\\Code\\repo'), false);
  assert.equal(isEphemeralWorkspacePath(''), false);
  assert.equal(isEphemeralWorkspacePath(null), false);
});

test('deriveUntitledWorkspaceName: majority basename wins, ties alphabetical, roots skipped', () => {
  const majority = deriveUntitledWorkspaceName(['/c/proj-y', '/a/proj-x', '/b/proj-x']);
  assert.equal(majority.displayName, 'proj-x');
  assert.equal(majority.workingDirectory, '/a/proj-x'); // first sorted dir for the winning name

  const tie = deriveUntitledWorkspaceName(['/z/alpha', '/b/beta']);
  assert.equal(tie.displayName, 'alpha');

  assert.equal(deriveUntitledWorkspaceName(['/c:/', '/c:']), null); // drive roots only
  assert.equal(deriveUntitledWorkspaceName([]), null);
  assert.equal(deriveUntitledWorkspaceName(null), null);
});

test('deriveUntitledWorkspaceName: config dirs walk up to the owning repository', () => {
  const gh = deriveUntitledWorkspaceName(['/c:/Code/ai/.github', '/c:/Code/ai/.github']);
  assert.equal(gh.displayName, 'ai');
  assert.equal(gh.workingDirectory, '/c:/Code/ai');

  const az = deriveUntitledWorkspaceName(['/c:/Code/repo/.azurepipelines']);
  assert.equal(az.displayName, 'repo');
  assert.equal(az.workingDirectory, '/c:/Code/repo');

  const mixed = deriveUntitledWorkspaceName(['/c:/Code/ai/.github', '/c:/Code/other/src']);
  assert.equal(mixed.displayName, 'ai'); // 1-1 tie, alphabetical
  assert.equal(deriveUntitledWorkspaceName(['/c:/.github']), null); // only drive root remains
});

test('scanVscode: untitled workspace without SQLite falls back to Untitled (Workspace)', async () => {
  const tmp = mkTmp('cw-scan-vs-');
  try {
    const userDir = path.join(tmp, 'vscode', 'User');
    const wsDir = path.join(userDir, 'workspaceStorage', 'untitled1');
    const state = vscodeState({ sessionId: 'untitled-sess-1' });
    writeFixture(wsDir, 'chatSessions/untitled-sess-1.json', JSON.stringify(state));
    writeFixture(wsDir, 'workspace.json', JSON.stringify({
      workspace: 'file:///C:/Users/x/AppData/Roaming/Code/Workspaces/1788801503218/workspace.json',
    }));
    const result = await scanVscode({
      vscodeUserData: [userDir],
      includeDefaults: false,
      platform: 'win32',
      env: {},
      homeDir: tmp,
    });
    assert.equal(result.sessions.length, 1);
    const session = result.sessions[0];
    assert.equal(session.project.displayName, 'Untitled (Workspace)');
    assert.equal(session.project.attributionConfidence, 'low');
    assert.ok(result.notes.some((n) => n.code === 'untitled_workspace_unnamed'));
  } finally {
    rmTmp(tmp);
  }
});

test('scanVscode: untitled workspace is named from history.entries when SQLite is available', async (t) => {
  let sqlite;
  try {
    sqlite = await import('node:sqlite');
  } catch {
    t.skip('node:sqlite unavailable in this Node runtime');
    return;
  }
  const tmp = mkTmp('cw-scan-vs-');
  try {
    const userDir = path.join(tmp, 'vscode', 'User');
    const wsDir = path.join(userDir, 'workspaceStorage', 'untitled2');
    const state = vscodeState({ sessionId: 'untitled-sess-2' });
    writeFixture(wsDir, 'chatSessions/untitled-sess-2.json', JSON.stringify(state));
    writeFixture(wsDir, 'workspace.json', JSON.stringify({
      workspace: 'file:///C:/Users/x/AppData/Roaming/Code/Workspaces/1790316812290/workspace.json',
    }));

    const projAlpha = path.join(tmp, 'proj-alpha');
    const projBeta = path.join(tmp, 'proj-beta');
    fs.mkdirSync(projAlpha, { recursive: true });
    fs.mkdirSync(projBeta, { recursive: true });
    const { pathToFileURL } = await import('node:url');
    const entries = [
      { editor: { resource: pathToFileURL(path.join(projAlpha, 'a.ts')).href } },
      { editor: { resource: pathToFileURL(path.join(projAlpha, 'b.ts')).href } },
      { editor: { resource: pathToFileURL(path.join(projBeta, 'c.ts')).href } },
    ];
    const db = new sqlite.DatabaseSync(path.join(wsDir, 'state.vscdb'));
    db.exec('CREATE TABLE ItemTable (key TEXT PRIMARY KEY, value BLOB)');
    db.prepare('INSERT INTO ItemTable (key, value) VALUES (?, ?)').run('history.entries', JSON.stringify(entries));
    db.close();

    const result = await scanVscode({
      vscodeUserData: [userDir],
      includeDefaults: false,
      platform: 'win32',
      env: {},
      homeDir: tmp,
    });
    assert.equal(result.sessions.length, 1);
    const session = result.sessions[0];
    assert.equal(session.project.displayName, 'proj-alpha'); // majority of opened files
    assert.equal(session.project.attributionConfidence, 'medium');
    assert.ok(String(session.privateData.workingDirectory).endsWith('proj-alpha'));
    assert.ok(result.notes.some((n) => n.code === 'untitled_workspace_named_from_history'));
  } finally {
    rmTmp(tmp);
  }
});

// ---------------------------------------------------------------------------
// dedupe
// ---------------------------------------------------------------------------

function fakeSession(overrides = {}) {
  return {
    source: 'vscode',
    sessionId: 's1',
    sourceFingerprint: 'sha256:abc',
    fileFingerprint: 'sha256:file',
    privateData: {},
    ...overrides,
  };
}

test('sessionIdentityKey: includes source so CLI and VS Code never merge', () => {
  const cli = sessionIdentityKey(fakeSession({ source: 'copilot-cli' }));
  const vs = sessionIdentityKey(fakeSession({ source: 'vscode' }));
  assert.notEqual(cli, vs);
  assert.match(cli, /^copilot-cli::src:/);
  assert.equal(sessionIdentityKey({ sessionId: 'x' }), null); // no source
});

test('sessionIdentityKey: falls back to file fingerprint without session id', () => {
  const key = sessionIdentityKey(fakeSession({ sessionId: null }));
  assert.match(key, /file:sha256:file$/);
});

test('dedupeSessions: JSONL wins over legacy JSON for the same session id', () => {
  const json = fakeSession({ privateData: { candidateFormat: 'json' } });
  const jsonl = fakeSession({ privateData: { candidateFormat: 'jsonl', replayFormat: 'object-mutation-log' } });
  const { sessions, duplicates } = dedupeSessions([json, jsonl]); // json first on purpose
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0], jsonl);
  assert.equal(duplicates.length, 1);
  assert.equal(duplicates[0].droppedIndex, 0);
});

test('dedupeSessions: keeps both when session ids differ, even with same fingerprint', () => {
  const a = fakeSession({ sessionId: 'a' });
  const b = fakeSession({ sessionId: 'b' });
  const { sessions, duplicates } = dedupeSessions([a, b]);
  assert.equal(sessions.length, 2);
  assert.equal(duplicates.length, 0);
});

test('dedupeSessions: sessions without strong identity pass through untouched', () => {
  const anon = { source: 'vscode' }; // no sessionId, no fileFingerprint
  const { sessions, duplicates } = dedupeSessions([anon]);
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0], anon);
  assert.equal(duplicates.length, 0);
});