import { sha256Hex, stableStringify } from './io.js';

export const SCHEMA_VERSION = 1;
export const PARSE_VERSION = 1;
export const USAGE_FIELDS = ['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning'];

export function toMs(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return null;
    // Accept Unix seconds as well as JavaScript epoch milliseconds.
    const ms = value < 1e11 ? value * 1000 : value;
    // Reject obviously invalid calendar ranges (before 2000 or after 2100).
    if (ms < Date.UTC(2000, 0, 1) || ms > Date.UTC(2100, 0, 1)) return null;
    return Math.round(ms);
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    if (!Number.isFinite(parsed)) return null;
    if (parsed < Date.UTC(2000, 0, 1) || parsed > Date.UTC(2100, 0, 1)) return null;
    return parsed;
  }
  return null;
}

export function toIso(ms) {
  return ms === null || ms === undefined ? null : new Date(ms).toISOString();
}

export function finiteNonNegative(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

export function createSchemaCollector() {
  const sets = {
    eventTypes: new Set(),
    fields: new Set(),
    mutationKinds: new Set(),
    responsePartKinds: new Set(),
    toolPartKinds: new Set(),
  };
  const cleanKey = (key) => String(key).slice(0, 128);
  // Never recurse into fields that can contain conversation or tool payload
  // keys; only their presence at the parent level is part of the fingerprint.
  const sensitiveKeys = new Set([
    'content', 'text', 'arguments', 'args', 'result', 'results', 'error', 'errors',
    'message', 'messages', 'prompt', 'response', 'output', 'input', 'reasoningText',
    'reasoningOpaque', 'encryptedContent', 'toolSpecificData', 'variableData',
    'contentReferences', 'codeCitations', 'requestMessages', 'responseMarkdownInfo',
    'initialLocation', 'workspace', 'folder', 'cwd', 'workingDirectory', 'path',
    'uri', 'filePath', 'fsPath', 'secrets', 'env', 'environment', 'headers', 'token',
  ]);
  const addFields = (obj, depth = 0, prefix = '') => {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj) || depth > 3) return;
    let count = 0;
    for (const key of Object.keys(obj)) {
      if (count >= 300) break;
      count += 1;
      const k = cleanKey(key);
      sets.fields.add(prefix ? `${prefix}.${k}` : k);
      if (!sensitiveKeys.has(key) && depth < 2 && obj[key] && typeof obj[key] === 'object' && !Array.isArray(obj[key])) {
        addFields(obj[key], depth + 1, prefix ? `${prefix}.${k}` : k);
      }
    }
  };
  return {
    addEventType: (value) => { if (typeof value === 'string' && value) sets.eventTypes.add(cleanKey(value)); },
    addFields,
    addMutationKind: (value) => { if (Number.isFinite(value)) sets.mutationKinds.add(String(value)); else if (typeof value === 'string') sets.mutationKinds.add(cleanKey(value)); },
    addResponsePartKind: (value) => { if (typeof value === 'string' && value) sets.responsePartKinds.add(cleanKey(value)); },
    addToolPartKind: (value) => { if (typeof value === 'string' && value) sets.toolPartKinds.add(cleanKey(value)); },
    addFeature: (key, value) => {
      if (typeof key === 'string' && typeof value === 'string' && value) sets[cleanKey(key)]?.add(cleanKey(value));
    },
    features: () => {
      const out = {};
      for (const [key, set] of Object.entries(sets)) out[key] = [...set].sort();
      return out;
    },
    fingerprint: () => {
      const features = {};
      for (const [key, set] of Object.entries(sets)) features[key] = [...set].sort();
      return `sha256:${sha256Hex(stableStringify(features))}`;
    },
  };
}

