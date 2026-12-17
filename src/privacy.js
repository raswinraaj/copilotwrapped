export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Escape a JSON string for embedding inside an HTML <script> element. This
 * prevents </script> breakout and JS line-terminator surprises while keeping
 * the payload valid JSON for JSON.parse/document.getElementById textContent.
 */
export function escapeScriptJson(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function deepCloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function aliasLabel(index) {
  let n = index;
  let label = '';
  do {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return label;
}

/**
 * Deterministically map every project to "Project A", "Project B", ... and
 * replace its normalized key with a non-identifying alias key. Aliases are
 * assigned by sorted normalized key so the mapping is stable for a given set
 * of projects across the summary, records, JSON and share card.
 */
export function applyPrivateAliases(aggregate) {
  const clone = deepCloneJson(aggregate);
  const projects = Array.isArray(clone.projects) ? clone.projects : [];
  const sortedKeys = [...new Set(projects.map((p) => String(p.normalizedKey ?? 'unattributed')))]
    .sort((a, b) => a.localeCompare(b));
  const map = new Map();
  sortedKeys.forEach((key, index) => {
    const letter = aliasLabel(index);
    map.set(key, { displayName: `Project ${letter}`, normalizedKey: `private-${letter.toLowerCase()}` });
  });
  const remap = (obj) => {
    if (!obj || typeof obj !== 'object') return;
    const key = obj.normalizedKey ?? obj.projectKey;
    if (typeof key === 'string' && map.has(key)) {
      const alias = map.get(key);
      if (Object.prototype.hasOwnProperty.call(obj, 'normalizedKey')) obj.normalizedKey = alias.normalizedKey;
      if (Object.prototype.hasOwnProperty.call(obj, 'projectKey')) obj.projectKey = alias.normalizedKey;
      if (Object.prototype.hasOwnProperty.call(obj, 'displayName')) obj.displayName = alias.displayName;
      if (Object.prototype.hasOwnProperty.call(obj, 'projectDisplayName')) obj.projectDisplayName = alias.displayName;
    }
  };
  for (const p of projects) remap(p);
  const visit = (node, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 8) return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item, depth + 1);
      return;
    }
    if (Object.prototype.hasOwnProperty.call(node, 'normalizedKey') || Object.prototype.hasOwnProperty.call(node, 'projectKey')) {
      remap(node);
    }
    for (const key of Object.keys(node)) {
      if (['projects', 'normalizedKey', 'projectKey', 'displayName', 'projectDisplayName'].includes(key)) continue;
      visit(node[key], depth + 1);
    }
  };
  visit(clone);
  clone.privacyPrivate = true;
  return clone;
}

/**
 * Scan public output for a list of known sensitive sentinel strings. Returns
 * matches only; callers should never print matched content to end users.
 */
export function findLeaks(text, markers) {
  const hits = [];
  for (const marker of markers || []) {
    if (typeof marker === 'string' && marker.length >= 3 && text.includes(marker)) hits.push(marker);
  }
  return hits;
}
