import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createSession,
  setProject,
  addTimestamp,
  addModel,
  addTool,
  addFileExtension,
  finalizeSession,
} from '../src/normalize.js';
import { aggregateSessions, derivePersonality } from '../src/aggregate.js';

const DAY_MS = 86_400_000;
// 2026-03-05T12:00:00Z — midday UTC keeps local-date assertions stable for
// every realistic UTC offset (local components mirrored in this file).
const BASE = Date.UTC(2026, 2, 5, 12, 0, 0);

function localDateKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function localMonthKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function localHour(ms) {
  return new Date(ms).getHours();
}
function localWeekdayIndex(ms) {
  return (new Date(ms).getDay() + 6) % 7;
}
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function turn(ts, role = 'user') {
  return { timestamp: new Date(ts).toISOString(), role };
}

let seq = 0;
function mkSession(opts = {}) {
  const {
    source = 'copilot-cli',
    cwd = 'C:/Code/project-alpha',
    timestamps = [],
    turns = [],
    models = [],
    tools = [],
    extensions = [],
    usage = null,
    metricAvailability = null,
    status = 'ok',
    sourceConfidence = 'high',
    warnings = [],
  } = opts;
  seq += 1;
  const sessionId = opts.sessionId || `agg-sess-${seq}`;
  const rootDir = source === 'vscode' ? 'C:/roots/vscode-user' : 'C:/roots/copilot';
  const session = createSession({
    source,
    sessionId,
    sourceRoot: rootDir,
    sourceFile: `${rootDir}/sessions/${sessionId}.jsonl`,
    format: source === 'vscode' ? 'json' : 'jsonl',
  });
  if (cwd !== null) setProject(session, { workingDirectory: cwd });
  for (const ts of timestamps) addTimestamp(session, ts);
  session.turns = turns.map((t) => (typeof t === 'string' ? { timestamp: t, role: 'user' } : { ...t }));
  for (const m of models) {
    if (typeof m === 'string') addModel(session, m);
    else addModel(session, m.name, m.count);
  }
  for (const t of tools) {
    // addTool increments count per call and success/failure by one per call,
    // mirroring how parsers record each tool event separately.
    const successCount = t.successCount || 0;
    const failureCount = t.failureCount || 0;
    for (let i = 0; i < t.count; i += 1) {
      const opts = {};
      if (i < successCount) opts.success = true;
      else if (i < successCount + failureCount) opts.success = false;
      addTool(session, t.name, opts);
    }
  }
  for (const ext of extensions) addFileExtension(session, ext);
  if (usage) session.usage = usage;
  if (metricAvailability) session.metricAvailability = metricAvailability;
  session.status = status;
  session.sourceConfidence = sourceConfidence;
  session.warnings = warnings;
  return finalizeSession(session);
}

function fullUsage({ input = null, output = null, cacheRead = null, cacheWrite = null, reasoning = null, requestCount = null } = {}) {
  return { input, output, cacheRead, cacheWrite, reasoning, requestCount };
}
function fullAvailability(av) {
  const base = { input: 'unavailable', output: 'unavailable', cacheRead: 'unavailable', cacheWrite: 'unavailable', reasoning: 'unavailable', requestCount: 'unavailable' };
  return { ...base, ...av };
}

// ---------------------------------------------------------------------------
// Totals and source split
// ---------------------------------------------------------------------------

test('totals count sessions, turns and roles with a per-source split', () => {
  const cli = mkSession({
    source: 'copilot-cli',
    timestamps: [BASE, BASE + 1000],
    turns: [turn(BASE, 'user'), turn(BASE + 1000, 'assistant')],
  });
  const vs = mkSession({
    source: 'vscode',
    timestamps: [BASE, BASE + 3000],
    turns: [turn(BASE, 'user'), turn(BASE + 2000, 'user'), turn(BASE + 3000, 'assistant')],
  });
  const agg = aggregateSessions([cli, vs], { year: 2026 });

  assert.equal(agg.totals.sessions, 2);
  assert.equal(agg.totals.turns, 5);
  assert.equal(agg.totals.userTurns, 3);
  assert.equal(agg.totals.assistantTurns, 2);
  assert.equal(agg.totals.sources.copilotCli.label, 'GitHub Copilot CLI');
  assert.equal(agg.totals.sources.vscode.label, 'VS Code Copilot Chat');
  assert.equal(agg.totals.sources.copilotCli.sessions, 1);
  assert.equal(agg.totals.sources.copilotCli.turns, 2);
  assert.equal(agg.totals.sources.vscode.sessions, 1);
  assert.equal(agg.totals.sources.vscode.turns, 3);
});