export function mergeSchemaFeatures(list) {
  const sets = {
    eventTypes: new Set(),
    fields: new Set(),
    mutationKinds: new Set(),
    responsePartKinds: new Set(),
    toolPartKinds: new Set(),
  };
  for (const features of list) {
    if (!features) continue;
    for (const key of Object.keys(sets)) {
      if (Array.isArray(features[key])) for (const v of features[key]) sets[key].add(v);
    }
  }
  const out = {};
  for (const [key, set] of Object.entries(sets)) out[key] = [...set].sort();
  return { features: out, fingerprint: `sha256:${sha256Hex(stableStringify(out))}` };
}

export function emptyUsage() {
  return { input: null, output: null, cacheRead: null, cacheWrite: null, reasoning: null, requestCount: null };
}

export function emptyAvailability() {
  return {
    input: 'unavailable',
    output: 'unavailable',
    cacheRead: 'unavailable',
    cacheWrite: 'unavailable',
    reasoning: 'unavailable',
    requestCount: 'unavailable',
  };
}

export function extensionFromCandidate(value) {
  if (typeof value !== 'string') return null;
  let s = value.trim();
  if (!s || s.length > 4096) return null;
  if (/^(data|blob|base64):/i.test(s)) return null;
  s = s.replace(/[?#].*$/, '');
  if (s.startsWith('file://')) {
    try {
      const u = new URL(s);
      s = decodeURIComponent(u.pathname);
    } catch {
      return null;
    }
  } else {
    try { s = decodeURIComponent(s); } catch { /* keep raw */ }
  }
  s = s.replace(/\\/g, '/').replace(/\/+$/, '');
  const base = s.slice(s.lastIndexOf('/') + 1);
  if (!base || base.length > 255) return null;
  const idx = base.lastIndexOf('.');
  if (idx <= 0 || idx === base.length - 1) return '(none)';
  const ext = base.slice(idx).toLowerCase();
  if (!/^\.[a-z0-9][a-z0-9+_-]{0,15}$/.test(ext)) return null;
  return ext;
}

export function extractUriCandidate(value, depth = 0) {
  if (depth > 3) return null;
  if (typeof value === 'string') return value.length <= 4096 ? value : null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  for (const key of ['fsPath', 'path', 'uri', 'fileName', 'filePath', 'file', 'resource', 'newUri', 'oldUri', 'external']) {
    if (Object.prototype.hasOwnProperty.call(value, key)) {
      const found = extractUriCandidate(value[key], depth + 1);
      if (found) return found;
    }
  }
  return null;
}

export function categorizeExtension(ext) {
  const e = String(ext || '').toLowerCase();
  if (e === '(none)' || !e) return 'no extension';
  const groups = {
    code: ['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.py', '.java', '.cs', '.cpp', '.cc', '.c', '.h', '.hpp', '.go', '.rs', '.rb', '.php', '.swift', '.kt', '.kts', '.scala', '.sh', '.bash', '.zsh', '.ps1', '.lua', '.r', '.dart', '.vue', '.svelte'],
    styles: ['.css', '.scss', '.sass', '.less', '.styl'],
    markup: ['.html', '.htm', '.xml', '.md', '.mdx', '.txt', '.rst', '.adoc'],
    data: ['.json', '.jsonl', '.yaml', '.yml', '.toml', '.ini', '.csv', '.tsv', '.sql', '.graphql', '.gql'],
    config: ['.env', '.config', '.conf', '.properties', '.gitignore', '.editorconfig', '.dockerfile'],
    notebooks: ['.ipynb'],
    docs: ['.pdf', '.docx', '.doc', '.pptx', '.xlsx', '.odt'],
    images: ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico', '.bmp'],
    archives: ['.zip', '.tar', '.gz', '.tgz', '.7z', '.rar'],
  };
  for (const [category, exts] of Object.entries(groups)) {
    if (exts.includes(e)) return category;
  }
  return 'other';
}

export function metricFromCounts(count, numericCount) {
  if (!count || numericCount === 0) return 'unavailable';
  return numericCount === count ? 'available' : 'partial';
}
