import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { atomicWriteFile, canonicalPath, ensureDir, sha256Hex, stableStringify } from './io.js';
import { finiteNonNegative, USAGE_FIELDS } from './schema.js';

export const LEDGER_VERSION = 1;
const LOCK_STALE_MS = 60_000;

export function resolveLedgerDir(options = {}) {
  const env = options.env || process.env;
  const platform = options.platform || process.platform;
  const homeDir = options.homeDir || os.homedir();
  const override = typeof env.COPILOT_WRAPPED_HOME === 'string' ? env.COPILOT_WRAPPED_HOME.trim() : '';
  if (override) return path.resolve(override);
  if (platform === 'win32') {
    const appData = typeof env.APPDATA === 'string' && env.APPDATA.trim() ? env.APPDATA.trim() : path.join(homeDir, 'AppData', 'Roaming');
    return path.resolve(appData, 'copilot-wrapped');
  }
  if (platform === 'darwin') {
    return path.resolve(homeDir, 'Library', 'Application Support', 'copilot-wrapped');
  }
  const xdg = typeof env.XDG_DATA_HOME === 'string' && env.XDG_DATA_HOME.trim() ? env.XDG_DATA_HOME.trim() : path.join(homeDir, '.local', 'share');
  return path.resolve(xdg, 'copilot-wrapped');
}

function normalizeForContainment(p, platform) {
  const canonical = canonicalPath(p);
  return platform === 'win32' || platform === 'darwin' ? canonical.toLowerCase() : canonical;
}