test('turn role falls back to the category field', () => {
  const s = mkSession({
    timestamps: [BASE],
    turns: [{ timestamp: new Date(BASE).toISOString(), category: 'assistant' }],
  });
  const agg = aggregateSessions([s], { year: 2026 });
  assert.equal(agg.totals.assistantTurns, 1);
  assert.equal(agg.totals.userTurns, 0);
});

// ---------------------------------------------------------------------------
// Filtering: year, all, source
// ---------------------------------------------------------------------------

test('year filter excludes other years and undated sessions', () => {
  const old = mkSession({ timestamps: [Date.UTC(2025, 5, 1, 12)], turns: [turn(Date.UTC(2025, 5, 1, 12))] });
  const current = mkSession({ timestamps: [BASE], turns: [turn(BASE)] });
  const undated = mkSession({ timestamps: [], turns: [] });
  const agg = aggregateSessions([old, current, undated], { year: 2026 });

  assert.equal(agg.totals.sessions, 1);
  assert.equal(agg.coverage.filters.yearExcluded, 1);
  assert.equal(agg.coverage.filters.undatedExcluded, 1);
  assert.equal(agg.coverage.filters.source, 'all');
  assert.equal(agg.coverage.filters.year, 2026);
});

test('all:true includes every year and undated sessions', () => {
  const old = mkSession({ timestamps: [Date.UTC(2025, 5, 1, 12)], turns: [turn(Date.UTC(2025, 5, 1, 12))] });
  const current = mkSession({ timestamps: [BASE], turns: [turn(BASE)] });
  const undated = mkSession({ timestamps: [], turns: [] });
  const agg = aggregateSessions([old, current, undated], { all: true });

  assert.equal(agg.totals.sessions, 3);
  assert.equal(agg.coverage.filters.year, 'all');
  assert.equal(agg.coverage.filters.yearExcluded, 0);
  assert.equal(agg.coverage.filters.undatedExcluded, 0);
});

test('source filter accepts cli and the copilot-cli alias, and rejects unknown sources', () => {
  const cli = mkSession({ source: 'copilot-cli', timestamps: [BASE], turns: [turn(BASE)] });
  const vs = mkSession({ source: 'vscode', timestamps: [BASE], turns: [turn(BASE)] });

  const viaCli = aggregateSessions([cli, vs], { year: 2026, source: 'cli' });
  assert.equal(viaCli.totals.sessions, 1);
  assert.equal(viaCli.totals.sources.copilotCli.sessions, 1);
  assert.equal(viaCli.coverage.filters.sourceExcluded, 1);

  const viaAlias = aggregateSessions([cli, vs], { year: 2026, source: 'copilot-cli' });
  assert.equal(viaAlias.totals.sessions, 1);

  const viaVscode = aggregateSessions([cli, vs], { year: 2026, source: 'vscode' });
  assert.equal(viaVscode.totals.sources.vscode.sessions, 1);
  assert.equal(viaVscode.coverage.filters.sourceExcluded, 1);

  assert.throws(() => aggregateSessions([], { source: 'cloud' }), /Unsupported source filter/);
});

test('year outside 2000..2100 throws', () => {
  assert.throws(() => aggregateSessions([], { year: 1999 }), /Year must be an integer between 2000 and 2100/);
  assert.throws(() => aggregateSessions([], { year: 2101 }), /Year must be an integer between 2000 and 2100/);
});

// ---------------------------------------------------------------------------
// Activity: days, streaks, hours, weekdays, estimated time
// ---------------------------------------------------------------------------

