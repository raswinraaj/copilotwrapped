import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { rootKeyFor } from '../io.js';
import { parseVscodeJsonText } from '../parsers/vscode-json.js';
import { parseVscodeJsonlFile } from '../parsers/vscode-jsonl.js';
import { mergeSchemaFeatures, extractUriCandidate } from '../schema.js';
import { projectDisplayNameFromPath } from '../normalize.js';

const MAX_SNAPSHOT_BYTES = 128 * 1024 * 1024;
const MAX_WORKSPACE_JSON_BYTES = 2 * 1024 * 1024;
const MAX_FILES_PER_ROOT = 50000;

function nonEmptyString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export function defaultVscodeUserDataPaths(options = {}) {
  const platform = options.platform || process.platform;
  const env = options.env || process.env;
  const homeDir = options.homeDir || os.homedir();
  const paths = [];
  if (platform === 'win32') {
    const appData = nonEmptyString(env.APPDATA) || path.join(homeDir, 'AppData', 'Roaming');
    paths.push({ path: path.join(appData, 'Code', 'User'), origin: 'windows-stable' });
    paths.push({ path: path.join(appData, 'Code - Insiders', 'User'), origin: 'windows-insiders' });
  } else if (platform === 'darwin') {
    const support = path.join(homeDir, 'Library', 'Application Support');
    paths.push({ path: path.join(support, 'Code', 'User'), origin: 'macos-stable' });
    paths.push({ path: path.join(support, 'Code - Insiders', 'User'), origin: 'macos-insiders' });
  } else {
    const configHome = nonEmptyString(env.XDG_CONFIG_HOME) || path.join(homeDir, '.config');
    paths.push({ path: path.join(configHome, 'Code', 'User'), origin: 'linux-stable' });
    paths.push({ path: path.join(configHome, 'Code - Insiders', 'User'), origin: 'linux-insiders' });
  }
  return paths;
}

/**
 * Resolve VS Code user-data roots. Explicit --vscode-user-data paths are
 * additional roots (custom --user-data-dir, Portable mode or extra profiles),
 * combined with the plausible platform defaults and deduplicated canonically.
 */
export function resolveVscodeRoots(options = {}) {
  const platform = options.platform || process.platform;
  const includeDefaults = options.includeDefaults !== false;
  const explicit = Array.isArray(options.vscodeUserData) ? options.vscodeUserData.filter((p) => nonEmptyString(p)) : [];
  const candidates = [];
  if (includeDefaults) candidates.push(...defaultVscodeUserDataPaths(options));
  for (const p of explicit) candidates.push({ path: path.resolve(p), origin: 'explicit' });
  const seen = new Set();
  const roots = [];
  for (const c of candidates) {
    const key = rootKeyFor(c.path, platform);
    if (seen.has(key)) continue;
    seen.add(key);
    let exists = false;
    try {
      exists = fs.statSync(c.path).isDirectory();
    } catch { exists = false; }
    roots.push({ ...c, key, exists });
  }
  return roots;
}

function readWorkspaceInfo(workspaceDir, notes) {
  const wsJsonPath = path.join(workspaceDir, 'workspace.json');
  let text;
  try {
    const st = fs.statSync(wsJsonPath);
    if (!st.isFile() || st.size > MAX_WORKSPACE_JSON_BYTES) return null;
    text = fs.readFileSync(wsJsonPath, 'utf8');
  } catch {
    return null;
  }
  let parsed;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    notes.push({ code: 'workspace_json_invalid' });
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const candidate = extractUriCandidate(parsed.workspace ?? parsed.folder ?? null);
  if (!candidate) return null;
  let workingDirectory = candidate;
  if (/^file:\/\//i.test(workingDirectory)) {
    try { workingDirectory = decodeURIComponent(new URL(workingDirectory).pathname); } catch { /* keep raw */ }
  }
  const displayName = projectDisplayNameFromPath(workingDirectory);
  if (!displayName) return null;
  return { workingDirectory, displayName, attributionConfidence: 'high' };
}

function listChatFiles(dir, notes) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') notes.push({ code: 'scan_read_error', message: error.code || 'read_error' });
    return [];
  }
  const files = [];
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.isSymbolicLink()) {
      notes.push({ code: 'symlink_skipped' });
      continue;
    }
    if (!entry.isFile()) continue;
    const lower = entry.name.toLowerCase();
    if (!lower.endsWith('.json') && !lower.endsWith('.jsonl')) continue;
    const format = lower.endsWith('.jsonl') ? 'jsonl' : 'json';
    const abs = path.join(dir, entry.name);
    const stem = entry.name.slice(0, entry.name.length - (format === 'jsonl' ? 6 : 5));
    files.push({ path: abs, format, sessionIdFromPath: stem });
  }
  return files;
}

function childDirs(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((e) => e.isDirectory() && !e.isSymbolicLink())
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((e) => ({ name: e.name, path: path.join(dir, e.name) }));
}