export function isPathInside(childPath, parentPath, platform = process.platform) {
  const child = normalizeForContainment(childPath, platform);
  const parent = normalizeForContainment(parentPath, platform);
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function findContainingSourceRoot(targetPath, sourceRoots, platform = process.platform) {
  if (!Array.isArray(sourceRoots)) return null;
  for (const root of sourceRoots) {
    if (typeof root !== 'string' || !root.trim()) continue;
    if (isPathInside(targetPath, root, platform)) return root;
  }
  return null;
}

export function ledgerFilePath(options = {}) {
  return path.join(resolveLedgerDir(options), 'ledger.json');
}

function deterministicProjectAlias(normalizedKey) {
  const key = typeof normalizedKey === 'string' && normalizedKey ? normalizedKey : 'unattributed';
  return `project-${sha256Hex(`ledger-project:${key}`).slice(0, 12)}`;
}

function sessionEntryId(session) {
  if (!session || !session.source) return null;
  const sourceFp = session.sourceFingerprint || 'unknown-source';
  if (session.sessionId) {
    return sha256Hex(`ledger-entry:${session.source}|src:${sourceFp}|sid:${session.sessionId}`);
  }
  if (session.fileFingerprint) {
    return sha256Hex(`ledger-entry:${session.source}|src:${sourceFp}|file:${session.fileFingerprint}`);
  }
  return null;
}

function buildEntry(session, nowIso) {
  const entryId = sessionEntryId(session);
  if (!entryId) return null;
  const models = Array.isArray(session.models)
    ? session.models
        .filter((m) => m && typeof m.name === 'string' && m.name && finiteNonNegative(m.count) !== null && m.count > 0)
        .map((m) => ({ name: m.name, count: m.count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    : [];
  const tools = Array.isArray(session.tools)
    ? session.tools
        .filter((t) => t && typeof t.name === 'string' && t.name && finiteNonNegative(t.count) !== null && t.count > 0)
        .map((t) => ({
          name: t.name,
          count: t.count,
          success: finiteNonNegative(t.success) !== null && t.success > 0 ? t.success : null,
          failure: finiteNonNegative(t.failure) !== null && t.failure > 0 ? t.failure : null,
        }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    : [];
  const usage = {};
  for (const field of [...USAGE_FIELDS, 'requestCount']) {
    const value = finiteNonNegative(session.usage?.[field]);
    const availability = session.metricAvailability?.[field];
    if (value !== null && (availability === 'available' || availability === 'partial')) {
      usage[field] = value;
    }
  }
  let userTurns = 0;
  let assistantTurns = 0;
  for (const turn of Array.isArray(session.turns) ? session.turns : []) {
    if (turn && (turn.role === 'assistant' || turn.category === 'assistant')) assistantTurns += 1;
    else userTurns += 1;
  }
  const extensions = Array.isArray(session.touchedFileExtensions) ? session.touchedFileExtensions.slice(0, 200) : [];
  const aggregate = {
    source: session.source,
    sessions: 1,
    turns: Array.isArray(session.turns) ? session.turns.length : userTurns + assistantTurns,
    userTurns,
    assistantTurns,
    createdAt: typeof session.createdAt === 'string' ? session.createdAt : null,
    updatedAt: typeof session.updatedAt === 'string' ? session.updatedAt : null,
    projectAlias: deterministicProjectAlias(session.project?.normalizedKey),
    models,
    tools,
    fileExtensions: extensions,
    usage,
  };
  const aggregateHash = sha256Hex(stableStringify(aggregate));
  const existingBase = {
    entryId,
    source: session.source,
    sourceFingerprint: session.sourceFingerprint || null,
    fileFingerprint: session.fileFingerprint || null,
    aggregateHash,
    aggregate,
  };
  return { ...existingBase, firstSyncedAt: nowIso, lastSyncedAt: nowIso };
}

export function computeLedgerTotals(entries) {
  const totals = {
    sessions: 0,
    turns: 0,
    userTurns: 0,
    assistantTurns: 0,
    bySource: { 'copilot-cli': { sessions: 0, turns: 0 }, vscode: { sessions: 0, turns: 0 } },
    projects: {},
    models: {},
    tools: {},
    usage: {},
  };
  for (const field of [...USAGE_FIELDS, 'requestCount']) totals.usage[field] = 0;
  for (const entry of Object.values(entries || {})) {
    const agg = entry?.aggregate;
    if (!agg) continue;
    const source = entry.source === 'vscode' ? 'vscode' : entry.source === 'copilot-cli' ? 'copilot-cli' : null;
    totals.sessions += 1;
    totals.turns += Number.isFinite(agg.turns) ? agg.turns : 0;
    totals.userTurns += Number.isFinite(agg.userTurns) ? agg.userTurns : 0;
    totals.assistantTurns += Number.isFinite(agg.assistantTurns) ? agg.assistantTurns : 0;
    if (source) {
      totals.bySource[source].sessions += 1;
      totals.bySource[source].turns += Number.isFinite(agg.turns) ? agg.turns : 0;
    }
    if (typeof agg.projectAlias === 'string') {
      const p = totals.projects[agg.projectAlias] || { sessions: 0, turns: 0 };
      p.sessions += 1;
      p.turns += Number.isFinite(agg.turns) ? agg.turns : 0;
      totals.projects[agg.projectAlias] = p;
    }
    for (const model of Array.isArray(agg.models) ? agg.models : []) {
      if (!model || typeof model.name !== 'string' || !Number.isFinite(model.count)) continue;
      totals.models[model.name] = (totals.models[model.name] || 0) + model.count;
    }
    for (const tool of Array.isArray(agg.tools) ? agg.tools : []) {
      if (!tool || typeof tool.name !== 'string' || !Number.isFinite(tool.count)) continue;
      const t = totals.tools[tool.name] || { count: 0, success: 0, failure: 0 };
      t.count += tool.count;
      if (Number.isFinite(tool.success)) t.success += tool.success;
      if (Number.isFinite(tool.failure)) t.failure += tool.failure;
      totals.tools[tool.name] = t;
    }
    for (const field of [...USAGE_FIELDS, 'requestCount']) {
      const value = finiteNonNegative(agg.usage?.[field]);
      if (value !== null) totals.usage[field] += value;
    }
  }
  const sortedObject = (obj) => Object.fromEntries(Object.keys(obj).sort().map((k) => [k, obj[k]]));
  totals.projects = sortedObject(totals.projects);
  totals.models = sortedObject(totals.models);
  totals.tools = sortedObject(totals.tools);
  return totals;
}

function createEmptyLedger(nowIso) {
  return { version: LEDGER_VERSION, updatedAt: nowIso, entries: {}, totals: computeLedgerTotals({}) };
}

function validateLedgerShape(candidate) {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return false;
  if (candidate.version !== LEDGER_VERSION) return false;
  if (!candidate.entries || typeof candidate.entries !== 'object' || Array.isArray(candidate.entries)) return false;
  return true;
}

function quarantineCorruptLedger(ledgerFile) {
  const backup = `${ledgerFile}.corrupt-${Date.now()}`;
  try {
    fs.copyFileSync(ledgerFile, backup);
    return backup;
  } catch {
    return null;
  }
}

function acquireLock(lockPath) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = fs.openSync(lockPath, 'wx', 0o600);
      fs.writeFileSync(fd, `${process.pid}\n${new Date().toISOString()}\n`);
      fs.closeSync(fd);
      return { ok: true };
    } catch (error) {
      if (error?.code !== 'EEXIST') return { ok: false, reason: 'lock_error', error };
      try {
        const stat = fs.statSync(lockPath);
        if (Date.now() - stat.mtimeMs > LOCK_STALE_MS) {
          fs.rmSync(lockPath, { force: true });
          continue;
        }
      } catch {
        continue;
      }
      return { ok: false, reason: 'lock_busy' };
    }
  }
  return { ok: false, reason: 'lock_busy' };
}

export function readLedger(ledgerFile) {
  if (!fs.existsSync(ledgerFile)) return { exists: false, corrupt: false, ledger: null };
  let raw;
  try {
    raw = fs.readFileSync(ledgerFile, 'utf8');
  } catch (error) {
    return { exists: true, corrupt: true, ledger: null, error: error?.code || 'read_error' };
  }
  try {
    const parsed = JSON.parse(raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw);
    if (!validateLedgerShape(parsed)) return { exists: true, corrupt: true, ledger: null, error: 'invalid_shape' };
    for (const [key, entry] of Object.entries(parsed.entries)) {
      if (!entry || typeof entry !== 'object' || entry.entryId !== key) {
        delete parsed.entries[key];
      }
    }
    return { exists: true, corrupt: false, ledger: parsed };
  } catch (error) {
    return { exists: true, corrupt: true, ledger: null, error: 'invalid_json' };
  }
}

export function syncLedger(sessionsInput, options = {}) {
  const platform = options.platform || process.platform;
  const ledgerDir = resolveLedgerDir(options);
  const ledgerFile = path.join(ledgerDir, 'ledger.json');
  const base = {
    ok: true,
    performed: false,
    skipped: false,
    reason: null,
    ledgerDir,
    ledgerFile,
    entriesAdded: 0,
    entriesUpdated: 0,
    entriesUnchanged: 0,
    entriesSkipped: 0,
    corruptRecovered: false,
    backupFile: null,
    warnings: [],
    totals: computeLedgerTotals({}),
    written: false,
  };
  if (options.disabled || options.noLedger) return { ...base, skipped: true, reason: 'disabled' };
  const sourceRoots = options.sourceRoots || [];
  const containingRoot = findContainingSourceRoot(ledgerDir, sourceRoots, platform);
  if (containingRoot) {
    return { ...base, skipped: true, reason: 'inside_source_root', warnings: ['ledger_skipped_inside_source_root'] };
  }
  try {
    ensureDir(ledgerDir);
  } catch (error) {
    return { ...base, ok: false, skipped: true, reason: 'mkdir_failed', warnings: ['ledger_dir_unwritable'], error: error?.code || 'mkdir_failed' };
  }
  const lockPath = `${ledgerFile}.lock`;
  const lock = acquireLock(lockPath);
  if (!lock.ok) {
    return { ...base, skipped: true, reason: lock.reason, warnings: [`ledger_${lock.reason}`] };
  }
  try {
    const nowIso = new Date().toISOString();
    const existing = readLedger(ledgerFile);
    let ledger = existing.ledger;
    const warnings = [];
    let corruptRecovered = false;
    let backupFile = null;
    if (existing.corrupt) {
      backupFile = quarantineCorruptLedger(ledgerFile);
      corruptRecovered = true;
      warnings.push('ledger_corrupt_recovered');
      ledger = createEmptyLedger(nowIso);
    } else if (!ledger) {
      ledger = createEmptyLedger(nowIso);
    }
    const entries = { ...ledger.entries };
    let added = 0;
    let updated = 0;
    let unchanged = 0;
    let skippedEntries = 0;
    for (const session of Array.isArray(sessionsInput) ? sessionsInput : []) {
      const entry = buildEntry(session, nowIso);
      if (!entry) {
        skippedEntries += 1;
        continue;
      }
      const prior = entries[entry.entryId];
      if (prior && prior.aggregateHash === entry.aggregateHash && prior.source === entry.source) {
        unchanged += 1;
        continue;
      }
      if (prior) {
        entries[entry.entryId] = { ...entry, firstSyncedAt: prior.firstSyncedAt || nowIso };
        updated += 1;
      } else {
        entries[entry.entryId] = entry;
        added += 1;
      }
    }
    const sortedEntries = Object.fromEntries(Object.keys(entries).sort().map((k) => [k, entries[k]]));
    const totals = computeLedgerTotals(sortedEntries);
    const changed = added > 0 || updated > 0 || corruptRecovered || existing.exists === false || !existing.ledger;
    if (changed) {
      const nextLedger = { version: LEDGER_VERSION, updatedAt: nowIso, entries: sortedEntries, totals };
      atomicWriteFile(ledgerFile, `${JSON.stringify(nextLedger, null, 2)}\n`);
    }
    return {
      ...base,
      performed: true,
      entriesAdded: added,
      entriesUpdated: updated,
      entriesUnchanged: unchanged,
      entriesSkipped: skippedEntries,
      corruptRecovered,
      backupFile,
      warnings,
      totals,
      written: changed,
    };
  } catch (error) {
    return { ...base, ok: false, performed: false, reason: 'sync_failed', warnings: ['ledger_sync_failed'], error: error?.code || 'sync_failed' };
  } finally {
    try { fs.rmSync(lockPath, { force: true }); } catch {}
  }
}