test('active days, daily and monthly maps use local date keys', () => {
  const s = mkSession({
    timestamps: [BASE, BASE + DAY_MS],
    turns: [turn(BASE, 'user'), turn(BASE + DAY_MS, 'assistant')],
  });
  const agg = aggregateSessions([s], { year: 2026 });

  assert.equal(agg.activity.activeDays, 2);
  assert.equal(agg.activity.daily.length, 2);
  assert.deepEqual(
    agg.activity.daily.map((d) => d.date),
    [localDateKey(BASE), localDateKey(BASE + DAY_MS)],
  );
  assert.deepEqual(agg.activity.daily.map((d) => d.turns), [1, 1]);
  assert.equal(agg.activity.monthly.length, 1);
  assert.equal(agg.activity.monthly[0].month, localMonthKey(BASE));
  assert.equal(agg.activity.monthly[0].turns, 2);
  assert.equal(agg.activity.range.start, localDateKey(BASE));
  assert.equal(agg.activity.range.end, localDateKey(BASE + DAY_MS));
});

test('longest streak counts consecutive active days and resets on gaps', () => {
  const streaky = mkSession({
    timestamps: [BASE, BASE + DAY_MS, BASE + 2 * DAY_MS],
    turns: [turn(BASE), turn(BASE + DAY_MS), turn(BASE + 2 * DAY_MS)],
  });
  const agg = aggregateSessions([streaky], { year: 2026 });
  assert.equal(agg.activity.longestStreak.days, 3);
  assert.equal(agg.activity.longestStreak.start, localDateKey(BASE));
  assert.equal(agg.activity.longestStreak.end, localDateKey(BASE + 2 * DAY_MS));

  const gapped = mkSession({
    timestamps: [BASE, BASE + DAY_MS, BASE + 3 * DAY_MS],
    turns: [],
  });
  const agg2 = aggregateSessions([gapped], { year: 2026 });
  assert.equal(agg2.activity.longestStreak.days, 2);
  assert.equal(agg2.activity.longestStreak.start, localDateKey(BASE));
  assert.equal(agg2.activity.longestStreak.end, localDateKey(BASE + DAY_MS));
});

test('prime hour is the local hour with the most turns; ties prefer the earlier hour', () => {
  const h1 = Date.UTC(2026, 2, 5, 8, 0, 0);
  const h2 = Date.UTC(2026, 2, 5, 9, 0, 0);
  const s = mkSession({
    timestamps: [h1, h2, h2],
    turns: [turn(h1, 'user'), turn(h2, 'user'), turn(h2 + 1000, 'assistant')],
  });
  const agg = aggregateSessions([s], { year: 2026 });
  assert.equal(agg.activity.primeHour.hour, localHour(h2));
  assert.equal(agg.activity.primeHour.turns, 2);
  assert.equal(agg.activity.hours[localHour(h1)], 1);

  const tie = mkSession({
    timestamps: [h1, h2],
    turns: [turn(h1, 'user'), turn(h2, 'user')],
  });
  const aggTie = aggregateSessions([tie], { year: 2026 });
  assert.equal(aggTie.activity.primeHour.hour, Math.min(localHour(h1), localHour(h2)));
});

test('busiest day tie prefers the earlier date', () => {
  const d1 = Date.UTC(2026, 2, 5, 12, 0, 0);
  const d2 = Date.UTC(2026, 2, 6, 12, 0, 0);
  const s = mkSession({
    timestamps: [d1, d2],
    turns: [turn(d1, 'user'), turn(d2, 'user')],
  });
  const agg = aggregateSessions([s], { year: 2026 });
  assert.deepEqual(agg.activity.busiestDay, { date: localDateKey(d1), turns: 1 });
});

test('busiest weekday uses Monday-first indexing', () => {
  const s = mkSession({
    timestamps: [BASE],
    turns: [turn(BASE, 'user'), turn(BASE + 1000, 'user')],
  });
  const agg = aggregateSessions([s], { year: 2026 });
  const expectedIndex = localWeekdayIndex(BASE);
  assert.equal(agg.activity.busiestWeekday.weekday, WEEKDAYS[expectedIndex]);
  assert.equal(agg.activity.busiestWeekday.index, expectedIndex);
  assert.equal(agg.activity.busiestWeekday.turns, 2);
  assert.equal(agg.activity.weekdays.length, 7);
});