function addOptionalDb(optionalMetadata, dbPath, rootPath, scope) {
  try {
    const st = fs.statSync(dbPath);
    if (!st.isFile()) return;
    optionalMetadata.push({
      path: dbPath,
      rootPath,
      scope,
      key: 'state.vscdb',
      present: true,
      used: false,
      reason: 'Optional title/index metadata; core parsing never depends on it and it is not opened.',
      sizeBytes: st.size,
    });
  } catch { /* absent */ }
}

function collectScope({ scopeDir, storageRoot, root, rootNotes, profileId, candidates, optionalMetadata, notes, workspaceDirsCount }) {
  // Workspace storage: workspaceStorage/<hash>/chatSessions
  const workspaceStorage = path.join(scopeDir, 'workspaceStorage');
  for (const wsDir of childDirs(workspaceStorage)) {
    workspaceDirsCount.count += 1;
    const wsHash = wsDir.name;
    addOptionalDb(optionalMetadata, path.join(wsDir.path, 'state.vscdb'), root.path, profileId ? `${profileId}/workspace/${wsHash}` : `workspace/${wsHash}`);
    let hasEditing = false;
    try {
      hasEditing = fs.statSync(path.join(wsDir.path, 'chatEditingSessions')).isDirectory();
    } catch { hasEditing = false; }
    if (hasEditing) notes.push({ code: 'chat_editing_sessions_ignored', rootPath: root.path, scope: profileId || 'default' });
    const chatDir = path.join(wsDir.path, 'chatSessions');
    const files = listChatFiles(chatDir, rootNotes);
    if (files.length === 0) continue;
    const workspaceInfo = readWorkspaceInfo(wsDir.path, rootNotes);
    for (const file of files) {
      candidates.push({
        root,
        path: file.path,
        format: file.format,
        sessionIdFromPath: file.sessionIdFromPath,
        workspaceInfo,
        folderless: false,
        profileId: profileId || null,
        storageKind: 'workspaceStorage',
        workspaceHash: wsHash,
        relativePath: path.relative(storageRoot, file.path).split(path.sep).join('/'),
      });
    }
  }

  // Empty-window / folderless chat sessions: globalStorage/emptyWindowChatSessions
  const globalStorage = path.join(scopeDir, 'globalStorage');
  addOptionalDb(optionalMetadata, path.join(globalStorage, 'state.vscdb'), root.path, profileId ? `${profileId}/global` : 'global');
  const emptyDir = path.join(globalStorage, 'emptyWindowChatSessions');
  const emptyFiles = listChatFiles(emptyDir, rootNotes);
  for (const file of emptyFiles) {
    candidates.push({
      root,
      path: file.path,
      format: file.format,
      sessionIdFromPath: file.sessionIdFromPath,
      workspaceInfo: { folderless: true, displayName: 'Folderless', attributionConfidence: 'medium' },
      folderless: true,
      profileId: profileId || null,
      storageKind: 'globalStorage/emptyWindowChatSessions',
      workspaceHash: null,
      relativePath: path.relative(storageRoot, file.path).split(path.sep).join('/'),
    });
  }
}

function scanRoot(root) {
  const candidates = [];
  const notes = [];
  const optionalMetadata = [];
  const workspaceDirsCount = { count: 0 };
  const rootNotes = [];
  const storageRoot = root.path;
  collectScope({
    scopeDir: root.path,
    storageRoot,
    root,
    rootNotes,
    profileId: null,
    candidates,
    optionalMetadata,
    notes,
    workspaceDirsCount,
  });
  // Profile equivalents are discovered only when actually present.
  for (const profile of childDirs(path.join(root.path, 'profiles'))) {
    collectScope({
      scopeDir: profile.path,
      storageRoot,
      root,
      rootNotes,
      profileId: `profiles/${profile.name}`,
      candidates,
      optionalMetadata,
      notes,
      workspaceDirsCount,
    });
  }
  for (const note of rootNotes) notes.push({ ...note, rootPath: root.path });
  candidates.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  if (candidates.length > MAX_FILES_PER_ROOT) {
    notes.push({ code: 'file_limit_reached', rootPath: root.path });
    candidates.length = MAX_FILES_PER_ROOT;
  }
  return { candidates, notes, optionalMetadata, workspaceDirsCount: workspaceDirsCount.count };
}

/**
 * Discover and parse VS Code chat persistence files under every plausible
 * user-data root. Returns normalized sessions plus safe diagnostics.
 */
