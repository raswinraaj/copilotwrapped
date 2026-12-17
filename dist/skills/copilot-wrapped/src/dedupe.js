/**
 * Strong-identity deduplication helpers. Sessions from different adapters
 * (copilot-cli vs vscode) are never merged: the key always includes source.
 */
export function sessionIdentityKey(session) {
  if (!session || typeof session !== 'object' || !session.source) return null;
  if (session.sessionId) {
    return `${session.source}::src:${session.sourceFingerprint || 'unknown'}::sid:${session.sessionId}`;
  }
  if (session.fileFingerprint) {
    return `${session.source}::src:${session.sourceFingerprint || 'unknown'}::file:${session.fileFingerprint}`;
  }
  return null;
}

function formatPreference(session) {
  const p = session?.privateData || {};
  if (p.replayFormat === 'object-mutation-log' || p.candidateFormat === 'jsonl') return 0;
  return 1;
}

/**
 * Dedupe normalized sessions by strong identity. When both a replayed JSONL
 * and a legacy JSON snapshot exist for the same source root + session ID, the
 * successfully replayed JSONL wins; otherwise the earliest input is kept.
 */
export function dedupeSessions(sessions) {
  const groups = new Map();
  const passthrough = [];
  for (let index = 0; index < sessions.length; index += 1) {
    const session = sessions[index];
    const key = sessionIdentityKey(session);
    if (!key) {
      passthrough.push({ session, index });
      continue;
    }
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ session, index });
  }
  const kept = [];
  const duplicates = [];
  for (const items of groups.values()) {
    items.sort((a, b) => formatPreference(a.session) - formatPreference(b.session) || a.index - b.index);
    kept.push(items[0]);
    for (let i = 1; i < items.length; i += 1) {
      duplicates.push({ key: sessionIdentityKey(items[i].session), keptIndex: items[0].index, droppedIndex: items[i].index });
    }
  }
  for (const item of passthrough) kept.push(item);
  kept.sort((a, b) => a.index - b.index);
  return { sessions: kept.map((k) => k.session), duplicates };
}