test('estimated active time unions intervals and caps idle gaps at 10 minutes', () => {
  const t0 = Date.UTC(2026, 2, 5, 6, 0, 0);
  const s = mkSession({
    timestamps: [t0, t0 + 5 * 60_000, t0 + 45 * 60_000],
    turns: [],
  });
  const agg = aggregateSessions([s], { year: 2026 });

  assert.equal(agg.activity.idleGapCapMs, 600_000);
  assert.equal(agg.activity.activeTimeIsEstimate, true);
  // [t0, t0+5m] plus the 40-minute gap capped to 10 minutes -> [t0+5m, t0+15m]
  assert.equal(agg.activity.estimatedActiveMs, 15 * 60_000);
});

test('a single timestamp contributes no active time', () => {
  const s = mkSession({ timestamps: [BASE], turns: [] });
  const agg = aggregateSessions([s], { year: 2026 });
  assert.equal(agg.activity.estimatedActiveMs, 0);
});

test('longest session tracks duration while the marathon session tracks turns', () => {
  const long = mkSession({
    timestamps: [BASE, BASE + 60_000],
    turns: [turn(BASE, 'user'), turn(BASE + 60_000, 'assistant')],
  });
  const busy = mkSession({
    timestamps: [BASE, BASE + 10_000],
    turns: [turn(BASE, 'user'), turn(BASE + 2000, 'user'), turn(BASE + 4000, 'assistant'), turn(BASE + 6000, 'user'), turn(BASE + 8000, 'assistant')],
  });
  const agg = aggregateSessions([long, busy], { year: 2026 });

  assert.equal(agg.activity.longestSession.durationMs, 60_000);
  assert.equal(agg.activity.longestSession.turns, 2);
  assert.equal(agg.activity.marathonSession.turns, 5);
  assert.equal(agg.activity.marathonSession.durationMs, 10_000);
  // Session records are aggregate-only: no session identifiers leak.
  assert.ok(!('sessionId' in agg.activity.longestSession));
  assert.ok(!('sessionId' in agg.activity.marathonSession));
});

// ---------------------------------------------------------------------------
// Projects, models, tools, files
// ---------------------------------------------------------------------------

test('projects sort by session count then turns and expose no paths', () => {
  const a1 = mkSession({ cwd: 'C:/Code/alpha', timestamps: [BASE], turns: [turn(BASE)] });
  const a2 = mkSession({ cwd: 'C:/Code/alpha', timestamps: [BASE + 1000], turns: [turn(BASE + 1000)] });
  const b1 = mkSession({ cwd: 'C:/Code/beta-project', timestamps: [BASE + 2000], turns: [turn(BASE + 2000), turn(BASE + 3000)] });
  const agg = aggregateSessions([a1, a2, b1], { year: 2026 });

  assert.equal(agg.projects.length, 2);
  assert.equal(agg.projects[0].displayName, 'alpha');
  assert.equal(agg.projects[0].sessions, 2);
  assert.equal(agg.projects[0].turns, 2);
  assert.equal(agg.projects[1].displayName, 'beta-project');
  assert.equal(agg.projects[1].sessions, 1);
  assert.ok(agg.projects[0].normalizedKey.startsWith('p_'));
  assert.ok(!JSON.stringify(agg.projects).includes('C:/Code'));
});

test('models aggregate turns across sessions and sort by turns', () => {
  const s1 = mkSession({ timestamps: [BASE], turns: [turn(BASE)], models: ['gpt-5-codex'] });
  const s2 = mkSession({ timestamps: [BASE + 1000], turns: [turn(BASE + 1000)], models: [{ name: 'gpt-5-codex', count: 2 }, { name: 'claude-sonnet-4.5', count: 5 }] });
  const agg = aggregateSessions([s1, s2], { year: 2026 });

  assert.equal(agg.models[0].name, 'claude-sonnet-4.5');
  assert.equal(agg.models[0].turns, 5);
  assert.equal(agg.models[1].name, 'gpt-5-codex');
  assert.equal(agg.models[1].turns, 3);
  assert.equal(agg.models[1].sessions, 2);
});

