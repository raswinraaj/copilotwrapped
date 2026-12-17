import path from 'node:path';
import { canonicalPath, sha256Hex } from './io.js';
import {
  SCHEMA_VERSION,
  PARSE_VERSION,
  emptyUsage,
  emptyAvailability,
  toIso,
  categorizeExtension,
  extensionFromCandidate,
} from './schema.js';

export function definePrivate(obj, key, value) {
  Object.defineProperty(obj, key, { value, enumerable: false, writable: true, configurable: true });
}

export function getPrivate(session) {
  return session?.privateData ?? {};
}

export function projectDisplayNameFromPath(p) {
  if (typeof p !== 'string' || !p.trim()) return null;
  let s = p.trim();
  if (/^(data|blob|base64):/i.test(s) || s.length > 4096) return null;
  s = s.replace(/[?#].*$/, '').replace(/\\/g, '/');
  if (s.startsWith('file://')) {
    try { s = decodeURIComponent(new URL(s).pathname); } catch { return null; }
  }
  s = s.replace(/\/+$/, '');
  const base = s.slice(s.lastIndexOf('/') + 1);
  if (!base || /^[A-Za-z]:$/.test(base) || base === '.' || base === '..') return 'Workspace';
  return base.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 100) || 'Workspace';
}

export function projectNormalizedKey(p) {
  const raw = String(p || '').trim();
  if (!raw) return 'unattributed';
  let norm = raw.replace(/\\/g, '/').replace(/\/+$/, '');
  if (process.platform === 'win32' || norm.startsWith('file:///')) norm = norm.toLowerCase();
  return `p_${sha256Hex(`project:${norm}`).slice(0, 20)}`;
}

export function createSession(options) {
  const sourceRoot = options.sourceRoot || '';
  const sourceFile = options.sourceFile || '';
  const rootKey = options.sourceRootKey || sourceRoot;
  const session = {
    schemaVersion: SCHEMA_VERSION,
    parseVersion: PARSE_VERSION,
    source: options.source,
    sourceFingerprint: `sha256:${sha256Hex(`root:${rootKey}`)}`,
    fileFingerprint: sourceFile ? `sha256:${sha256Hex(`file:${canonicalPath(sourceFile)}`)}` : null,
    sessionId: options.sessionId || null,
    // Session titles are kept in memory only; aggregates and rendered output
    // never include user-authored titles.
    title: null,
    hasTitle: false,
    createdAt: null,
    updatedAt: null,
    project: { displayName: 'Unknown workspace', normalizedKey: 'unattributed', attributionConfidence: 'low' },
    turns: [],
    models: [],
    tools: [],
    touchedFileExtensions: [],
    touchedFileCategories: [],
    usage: emptyUsage(),
    metricAvailability: emptyAvailability(),
    warnings: [],
    schemaFingerprint: null,
    schemaFeatures: null,
    sourceConfidence: 'high',
    status: 'ok',
  };
  definePrivate(session, 'privateData', {
    sourceRoot,
    sourceFile,
    workingDirectory: null,
    branch: null,
    createdAtMs: null,
    updatedAtMs: null,
    activityTimestamps: [],
    turnIntervals: [],
    modelCounts: new Map(),
    toolStats: new Map(),
    fileExtCounts: new Map(),
    subagentEventsSkipped: 0,
    format: options.format || null,
  });
  return session;
}

export function setProject(session, options = {}) {
  const p = session.privateData;
  const cwd = typeof options.workingDirectory === 'string' && options.workingDirectory.trim() ? options.workingDirectory.trim() : null;
  if (cwd) {
    p.workingDirectory = cwd;
    const name = options.displayName || projectDisplayNameFromPath(cwd) || 'Workspace';
    session.project = {
      displayName: name,
      normalizedKey: projectNormalizedKey(cwd),
      attributionConfidence: options.attributionConfidence || 'high',
    };
    return;
  }
  if (options.folderless) {
    session.project = {
      displayName: options.displayName || 'Folderless',
      normalizedKey: 'folderless',
      attributionConfidence: options.attributionConfidence || 'medium',
    };
    return;
  }
  session.project = {
    displayName: options.displayName || 'Unknown workspace',
    normalizedKey: 'unattributed',
    attributionConfidence: options.attributionConfidence || 'low',
  };
}

export function addTimestamp(session, valueMs) {
  if (!Number.isFinite(valueMs)) return;
  const p = session.privateData;
  p.activityTimestamps.push(valueMs);
  if (p.createdAtMs === null || valueMs < p.createdAtMs) p.createdAtMs = valueMs;
  if (p.updatedAtMs === null || valueMs > p.updatedAtMs) p.updatedAtMs = valueMs;
}

export function addModel(session, model, count = 1) {
  if (typeof model !== 'string') return;
  const name = model.trim().slice(0, 120);
  if (!name) return;
  const map = session.privateData.modelCounts;
  map.set(name, (map.get(name) || 0) + count);
}

export function addTool(session, name, options = {}) {
  if (typeof name !== 'string') return;
  const clean = name.trim().slice(0, 120);
  if (!clean) return;
  const map = session.privateData.toolStats;
  if (!map.has(clean)) map.set(clean, { count: 0, success: 0, failure: 0 });
  const stat = map.get(clean);
  if (options.newCall !== false) stat.count += options.count ?? 1;
  if (options.success === true) stat.success += 1;
  if (options.success === false) stat.failure += 1;
}

export function addFileExtension(session, ext) {
  if (typeof ext !== 'string') return;
  const map = session.privateData.fileExtCounts;
  map.set(ext, (map.get(ext) || 0) + 1);
}

export function addFileFromCandidate(session, value) {
  const ext = extensionFromCandidate(value);
  if (ext) addFileExtension(session, ext);
}

export function addWarning(session, warning) {
  if (typeof warning === 'string' && warning && warning.length <= 200 && !session.warnings.includes(warning)) {
    session.warnings.push(warning);
  }
}

export function markStatus(session, status) {
  const rank = { ok: 0, partial: 1, unsupported: 2 };
  if ((rank[status] ?? 0) > (rank[session.status] ?? 0)) session.status = status;
}

export function finalizeSession(session, collector) {
  const p = session.privateData;
  const timestamps = p.activityTimestamps;
  if (timestamps.length && (p.createdAtMs === null || p.updatedAtMs === null)) {
    let min = Infinity;
    let max = -Infinity;
    for (const ts of timestamps) {
      if (!Number.isFinite(ts)) continue;
      if (ts < min) min = ts;
      if (ts > max) max = ts;
    }
    if (p.createdAtMs === null && min !== Infinity) p.createdAtMs = min;
    if (p.updatedAtMs === null && max !== -Infinity) p.updatedAtMs = max;
  }
  session.createdAt = toIso(p.createdAtMs);
  session.updatedAt = toIso(p.updatedAtMs);
  session.models = [...p.modelCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  session.tools = [...p.toolStats.entries()]
    .map(([name, stat]) => ({
      name,
      count: stat.count,
      success: stat.success > 0 ? stat.success : null,
      failure: stat.failure > 0 ? stat.failure : null,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const extEntries = [...p.fileExtCounts.entries()]
    .map(([extension, count]) => ({ extension, count }))
    .sort((a, b) => b.count - a.count || a.extension.localeCompare(b.extension));
  session.touchedFileExtensions = extEntries;
  const catMap = new Map();
  for (const { extension, count } of extEntries) {
    const category = categorizeExtension(extension);
    catMap.set(category, (catMap.get(category) || 0) + count);
  }
  session.touchedFileCategories = [...catMap.entries()]
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category));
  if (collector) {
    session.schemaFingerprint = collector.fingerprint();
    session.schemaFeatures = collector.features();
  }
  // Never expose private in-memory fields through spread/serialization.
  for (const key of ['sourceRoot', 'sourceFile', 'workingDirectory', 'branch']) delete session[key];
  return session;
}

export function publicSession(session) {
  return {
    schemaVersion: session.schemaVersion,
    parseVersion: session.parseVersion,
    source: session.source,
    sourceFingerprint: session.sourceFingerprint,
    fileFingerprint: session.fileFingerprint,
    sessionId: session.sessionId,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    project: { ...session.project },
    turns: session.turns.map((t) => ({ ...t, tools: [...(t.tools || [])] })),
    models: session.models.map((m) => ({ ...m })),
    tools: session.tools.map((t) => ({ ...t })),
    touchedFileExtensions: session.touchedFileExtensions.map((f) => ({ ...f })),
    touchedFileCategories: session.touchedFileCategories.map((f) => ({ ...f })),
    usage: { ...session.usage },
    metricAvailability: { ...session.metricAvailability },
    warnings: [...session.warnings],
    schemaFingerprint: session.schemaFingerprint,
    sourceConfidence: session.sourceConfidence,
    status: session.status,
  };
}

export function computeIntervals(timestampsMs, capMs = 10 * 60 * 1000) {
  const sorted = [...new Set(timestampsMs.filter(Number.isFinite))].sort((a, b) => a - b);
  if (sorted.length < 2) return [];
  const intervals = [];
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const a = sorted[i];
    const b = sorted[i + 1];
    const gap = b - a;
    if (gap <= 0) continue;
    intervals.push([a, a + Math.min(gap, capMs)]);
  }
  return intervals;
}

export function unionIntervalsMs(intervals) {
  if (!intervals.length) return 0;
  const sorted = intervals.map(([a, b]) => [a, b]).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  let total = 0;
  let [curStart, curEnd] = sorted[0];
  for (let i = 1; i < sorted.length; i += 1) {
    const [a, b] = sorted[i];
    if (a <= curEnd) {
      if (b > curEnd) curEnd = b;
    } else {
      total += curEnd - curStart;
      curStart = a;
      curEnd = b;
    }
  }
  total += curEnd - curStart;
  return total;
}

export function pathForDisplayIfSafe(p) {
  // Used only for private alias mapping decisions; never returns full path.
  return typeof p === 'string' && path.isAbsolute(p) ? projectDisplayNameFromPath(p) || 'Workspace' : p;
}
