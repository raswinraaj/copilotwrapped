import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Optional SQLite metadata probe. Core functionality never depends on this
 * module or on SQLite. When explicitly called it:
 *   1. copies the live database plus any -wal and -shm sidecar files into a
 *      fresh temporary directory (the live files are only ever read as bytes);
 *   2. opens the temporary copy with node:sqlite (if the running Node version
 *      provides it) in read-only mode;
 *   3. closes and deletes the temporary copy.
 * Any failure (including Node without node:sqlite) returns an unavailable
 * result and never blocks JSON/JSONL parsing.
 */
export async function probeSqliteCopy(dbPath, options = {}) {
  const sidecars = ['-wal', '-shm'];
  let tempDir = null;
  let db = null;
  try {
    const st = fs.statSync(dbPath);
    if (!st.isFile()) return { available: false, used: false, reason: 'not_a_file' };
    tempDir = fs.mkdtempSync(path.join(options.tmpDir || os.tmpdir(), 'copilot-wrapped-sqlite-'));
    const copyPath = path.join(tempDir, 'copy.sqlite');
    fs.copyFileSync(dbPath, copyPath);
    const copiedSidecars = [];
    for (const suffix of sidecars) {
      const sidecar = `${dbPath}${suffix}`;
      try {
        if (fs.statSync(sidecar).isFile()) {
          fs.copyFileSync(sidecar, `${copyPath}${suffix}`);
          copiedSidecars.push(suffix);
        }
      } catch { /* sidecar absent */ }
    }
    let sqlite;
    try {
      sqlite = await import('node:sqlite');
    } catch {
      return { available: false, used: false, reason: 'node_sqlite_unavailable', copiedSidecars };
    }
    const DatabaseSync = sqlite.DatabaseSync;
    if (typeof DatabaseSync !== 'function') {
      return { available: false, used: false, reason: 'node_sqlite_unavailable', copiedSidecars };
    }
    try {
      db = new DatabaseSync(copyPath, { readOnly: true });
    } catch {
      db = new DatabaseSync(copyPath);
    }
    const tables = [];
    try {
      const rows = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all();
      for (const row of rows) {
        const name = row && (row.name ?? row[0]);
        if (typeof name === 'string' && name.length <= 200) tables.push(name);
      }
    } catch {
      return { available: true, used: false, reason: 'schema_unreadable', copiedSidecars };
    }
    let metadata = null;
    if (typeof options.extract === 'function') {
      try {
        metadata = options.extract(db, tables);
      } catch {
        metadata = null;
      }
    }
    return { available: true, used: Boolean(metadata), tables, metadata, copiedSidecars };
  } catch (error) {
    return { available: false, used: false, reason: error?.code || 'probe_failed' };
  } finally {
    if (db) {
      try { db.close(); } catch { /* ignore */ }
    }
    if (tempDir) {
      try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  }
}

/**
 * Check whether a SQLite database's sidecar-aware copy can be opened. Used by
 * diagnostics only; never opens the original database file.
 */
export async function probeSqlitePresence(dbPath, options = {}) {
  const result = await probeSqliteCopy(dbPath, options);
  return {
    path: dbPath,
    available: Boolean(result.available),
    used: false,
    reason: result.reason || null,
    tables: result.tables || [],
  };
}