test('tools sort by count and only report success/failure when recorded', () => {
  const s = mkSession({
    timestamps: [BASE],
    turns: [turn(BASE)],
    tools: [
      { name: 'runCommand', count: 5, successCount: 5 },
      { name: 'readFile', count: 2 },
      { name: 'bash', count: 3, failureCount: 3 },
    ],
  });
  const agg = aggregateSessions([s], { year: 2026 });

  assert.equal(agg.tools[0].name, 'runCommand');
  assert.equal(agg.tools[0].count, 5);
  assert.equal(agg.tools[0].success, 5);
  assert.equal(agg.tools[0].failure, null);
  const readFile = agg.tools.find((t) => t.name === 'readFile');
  assert.equal(readFile.count, 2);
  assert.equal(readFile.success, null);
  assert.equal(readFile.failure, null);
  const bash = agg.tools.find((t) => t.name === 'bash');
  assert.equal(bash.failure, 3);
  assert.equal(bash.success, null);
});

test('file extensions aggregate and categories are derived when parsers omit them', () => {
  const s = mkSession({
    timestamps: [BASE],
    turns: [turn(BASE)],
    extensions: ['.ts', '.ts', '.py', '.md'],
  });
  const agg = aggregateSessions([s], { year: 2026 });

  assert.equal(agg.files.extensions[0].extension, '.ts');
  assert.equal(agg.files.extensions[0].count, 2);
  assert.ok(agg.files.categories.length > 0);
  const totalCats = agg.files.categories.reduce((acc, c) => acc + c.count, 0);
  assert.equal(totalCats, 4);
});

// ---------------------------------------------------------------------------
// Usage, metric availability and the token slide
// ---------------------------------------------------------------------------

test('usage sums only trustworthy counters and reports honest availability', () => {
  const a = mkSession({
    timestamps: [BASE],
    turns: [turn(BASE)],
    usage: fullUsage({ input: 100, output: 50, requestCount: 2 }),
    metricAvailability: fullAvailability({ input: 'available', output: 'available', requestCount: 'available' }),
  });
  const b = mkSession({
    timestamps: [BASE + 1000],
    turns: [turn(BASE + 1000)],
    usage: fullUsage({ input: 200 }),
    metricAvailability: fullAvailability({ input: 'partial', requestCount: 'available' }),
  });
  const agg = aggregateSessions([a, b], { year: 2026 });

  assert.equal(agg.usage.input, 300);
  assert.equal(agg.metricAvailability.input, 'partial'); // one contributor flagged partial
  assert.equal(agg.usage.output, 50);
  assert.equal(agg.metricAvailability.output, 'partial'); // one contributor missing
  assert.equal(agg.usage.cacheRead, null);
  assert.equal(agg.metricAvailability.cacheRead, 'unavailable');
  assert.equal(agg.usage.requestCount, 2);
  assert.equal(agg.metricAvailability.requestCount, 'partial');

  assert.deepEqual(agg.coverage.metrics.input, {
    availability: 'partial',
    recordedBy: 2,
    partialBy: 1,
    missingBy: 0,
    sessions: 2,
    unit: 'tokens',
  });
  assert.deepEqual(agg.coverage.metrics.requestCount, {
    availability: 'partial',
    recordedBy: 1,
    partialBy: 0,
    missingBy: 1,
    sessions: 2,
    unit: 'requests',
  });
});

test('token slide is supported only when trustworthy counters exist', () => {
  const withUsage = mkSession({
    timestamps: [BASE],
    turns: [turn(BASE)],
    usage: fullUsage({ input: 10, output: 5 }),
    metricAvailability: fullAvailability({ input: 'available', output: 'available' }),
  });
  const agg = aggregateSessions([withUsage], { year: 2026 });
  assert.equal(agg.tokenSlide.supported, true);
  assert.deepEqual(agg.tokenSlide.fields, ['input', 'output']);
  assert.equal(typeof agg.tokenSlide.costSupported, 'boolean');

  const withoutUsage = mkSession({ timestamps: [BASE], turns: [turn(BASE)] });
  const agg2 = aggregateSessions([withoutUsage], { year: 2026 });
  assert.equal(agg2.tokenSlide.supported, false);
  assert.deepEqual(agg2.tokenSlide.fields, []);
  assert.equal(agg2.usage.input, null);
  assert.equal(agg2.metricAvailability.input, 'unavailable');
});

// ---------------------------------------------------------------------------
// Personality
// ---------------------------------------------------------------------------

