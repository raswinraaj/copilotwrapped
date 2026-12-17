import path from 'node:path';
import { mergeSchemaFeatures, USAGE_FIELDS } from './schema.js';

function safeMessage(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180);
}

function relativeFile(rootPath, filePath) {
  if (typeof filePath !== 'string') return null;
  if (typeof rootPath === 'string' && rootPath) {
    try {
      const rel = path.relative(rootPath, filePath);
      if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return rel.split(path.sep).join('/');
    } catch { /* fall through */ }
  }
  return path.basename(filePath);
}

function summarizeNotes(notes) {
  const counts = new Map();
  for (const note of Array.isArray(notes) ? notes : []) {
    const code = typeof note?.code === 'string' ? note.code : 'note';
    counts.set(code, (counts.get(code) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([code, count]) => ({ code, count }));
}

function summarizeFailures(scan, source) {
  return (Array.isArray(scan?.failures) ? scan.failures : []).map((f) => ({
    source,
    format: f.format || 'unknown',
    code: f.code || 'E_UNKNOWN',
    file: relativeFile(f.rootPath, f.file),
    message: safeMessage(f.message),
  }));
}

function summarizeSchema(scan, sessions, source) {
  let schema = scan?.schema;
  if (!schema || !schema.fingerprint) {
    const successful = (Array.isArray(sessions) ? sessions : []).filter((s) => s.source === source && s.schemaFeatures);
    schema = mergeSchemaFeatures(successful.map((s) => s.schemaFeatures));
  }
  const features = schema.features || {};
  const counts = {};
  for (const [key, value] of Object.entries(features)) counts[key] = Array.isArray(value) ? value.length : 0;
  const perSession = new Map();
  for (const s of Array.isArray(sessions) ? sessions : []) {
    if (s.source !== source || !s.schemaFingerprint) continue;
    perSession.set(s.schemaFingerprint, (perSession.get(s.schemaFingerprint) || 0) + 1);
  }
  return {
    fingerprint: schema.fingerprint || null,
    counts,
    eventTypes: Array.isArray(features.eventTypes) ? features.eventTypes : [],
    mutationKinds: Array.isArray(features.mutationKinds) ? features.mutationKinds : [],
    responsePartKinds: Array.isArray(features.responsePartKinds) ? features.responsePartKinds : [],
    toolPartKinds: Array.isArray(features.toolPartKinds) ? features.toolPartKinds : [],
    sessionFingerprints: [...perSession.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([fingerprint, count]) => ({ fingerprint, count })),
  };
}

function summarizeOptionalMetadata(scan) {
  return (Array.isArray(scan?.optionalMetadata) ? scan.optionalMetadata : []).map((m) => ({
    key: m.key || 'unknown',
    rootPath: m.rootPath || null,
    scope: m.scope || null,
    present: Boolean(m.present),
    used: Boolean(m.used),
    reason: safeMessage(m.reason),
    sizeBytes: typeof m.sizeBytes === 'number' ? m.sizeBytes : null,
  }));
}

function summarizeScan(scan, source, allSessions) {
  const sessions = Array.isArray(scan?.sessions) ? scan.sessions : [];
  const formats = {};
  const statuses = { ok: 0, partial: 0, unsupported: 0 };
  const confidence = { high: 0, medium: 0, low: 0 };
  let withWarnings = 0;
  for (const session of sessions) {
    const format = session.privateData?.format || session.privateData?.candidateFormat || 'unknown';
    formats[format] = (formats[format] || 0) + 1;
    if (Object.prototype.hasOwnProperty.call(statuses, session.status)) statuses[session.status] += 1;
    if (Object.prototype.hasOwnProperty.call(confidence, session.sourceConfidence)) confidence[session.sourceConfidence] += 1;
    if (Array.isArray(session.warnings) && session.warnings.length > 0) withWarnings += 1;
  }
  return {
    source,
    roots: (Array.isArray(scan?.roots) ? scan.roots : []).map((r) => ({
      path: r.path,
      origin: r.origin || 'unknown',
      exists: Boolean(r.exists),
    })),
    filesSeen: Number.isFinite(scan?.filesSeen) ? scan.filesSeen : 0,
    workspaceDirs: Number.isFinite(scan?.workspaceDirs) ? scan.workspaceDirs : undefined,
    sessionsParsed: sessions.length,
    formats,
    statuses,
    sourceConfidence: confidence,
    sessionsWithWarnings: withWarnings,
    duplicates: Array.isArray(scan?.duplicates) ? scan.duplicates.length : 0,
    failures: summarizeFailures(scan, source),
    notes: summarizeNotes(scan?.notes),
    optionalMetadata: summarizeOptionalMetadata(scan),
    schema: summarizeSchema(scan, allSessions, source),
  };
}

function summarizeMetrics(aggregate) {
  const coverageMetrics = aggregate?.coverage?.metrics || {};
  const availability = aggregate?.metricAvailability || {};
  const usage = aggregate?.usage || {};
  const fields = {};
  for (const field of [...USAGE_FIELDS, 'requestCount']) {
    const cov = coverageMetrics[field] || {};
    fields[field] = {
      availability: availability[field] || cov.availability || 'unavailable',
      value: typeof usage[field] === 'number' && Number.isFinite(usage[field]) ? usage[field] : null,
      recordedBy: cov.recordedBy ?? null,
      partialBy: cov.partialBy ?? null,
      missingBy: cov.missingBy ?? null,
      sessions: cov.sessions ?? null,
      unit: cov.unit || null,
    };
  }
  return {
    overall: aggregate?.coverage?.overall || 'limited',
    showCoverageSlide: Boolean(aggregate?.coverage?.showSlide),
    fields,
    tokenSlideSupported: Boolean(aggregate?.tokenSlide?.supported),
    tokenFields: Array.isArray(aggregate?.tokenSlide?.fields) ? aggregate.tokenSlide.fields : [],
    costSupported: Boolean(aggregate?.tokenSlide?.costSupported),
    cost: aggregate?.cost
      ? {
          estimated: true,
          priceTableVersion: aggregate.cost.priceTableVersion,
          currency: aggregate.cost.currency,
          totalCost: aggregate.cost.totalCost,
        }
      : null,
  };
}

/**
 * Build a privacy-safe diagnostics report. It includes local discovery root
 * paths (explicitly requested by --diagnose), aggregate counts, formats,
 * parse failures, schema fingerprints and metric coverage. It never includes
 * prompts, responses, tool arguments/output, titles, session IDs, project
 * names or raw conversation content.
 */
export function buildDiagnostics(input = {}) {
  const cliScan = input.copilotCli || null;
  const vscodeScan = input.vscode || null;
  const sessions = Array.isArray(input.sessions)
    ? input.sessions
    : [...(cliScan?.sessions || []), ...(vscodeScan?.sessions || [])];
  const aggregate = input.aggregate || null;
  const report = {
    generatedAt: new Date().toISOString(),
    selection: {
      year: input.all ? 'all' : input.year ?? null,
      source: input.source || 'all',
    },
    totals: {
      sessions: sessions.length,
      copilotCli: cliScan?.sessions?.length ?? sessions.filter((s) => s.source === 'copilot-cli').length,
      vscode: vscodeScan?.sessions?.length ?? sessions.filter((s) => s.source === 'vscode').length,
    },
    sources: {
      copilotCli: summarizeScan(cliScan, 'copilot-cli', sessions),
      vscode: summarizeScan(vscodeScan, 'vscode', sessions),
    },
    metricCoverage: summarizeMetrics(aggregate),
    warnings: [...new Set(Array.isArray(aggregate?.coverage?.warnings) ? aggregate.coverage.warnings : [])].sort(),
    recommendation: null,
  };
  const schemas = [report.sources.copilotCli.schema, report.sources.vscode.schema].filter((s) => s.fingerprint);
  const hasDrift = sessions.some((s) => s.status !== 'ok') ||
    report.warnings.some((w) => /unknown|partial|missing|schema|drift|unsupported|invalid/.test(w));
  if (schemas.length > 0 && hasDrift) {
    report.recommendation = 'Some sessions were partial or had unknown schema entries. If a new Copilot or VS Code format is suspected, file an issue with the schema fingerprint(s) and aggregate counts above only — never attach raw session files, prompts, responses, paths or secrets.';
  } else if (sessions.length === 0) {
    report.recommendation = 'No sessions were discovered. Check the roots above; use --copilot-dir or --vscode-user-data for custom locations.';
  }
  return report;
}

function pushCounts(lines, label, counts) {
  const entries = Object.entries(counts).sort((a, b) => a[0].localeCompare(b[0]));
  if (entries.length === 0) {
    lines.push(`    ${label}: none`);
    return;
  }
  lines.push(`    ${label}: ${entries.map(([k, v]) => `${k}=${v}`).join(', ')}`);
}

function formatSourceLines(lines, title, scan) {
  lines.push(`${title}`);
  if (scan.roots.length === 0) {
    lines.push('  roots: none');
  } else {
    lines.push('  roots:');
    for (const root of scan.roots) {
      lines.push(`    - ${root.path} [origin=${root.origin}, exists=${root.exists ? 'yes' : 'no'}]`);
    }
  }
  lines.push(`  files seen: ${scan.filesSeen}`);
  if (scan.workspaceDirs !== undefined) lines.push(`  workspace storage dirs: ${scan.workspaceDirs}`);
  lines.push(`  sessions parsed: ${scan.sessionsParsed}; duplicates skipped: ${scan.duplicates}; sessions with warnings: ${scan.sessionsWithWarnings}`);
  pushCounts(lines, 'formats', scan.formats);
  pushCounts(lines, 'statuses', scan.statuses);
  pushCounts(lines, 'source confidence', scan.sourceConfidence);
  pushCounts(lines, 'notes', Object.fromEntries(scan.notes.map((n) => [n.code, n.count])));
  if (scan.optionalMetadata.length > 0) {
    lines.push('  optional SQLite metadata (never opened by discovery):');
    for (const meta of scan.optionalMetadata) {
      lines.push(`    - ${meta.key}${meta.scope ? ` [${meta.scope}]` : ''}: present=${meta.present ? 'yes' : 'no'}, used=${meta.used ? 'yes' : 'no'}${meta.sizeBytes !== null ? `, ${meta.sizeBytes} bytes` : ''}${meta.reason ? ` (${meta.reason})` : ''}`);
    }
  }
  lines.push(`  schema fingerprint: ${scan.schema.fingerprint || 'none (no parsed schema)'}`);
  if (scan.schema.fingerprint) {
    pushCounts(lines, 'schema feature counts', scan.schema.counts);
    if (scan.schema.eventTypes.length > 0) lines.push(`    event types: ${scan.schema.eventTypes.slice(0, 80).join(', ')}${scan.schema.eventTypes.length > 80 ? ', ...' : ''}`);
    if (scan.schema.mutationKinds.length > 0) lines.push(`    mutation kinds: ${scan.schema.mutationKinds.join(', ')}`);
    if (scan.schema.responsePartKinds.length > 0) lines.push(`    response part kinds: ${scan.schema.responsePartKinds.slice(0, 80).join(', ')}${scan.schema.responsePartKinds.length > 80 ? ', ...' : ''}`);
    if (scan.schema.toolPartKinds.length > 0) lines.push(`    tool part kinds: ${scan.schema.toolPartKinds.join(', ')}`);
  }
  if (scan.failures.length > 0) {
    lines.push(`  parse failures (${scan.failures.length}):`);
    for (const f of scan.failures.slice(0, 50)) {
      lines.push(`    - [${f.format}] ${f.file || '(unknown file)'}: ${f.code}${f.message ? ` — ${f.message}` : ''}`);
    }
    if (scan.failures.length > 50) lines.push(`    ... and ${scan.failures.length - 50} more`);
  } else {
    lines.push('  parse failures: none');
  }
}

export function formatDiagnostics(report) {
  const lines = [];
  lines.push('Copilot Wrapped diagnostics');
  lines.push('Local-only scan. Conversation content, prompts, responses, tool payloads, titles and session IDs are never printed.');
  lines.push(`Selection: period=${report.selection.year === 'all' || report.selection.year === null ? 'all time' : report.selection.year}; source=${report.selection.source}`);
  lines.push(`Sessions found: ${report.totals.sessions} (Copilot CLI=${report.totals.copilotCli}, VS Code=${report.totals.vscode})`);
  lines.push('');
  lines.push('DISCOVERY');
  formatSourceLines(lines, 'GitHub Copilot CLI', report.sources.copilotCli);
  lines.push('');
  formatSourceLines(lines, 'VS Code Copilot Chat', report.sources.vscode);
  lines.push('');
  lines.push('METRIC COVERAGE');
  lines.push(`  overall: ${report.metricCoverage.overall}; coverage slide shown: ${report.metricCoverage.showCoverageSlide ? 'yes' : 'no'}`);
  for (const [field, m] of Object.entries(report.metricCoverage.fields)) {
    lines.push(`  ${field}: availability=${m.availability}, value=${m.value === null ? 'not recorded' : m.value}, recordedBy=${m.recordedBy ?? 'n/a'}, partialBy=${m.partialBy ?? 'n/a'}, missingBy=${m.missingBy ?? 'n/a'}`);
  }
  lines.push(`  token slide supported: ${report.metricCoverage.tokenSlideSupported ? `yes (${report.metricCoverage.tokenFields.join(', ')})` : 'no'}; cost supported: ${report.metricCoverage.costSupported ? 'yes' : 'no'}`);
  if (report.metricCoverage.cost) {
    lines.push(`  cost estimate: ${report.metricCoverage.cost.totalCost} ${report.metricCoverage.cost.currency} (local price table ${report.metricCoverage.cost.priceTableVersion})`);
  }
  if (report.warnings.length > 0) {
    lines.push(`  aggregate warnings: ${report.warnings.join(', ')}`);
  }
  lines.push('');
  lines.push('SCHEMA DRIFT');
  if (report.recommendation) {
    lines.push(`  ${report.recommendation}`);
  } else {
    lines.push('  No schema drift warnings were detected in parsed sessions.');
  }
  lines.push('  When filing an issue, include only the schema fingerprint(s), formats and aggregate counts shown above — never raw session files or conversation content.');
  return `${lines.join('\n')}\n`;
}
