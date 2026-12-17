import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { rootKeyFor, sha256Hex } from '../io.js';
import { parseCopilotCliFile } from '../parsers/copilot-cli-events.js';
import { mergeSchemaFeatures } from '../schema.js';

const MAX_LOG_BYTES = 512 * 1024 * 1024;
const MAX_SCAN_ENTRIES = 200000;
const MAX_SCAN_DEPTH = 12;

function nonEmptyString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * Resolve GitHub Copilot CLI roots in priority order:
 *   1. explicit repeatable --copilot-dir paths
 *   2. COPILOT_HOME
 *   3. ~/.copilot
 */
export function resolveCopilotCliRoots(options = {}) {
  const explicit = Array.isArray(options.copilotDirs) ? options.copilotDirs.filter((p) => nonEmptyString(p)) : [];
  const env = options.env || process.env;
  const homeDir = options.homeDir || os.homedir();
  let candidates;
  if (explicit.length > 0) {
    candidates = explicit.map((p) => ({ path: path.resolve(p), origin: 'explicit' }));
  } else if (nonEmptyString(env.COPILOT_HOME)) {
    candidates = [{ path: path.resolve(env.COPILOT_HOME.trim()), origin: 'env' }];
  } else {
    candidates = [{ path: path.resolve(homeDir, '.copilot'), origin: 'default' }];
  }
  const seen = new Set();
  const roots = [];
  for (const c of candidates) {
    const key = rootKeyFor(c.path, options.platform || process.platform);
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

function scanForEventLogs(rootPath) {
  const sessionStateDir = path.join(rootPath, 'session-state');
  const files = [];
  const notes = [];
  let entriesSeen = 0;
  let dirExists = false;
  try {
    dirExists = fs.statSync(sessionStateDir).isDirectory();
  } catch {
    dirExists = false;
  }
  if (!dirExists) return { sessionStateDir, dirExists, files, notes };
  const stack = [{ dir: sessionStateDir, depth: 0, rel: '' }];
  while (stack.length > 0) {
    const { dir, depth, rel } = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      notes.push({ code: 'scan_read_error', message: error.code || 'read_error' });
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      entriesSeen += 1;
      if (entriesSeen > MAX_SCAN_ENTRIES) {
        notes.push({ code: 'scan_entry_limit_reached' });
        break;
      }
      const abs = path.join(dir, entry.name);
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) {
        notes.push({ code: 'symlink_skipped' });
        continue;
      }
      if (entry.isDirectory()) {
        if (depth + 1 > MAX_SCAN_DEPTH) {
          notes.push({ code: 'scan_depth_limit_reached' });
          continue;
        }
        stack.push({ dir: abs, depth: depth + 1, rel: childRel });
      } else if (entry.isFile() && entry.name === 'events.jsonl') {
        const relParts = childRel.split('/');
        const sessionIdFromPath = relParts.length >= 2 ? relParts[0] : path.basename(path.dirname(abs));
        files.push({ path: abs, relativePath: childRel, sessionIdFromPath });
      }
    }
  }
  files.sort((a, b) => a.relativePath.length - b.relativePath.length || a.relativePath.localeCompare(b.relativePath));
  return { sessionStateDir, dirExists, files, notes };
}

export async function scanCopilotCli(options = {}) {
  const roots = resolveCopilotCliRoots(options);
  const source = 'copilot-cli';
  const sessions = [];
  const failures = [];
  const notes = [];
  const optionalMetadata = [];
  const candidates = [];
  const schemaFeatureList = [];
  let filesSeen = 0;

  for (const root of roots) {
    if (!root.exists) {
      notes.push({ rootPath: root.path, code: 'root_missing', message: 'Copilot CLI root directory does not exist' });
      continue;
    }
    const dbPath = path.join(root.path, 'session-store.db');
    try {
      const st = fs.statSync(dbPath);
      if (st.isFile()) {
        optionalMetadata.push({
          rootPath: root.path,
          path: dbPath,
          key: 'session-store.db',
          present: true,
          used: false,
          reason: 'Optional cross-session index; core parsing never depends on it and it is not opened.',
          sizeBytes: st.size,
        });
      }
    } catch { /* optional file absent */ }

    const scan = scanForEventLogs(root.path);
    for (const note of scan.notes) notes.push({ ...note, rootPath: root.path });
    if (!scan.dirExists) {
      notes.push({ rootPath: root.path, code: 'session_state_missing' });
      continue;
    }
    for (const file of scan.files) {
      filesSeen += 1;
      let sizeBytes = null;
      try {
        const st = fs.statSync(file.path);
        sizeBytes = st.size;
      } catch (error) {
        failures.push({
          source, rootPath: root.path, sourceRootKey: root.key, file: file.path, format: 'events.jsonl',
          code: 'E_STAT', message: error.code || error.message,
        });
        continue;
      }
      if (sizeBytes > MAX_LOG_BYTES) {
        failures.push({
          source, rootPath: root.path, sourceRootKey: root.key, file: file.path, format: 'events.jsonl',
          code: 'E_FILE_TOO_LARGE', message: `File exceeds ${MAX_LOG_BYTES} bytes`,
        });
        continue;
      }
      candidates.push({ root, file, sizeBytes });
    }
  }

  const parsed = [];
  for (const candidate of candidates) {
    const { root, file, sizeBytes } = candidate;
    const result = await parseCopilotCliFile(file.path, {
      sourceRoot: root.path,
      sourceRootKey: root.key,
      sourceFile: file.path,
      sessionIdFromPath: file.sessionIdFromPath,
    }, options.parserOptions || {});
    if (!result.ok) {
      failures.push({
        source,
        rootPath: root.path,
        sourceRootKey: root.key,
        file: file.path,
        format: 'events.jsonl',
        code: result.error.code,
        message: result.error.message,
      });
      continue;
    }
    const session = result.session;
    session.privateData.relativePath = file.relativePath;
    session.privateData.fileSizeBytes = sizeBytes;
    schemaFeatureList.push(session.schemaFeatures);
    parsed.push({ session, root, file });
  }

  // Dedupe within one source root by strong identifier (session ID); keep the
  // first deterministic candidate (shortest relative path, then lexical).
  const seenIds = new Map();
  const duplicates = [];
  for (const item of parsed) {
    const sid = item.session.sessionId;
    const key = sid ? `${item.session.sourceFingerprint}::${sid}` : `${item.session.sourceFingerprint}::file:${item.session.fileFingerprint}`;
    if (seenIds.has(key)) {
      duplicates.push({
        rootPath: item.root.path,
        file: item.file.path,
        keptFile: seenIds.get(key).file.path,
        sessionIdHash: item.session.sessionId ? `sha256:${sha256Hex(item.session.sessionId).slice(0, 16)}` : null,
      });
      continue;
    }
    seenIds.set(key, item);
    sessions.push(item.session);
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
    sessionStateDirs: roots.map((r) => path.join(r.path, 'session-state')),
    filesSeen,
    sessions,
    failures,
    duplicates,
    notes,
    optionalMetadata,
    schema: combinedSchema,
  };
}