test('personality is deterministic for identical aggregates', () => {
  const sessions = [
    mkSession({ source: 'copilot-cli', timestamps: [BASE], turns: [turn(BASE)], models: ['gpt-5'], tools: [{ name: 'readFile', count: 1, success: true }] }),
    mkSession({ source: 'vscode', timestamps: [BASE + DAY_MS], turns: [turn(BASE + DAY_MS)], models: ['gpt-4.1'] }),
  ];
  const agg1 = aggregateSessions(sessions, { year: 2026, generatedAt: '2026-12-16T00:00:00.000Z' });
  const agg2 = aggregateSessions(sessions, { year: 2026, generatedAt: '2026-12-16T00:00:00.000Z' });
  assert.deepEqual(agg1.personality, agg2.personality);
  assert.ok(agg1.personality.title.length > 0);
  assert.ok(Array.isArray(agg1.personality.traits));
});

test('empty aggregates yield the Fresh Start personality', () => {
  const agg = aggregateSessions([], { year: 2026 });
  assert.equal(agg.personality.title, 'Fresh Start');
  assert.deepEqual(agg.personality.traits, ['Awaiting local session data']);
  assert.equal(agg.totals.sessions, 0);
});

test('personality source label follows the turn share', () => {
  const cliTurns = [];
  for (let i = 0; i < 7; i += 1) cliTurns.push(mkSession({ source: 'copilot-cli', timestamps: [BASE + i * 1000], turns: [turn(BASE + i * 1000)] }));
  const vsTurns = [mkSession({ source: 'vscode', timestamps: [BASE + 9000], turns: [turn(BASE + 9000)] })];
  const cliHeavy = aggregateSessions([...cliTurns, ...vsTurns], { year: 2026 });
  assert.equal(cliHeavy.personality.labels.source, 'Terminal Native');

  const vsHeavy = aggregateSessions([
    cliTurns[0],
    mkSession({ source: 'vscode', timestamps: [BASE + 10_000], turns: [turn(BASE + 10_000)] }),
    mkSession({ source: 'vscode', timestamps: [BASE + 11_000], turns: [turn(BASE + 11_000)] }),
    mkSession({ source: 'vscode', timestamps: [BASE + 12_000], turns: [turn(BASE + 12_000)] }),
  ], { year: 2026 });
  assert.equal(vsHeavy.personality.labels.source, 'Editor Insider');

  const mixed = aggregateSessions(
    [
      mkSession({ source: 'copilot-cli', timestamps: [BASE], turns: [turn(BASE), turn(BASE + 100)] }),
      mkSession({ source: 'vscode', timestamps: [BASE + 200], turns: [turn(BASE + 200), turn(BASE + 300)] }),
    ],
    { year: 2026 },
  );
  assert.equal(mixed.personality.labels.source, 'Hybrid Operator');
});

test('derivePersonality stays independent of raw content inputs', () => {
  const baseInput = {
    totals: { sessions: 3, turns: 10, sources: { copilotCli: { turns: 10 }, vscode: { turns: 0 } } },
    activity: { primeHour: { hour: 9 }, longestStreak: { days: 2 }, estimatedActiveMs: 600_000 },
    tools: [{ name: 'readFile' }],
    projects: [{ displayName: 'alpha' }],
    sources: { copilotCli: { turns: 10 }, vscode: { turns: 0 } },
  };
  const p1 = derivePersonality(baseInput);
  const p2 = derivePersonality(JSON.parse(JSON.stringify(baseInput)));
  assert.deepEqual(p1, p2);
  assert.equal(p1.labels.source, 'Terminal Native');
});

// ---------------------------------------------------------------------------
// Coverage and status accounting
// ---------------------------------------------------------------------------

test('coverage is limited for empty input and hides the slide', () => {
  const agg = aggregateSessions([], { year: 2026 });
  assert.equal(agg.coverage.overall, 'limited');
  assert.equal(agg.coverage.showSlide, false);
  assert.equal(agg.totals.sessions, 0);
});