export async function scanVscode(options = {}) {
  const source = 'vscode';
  const roots = resolveVscodeRoots(options);
  const sessions = [];
  const failures = [];
  const notes = [];
  const optionalMetadata = [];
  const duplicates = [];
  const candidates = [];
  let filesSeen = 0;
  let workspaceDirs = 0;
  const platform = options.platform || process.platform;

  for (const root of roots) {
    if (!root.exists) {
      notes.push({ rootPath: root.path, code: 'root_missing', message: 'VS Code user-data root does not exist' });
      continue;
    }
    const scan = scanRoot(root);
    workspaceDirs += scan.workspaceDirsCount;
    for (const note of scan.notes) notes.push(note);
    for (const db of scan.optionalMetadata) optionalMetadata.push(db);
    for (const c of scan.candidates) {
      c.rootKey = root.key;
      candidates.push(c);
    }
  }
  filesSeen = candidates.length;

  const parsed = [];
  const schemaFeatureList = [];
  for (const candidate of candidates) {
    const { root, path: filePath, format } = candidate;
    let sizeBytes = null;
    try {
      const st = fs.statSync(filePath);
      if (!st.isFile()) continue;
      sizeBytes = st.size;
    } catch (error) {
      failures.push({
        source, rootPath: root.path, sourceRootKey: root.key, file: filePath, format,
        code: 'E_STAT', message: error.code || error.message,
      });
      continue;
    }
    if (format === 'json' && sizeBytes > MAX_SNAPSHOT_BYTES) {
      failures.push({
        source, rootPath: root.path, sourceRootKey: root.key, file: filePath, format,
        code: 'E_FILE_TOO_LARGE', message: `Snapshot exceeds ${MAX_SNAPSHOT_BYTES} bytes`,
      });
      continue;
    }
    const ctx = {
      sourceRoot: root.path,
      sourceRootKey: root.key,
      sourceFile: filePath,
      format: format === 'jsonl' ? 'object-mutation-log' : 'json',
      workspaceInfo: candidate.workspaceInfo,
      folderless: candidate.folderless,
      sessionIdFromPath: candidate.sessionIdFromPath,
      platform,
    };
    let result;
    try {
      if (format === 'jsonl') {
        result = await parseVscodeJsonlFile(filePath, ctx, options.parserOptions || {});
      } else {
        const text = fs.readFileSync(filePath, 'utf8');
        result = parseVscodeJsonText(text, ctx);
      }
    } catch (error) {
      result = { ok: false, error: { code: 'E_PARSE', message: error.message } };
    }
    if (!result.ok) {
      failures.push({
        source,
        rootPath: root.path,
        sourceRootKey: root.key,
        file: filePath,
        format,
        code: result.error.code,
        message: result.error.message,
        warnings: result.error.warnings || undefined,
      });
      continue;
    }
    const session = result.session;
    session.privateData.candidateFormat = format;
    session.privateData.fileSizeBytes = sizeBytes;
    session.privateData.profileId = candidate.profileId;
    session.privateData.storageKind = candidate.storageKind;
    session.privateData.workspaceHash = candidate.workspaceHash;
    session.privateData.relativePath = candidate.relativePath;
    if (result.replay) {
      session.privateData.mutationKinds = result.replay.mutationKinds;
      session.privateData.replayStatus = result.replay.status;
      session.privateData.replayWarnings = result.replay.warnings;
    }
    schemaFeatureList.push(session.schemaFeatures);
    parsed.push({ session, candidate, root });
  }

  // Dedupe by source root + session ID. Prefer a successfully replayed JSONL
  // over a legacy JSON snapshot for the same session.
  const groups = new Map();
  for (const item of parsed) {
    const sid = item.session.sessionId;
    const key = `${item.session.sourceFingerprint}::${sid ? `sid:${sid}` : `file:${item.session.fileFingerprint}`}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  const formatRank = (item) => {
    if (item.candidate.format === 'jsonl') return 0;
    return 1;
  };
  for (const [, items] of groups) {
    items.sort((a, b) => formatRank(a) - formatRank(b) || a.candidate.relativePath.localeCompare(b.candidate.relativePath));
    const chosen = items[0];
    sessions.push(chosen.session);
    for (let i = 1; i < items.length; i += 1) {
      duplicates.push({
        rootPath: items[i].root.path,
        file: items[i].candidate.path,
        keptFile: chosen.candidate.path,
        format: items[i].candidate.format,
        keptFormat: chosen.candidate.format,
      });
    }
  }
  sessions.sort((a, b) => {
    const at = a.createdAt || '';
    const bt = b.createdAt || '';
    if (at !== bt) return at < bt ? -1 : 1;
    const ak = a.project.normalizedKey || '';
    const bk = b.project.normalizedKey || '';
    if (ak !== bk) return ak < bk ? -1 : 1;
    return String(a.sessionId || '').localeCompare(String(b.sessionId || ''));
  });

  const combinedSchema = mergeSchemaFeatures(schemaFeatureList);
  return {
    source,
    roots: roots.map((r) => ({ path: r.path, key: r.key, origin: r.origin, exists: r.exists })),
    workspaceDirs,
    filesSeen,
    sessions,
    failures,
    duplicates,
    notes,
    optionalMetadata,
    schema: combinedSchema,
  };
}