test('coverage is complete only with clean sessions and full metric availability', () => {
  const clean = mkSession({
    timestamps: [BASE],
    turns: [turn(BASE)],
    usage: fullUsage({ input: 10, output: 20, cacheRead: 1, cacheWrite: 2, reasoning: 3, requestCount: 1 }),
    metricAvailability: fullAvailability({ input: 'available', output: 'available', cacheRead: 'available', cacheWrite: 'available', reasoning: 'available', requestCount: 'available' }),
    status: 'ok',
    sourceConfidence: 'high',
    warnings: [],
  });
  const agg = aggregateSessions([clean], { year: 2026 });
  assert.equal(agg.coverage.overall, 'complete');
  assert.equal(agg.coverage.showSlide, false);
  assert.equal(agg.coverage.sessionsWithWarnings, 0);
  assert.equal(agg.coverage.statuses.ok, 1);
  assert.equal(agg.coverage.sourceConfidence.high, 1);
});

test('warnings and partial statuses downgrade coverage and show the slide', () => {
  const warned = mkSession({
    timestamps: [BASE],
    turns: [turn(BASE)],
    status: 'partial',
    sourceConfidence: 'medium',
    warnings: ['truncated final line'],
  });
  const agg = aggregateSessions([warned], { year: 2026 });
  assert.equal(agg.coverage.overall, 'partial');
  assert.equal(agg.coverage.showSlide, true);
  assert.equal(agg.coverage.sessionsWithWarnings, 1);
  assert.deepEqual(agg.coverage.warnings, ['truncated final line']);
  assert.equal(agg.coverage.statuses.partial, 1);
  assert.equal(agg.coverage.sourceConfidence.medium, 1);
});

test('unknown session status is accounted as partial', () => {
  const weird = mkSession({ timestamps: [BASE], turns: [turn(BASE)], status: 'weird-status' });
  const agg = aggregateSessions([weird], { year: 2026 });
  assert.equal(agg.coverage.statuses.partial, 1);
  assert.equal(agg.coverage.statuses.ok, 0);
});
// ---------------------------------------------------------------------------
// Story metrics: origin, growth, model journey, focus
// ---------------------------------------------------------------------------

function pairTurns(startMs, userCount, assistantCount) {
  const out = [];
  for (let i = 0; i < userCount; i += 1) out.push(turn(startMs + i * 1000, 'user'));
  for (let i = 0; i < assistantCount; i += 1) out.push(turn(startMs + (userCount + i) * 1000, 'assistant'));
  return out;
}

test('origin reports the earliest dated session with only recorded fields', () => {
  const early = mkSession({ source: 'vscode', cwd: 'C:/Code/first-proj', timestamps: [BASE], turns: [turn(BASE)], models: [{ name: 'model-a', count: 1 }] });
  const later = mkSession({ timestamps: [BASE + 5 * DAY_MS], turns: [turn(BASE + 5 * DAY_MS)] });
  const agg = aggregateSessions([later, early], { year: 2026, generatedAt: new Date(BASE + 10 * DAY_MS).toISOString() });
  assert.equal(agg.origin.date, localDateKey(BASE));
  assert.equal(agg.origin.source, 'vscode');
  assert.equal(agg.origin.sourceLabel, 'VS Code Copilot Chat');
  assert.equal(agg.origin.projectDisplayName, 'first-proj');
  assert.deepEqual(agg.origin.models, ['model-a']);
  assert.equal(agg.origin.daysSince, 10);
  assert.equal(agg.origin.daysSinceRef, 'generated');

  const bare = mkSession({ cwd: null, timestamps: [BASE], turns: [turn(BASE)] });
  const bareAgg = aggregateSessions([bare], { year: 2026, generatedAt: new Date(BASE).toISOString() });
  assert.equal(bareAgg.origin.projectDisplayName, undefined, 'unattributed project must be omitted');
  assert.equal(bareAgg.origin.models, undefined, 'unrecorded models must be omitted');
  assert.equal(bareAgg.origin.daysSince, 0);

  assert.equal(aggregateSessions([], { year: 2026 }).origin, null);
});

test('growth compares the first active month with the peak month and gates on two months', () => {
  const m1 = Date.UTC(2026, 0, 10, 12);
  const m2 = Date.UTC(2026, 3, 10, 12);
  const a = mkSession({ timestamps: [m1], turns: pairTurns(m1, 1, 1) });
  const b = mkSession({ timestamps: [m2], turns: pairTurns(m2, 10, 15) });
  const agg = aggregateSessions([a, b], { year: 2026 });
  assert.equal(agg.growth.firstMonth, localMonthKey(m1));
  assert.equal(agg.growth.firstTurns, 2);
  assert.equal(agg.growth.peakMonth, localMonthKey(m2));
  assert.equal(agg.growth.peakTurns, 25);
  assert.equal(agg.growth.multiple, 13);
  assert.equal(agg.growth.activeMonths, 2);

  const small = aggregateSessions([a, mkSession({ timestamps: [m2], turns: pairTurns(m2, 2, 1) })], { year: 2026 });
  assert.equal(small.growth.multiple, 1.5, 'multiples under 10 keep one decimal');

  assert.equal(aggregateSessions([b], { year: 2026 }).growth, null, 'single month is not growth');
  const declining = aggregateSessions([mkSession({ timestamps: [m1], turns: pairTurns(m1, 5, 5) }), a], { year: 2026 });
  assert.equal(declining.growth, null, 'peak in the first month is not growth');
});

test('model journey tracks first/last seen and the leading model per quarter', () => {
  const q1 = Date.UTC(2026, 1, 10, 12);
  const q2 = Date.UTC(2026, 4, 10, 12);
  const sessions = [
    mkSession({ timestamps: [q1], turns: [turn(q1)], models: [{ name: 'beta', count: 3 }, { name: 'alpha', count: 3 }] }),
    mkSession({ timestamps: [q2], turns: [turn(q2)], models: [{ name: 'alpha', count: 1 }, { name: 'gamma', count: 5 }] }),
  ];
  const mj = aggregateSessions(sessions, { year: 2026 }).modelJourney;
  assert.equal(mj.totalModels, 3);
  const alpha = mj.models.find((m) => m.name === 'alpha');
  assert.equal(alpha.firstSeen, localDateKey(q1));
  assert.equal(alpha.lastSeen, localDateKey(q2));
  assert.equal(alpha.turns, 4);
  assert.deepEqual(mj.quarters.map((q) => [q.model, q.turns]), [['alpha', 3], ['gamma', 5]], 'ties break alphabetically');
  assert.equal(mj.quarters[0].share, 0.5);

  assert.equal(aggregateSessions([mkSession({ timestamps: [q1], turns: [turn(q1)] })], { year: 2026 }).modelJourney, null);
});

test('model journey caps the lineup at six models by turns', () => {
  const models = Array.from({ length: 8 }, (_, i) => ({ name: `m${i}`, count: i + 1 }));
  const mj = aggregateSessions([mkSession({ timestamps: [BASE], turns: [turn(BASE)], models })], { year: 2026 }).modelJourney;
  assert.equal(mj.models.length, 6);
  assert.ok(!mj.models.some((m) => m.name === 'm0' || m.name === 'm1'));
});

test('focus counts attributed projects per day and ignores folderless/unattributed chats', () => {
  const d2 = BASE + DAY_MS;
  const sessions = [
    mkSession({ cwd: 'C:/Code/p1', timestamps: [BASE], turns: [turn(BASE)] }),
    mkSession({ cwd: 'C:/Code/p2', timestamps: [BASE + 1000], turns: [turn(BASE + 1000)] }),
    mkSession({ cwd: null, timestamps: [BASE + 2000], turns: [turn(BASE + 2000)] }),
    mkSession({ cwd: 'C:/Code/p1', timestamps: [d2], turns: [turn(d2)] }),
  ];
  const f = aggregateSessions(sessions, { year: 2026 }).focus;
  assert.equal(f.distinctProjects, 2);
  assert.equal(f.activeDays, 2);
  assert.equal(f.avgProjectsPerDay, 1.5);
  assert.deepEqual(f.mostSwitchedDay, { date: localDateKey(BASE), projects: 2 });
  assert.equal(f.singleProjectDays, 1);
  assert.equal(f.singleProjectShare, 50);
  assert.equal(f.style, 'balanced');

  const onlyUnattributed = aggregateSessions([mkSession({ cwd: null, timestamps: [BASE], turns: [turn(BASE)] })], { year: 2026 });
  assert.equal(onlyUnattributed.focus, null);
});
