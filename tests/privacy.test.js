import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createSession,
  setProject,
  addTimestamp,
  addModel,
  finalizeSession,
} from '../src/normalize.js';
import { aggregateSessions } from '../src/aggregate.js';
import { escapeHtml, escapeScriptJson, deepCloneJson, applyPrivateAliases, findLeaks } from '../src/privacy.js';
import { renderStory } from '../src/story.js';
import { SECRET_PROMPT, SECRET_RESPONSE, SECRET_TOOL_ARG, SECRET_PATH } from './fixtures/builders.js';

const DAY_MS = 86_400_000;
const BASE = Date.UTC(2026, 2, 5, 12, 0, 0);

let seq = 0;
function mkSession(opts = {}) {
  const {
    source = 'copilot-cli',
    cwd = 'C:/Code/project-alpha',
    timestamps = [],
    turns = [],
    models = [],
  } = opts;
  seq += 1;
  const sessionId = `priv-sess-${seq}`;
  const rootDir = source === 'vscode' ? 'C:/roots/vscode-user' : 'C:/roots/copilot';
  const session = createSession({
    source,
    sessionId,
    sourceRoot: rootDir,
    sourceFile: `${rootDir}/sessions/${sessionId}.jsonl`,
    format: 'json',
  });
  setProject(session, { workingDirectory: cwd });
  for (const ts of timestamps) addTimestamp(session, ts);
  session.turns = turns.map((t) => ({ ...t }));
  for (const m of models) addModel(session, m);
  return finalizeSession(session);
}

const SENTINELS = [SECRET_PROMPT, SECRET_RESPONSE, SECRET_TOOL_ARG, SECRET_PATH, 'fixture-user'];

// ---------------------------------------------------------------------------
// escapeHtml
// ---------------------------------------------------------------------------

test('escapeHtml handles nullish and scalar values', () => {
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(undefined), '');
  assert.equal(escapeHtml(''), '');
  assert.equal(escapeHtml(42), '42');
  assert.equal(escapeHtml(false), 'false');
});

test('escapeHtml escapes all five HTML metacharacters', () => {
  assert.equal(escapeHtml('<script>alert("x") & \'y\'</script>'), '&lt;script&gt;alert(&quot;x&quot;) &amp; &#39;y&#39;&lt;/script&gt;');
  assert.equal(escapeHtml('plain text 1/2'), 'plain text 1/2');
});

// ---------------------------------------------------------------------------
// escapeScriptJson
// ---------------------------------------------------------------------------

test('escapeScriptJson prevents </script> breakout', () => {
  const payload = '</script><script>alert(1)</script>';
  const escaped = escapeScriptJson(payload);
  assert.equal(escaped.includes('</script'), false);
  assert.equal(escaped.includes('<script'), false);
  assert.equal(JSON.parse(escaped), payload);
});

test('escapeScriptJson round-trips nested structures', () => {
  const value = { a: [1, 'two', null, true], b: { c: 'x & y > z < w' }, quote: 'say "hi"' };
  const escaped = escapeScriptJson(value);
  assert.deepEqual(JSON.parse(escaped), value);
  assert.equal(escaped.includes('&'), false);
});

test('escapeScriptJson escapes JS line separators inside strings', () => {
  const value = { note: `line\u2028sep\u2029para` };
  const escaped = escapeScriptJson(value);
  assert.equal(escaped.includes('\u2028'), false);
  assert.equal(escaped.includes('\u2029'), false);
  assert.deepEqual(JSON.parse(escaped), value);
});

test('escapeScriptJson omits undefined object properties like JSON.stringify', () => {
  assert.equal(escapeScriptJson({ keep: 1, drop: undefined }), '{"keep":1}');
});

// ---------------------------------------------------------------------------
// deepCloneJson
// ---------------------------------------------------------------------------

test('deepCloneJson produces a deeply independent copy', () => {
  const original = { a: { b: [1, 2, { c: 'x' }] }, d: 'y' };
  const clone = deepCloneJson(original);
  assert.deepEqual(clone, original);
  clone.a.b[2].c = 'changed';
  clone.d = 'changed';
  assert.equal(original.a.b[2].c, 'x');
  assert.equal(original.d, 'y');
});

test('deepCloneJson drops undefined and functions like JSON', () => {
  const clone = deepCloneJson({ a: 1, b: undefined, c: () => 1 });
  assert.deepEqual(clone, { a: 1 });
});

// ---------------------------------------------------------------------------
// applyPrivateAliases
// ---------------------------------------------------------------------------

function rawAggregate(projects) {
  return {
    schemaVersion: 3,
    projects,
    sessionRecords: projects.map((p) => ({
      source: 'copilot-cli',
      projectKey: p.normalizedKey,
      projectDisplayName: p.displayName,
      turns: p.turns,
    })),
    topProject: projects[0] || null,
    coverage: { filters: { source: 'all' } },
  };
}

test('applyPrivateAliases maps projects to deterministic Project A/B/C labels', () => {
  const agg = rawAggregate([
    { normalizedKey: 'p_ccc', displayName: 'secret-project-gamma', sessions: 3, turns: 9 },
    { normalizedKey: 'p_aaa', displayName: 'secret-project-alpha', sessions: 2, turns: 5 },
    { normalizedKey: 'p_bbb', displayName: 'secret-project-beta', sessions: 1, turns: 2 },
  ]);
  const out = applyPrivateAliases(agg);

  assert.equal(out.privacyPrivate, true);
  // Sorted by normalized key: p_aaa -> A, p_bbb -> B, p_ccc -> C
  const byKey = new Map(out.projects.map((p) => [p.normalizedKey, p.displayName]));
  assert.equal(byKey.get('private-a'), 'Project A');
  assert.equal(byKey.get('private-b'), 'Project B');
  assert.equal(byKey.get('private-c'), 'Project C');

  for (const rec of out.sessionRecords) {
    assert.match(rec.projectKey, /^private-[a-z]+$/);
    assert.match(rec.projectDisplayName, /^Project [A-Z]+$/);
  }
  assert.equal(out.topProject.displayName, 'Project C');
  assert.equal(out.topProject.normalizedKey, 'private-c');

  const text = JSON.stringify(out);
  for (const name of ['secret-project-alpha', 'secret-project-beta', 'secret-project-gamma', 'p_aaa', 'p_bbb', 'p_ccc']) {
    assert.equal(text.includes(name), false, `leaked ${name}`);
  }
});

test('applyPrivateAliases does not mutate the input aggregate', () => {
  const agg = rawAggregate([
    { normalizedKey: 'p_aaa', displayName: 'secret-project-alpha', sessions: 1, turns: 1 },
  ]);
  const before = JSON.stringify(agg);
  const out = applyPrivateAliases(agg);
  assert.equal(JSON.stringify(agg), before);
  assert.equal(agg.projects[0].displayName, 'secret-project-alpha');
  assert.equal(out.projects[0].displayName, 'Project A');
  assert.notEqual(out, agg);
});

test('applyPrivateAliases is deterministic across input orderings', () => {
  const p1 = [
    { normalizedKey: 'p_111', displayName: 'one', sessions: 1, turns: 1 },
    { normalizedKey: 'p_222', displayName: 'two', sessions: 1, turns: 1 },
    { normalizedKey: 'p_333', displayName: 'three', sessions: 1, turns: 1 },
  ];
  const a = applyPrivateAliases(rawAggregate(p1));
  const b = applyPrivateAliases(rawAggregate([...p1].reverse()));
  const aliasMap = (out) => Object.fromEntries(out.projects.map((p) => [p.normalizedKey, p.displayName]).sort());
  assert.deepEqual(aliasMap(a), aliasMap(b));
  assert.deepEqual(aliasMap(a), { 'private-a': 'Project A', 'private-b': 'Project B', 'private-c': 'Project C' });
  // Calling twice on the same input yields identical output.
  assert.deepEqual(applyPrivateAliases(rawAggregate(p1)), a);
});

test('applyPrivateAliases continues with alphabetical labels past 26 projects', () => {
  const projects = [];
  for (let i = 0; i < 28; i += 1) {
    projects.push({ normalizedKey: `p_${String(i).padStart(3, '0')}`, displayName: `secret-${i}`, sessions: 1, turns: 1 });
  }
  const out = applyPrivateAliases(rawAggregate(projects));
  const map = Object.fromEntries(out.projects.map((p) => [p.normalizedKey, p.displayName]));
  assert.equal(map['private-a'], 'Project A');
  assert.equal(map['private-z'], 'Project Z');
  assert.equal(map['private-aa'], 'Project AA');
  assert.equal(map['private-ab'], 'Project AB');
  const text = JSON.stringify(out);
  for (let i = 0; i < 28; i += 1) {
    assert.equal(text.includes(`secret-${i}"`), false, `leaked secret-${i}`);
  }
});

test('applyPrivateAliases handles aggregates with zero projects', () => {
  const out = applyPrivateAliases({ schemaVersion: 3, projects: [], sessionRecords: [], topProject: null });
  assert.equal(out.privacyPrivate, true);
  assert.deepEqual(out.projects, []);
  assert.equal(out.topProject, null);
});

test('applyPrivateAliases over a real aggregate hides every project identity', () => {
  const sessions = [
    mkSession({
      timestamps: [BASE],
      turns: [{ timestamp: new Date(BASE).toISOString(), role: 'user' }],
      models: ['gpt-5-codex'],
      cwd: 'C:/Code/secret-project-alpha',
    }),
    mkSession({
      source: 'vscode',
      timestamps: [BASE + DAY_MS],
      turns: [{ timestamp: new Date(BASE + DAY_MS).toISOString(), role: 'user' }],
      models: ['gpt-4.1'],
      cwd: 'C:/Code/secret-project-beta',
    }),
    mkSession({
      timestamps: [BASE + 2 * DAY_MS],
      turns: [{ timestamp: new Date(BASE + 2 * DAY_MS).toISOString(), role: 'user' }],
      models: ['gpt-5-codex'],
      cwd: 'C:/Code/secret-project-alpha',
    }),
  ];
  const agg = aggregateSessions(sessions, { year: 2026, privacyPrivate: true });
  const out = applyPrivateAliases(agg);
  assert.equal(out.privacyPrivate, true);
  for (const p of out.projects) {
    assert.match(p.displayName, /^Project [A-Z]+$/);
    assert.match(p.normalizedKey, /^private-[a-z]+$/);
  }
  // topProject mirrors the aliased projects[0] entry.
  assert.ok(out.topProject);
  assert.match(out.topProject.displayName, /^Project [A-Z]+$/);
  assert.match(out.topProject.normalizedKey, /^private-[a-z]+$/);
  const text = JSON.stringify(out);
  for (const name of ['secret-project-alpha', 'secret-project-beta', 'C:/Code', 'C:\\\\Code']) {
    assert.equal(text.includes(name), false, `leaked ${name}`);
  }
});

// ---------------------------------------------------------------------------
// findLeaks
// ---------------------------------------------------------------------------

test('findLeaks returns only matched markers of length >= 3', () => {
  const text = 'alpha FIXTURE-SECRET-PROMPT-9f3k omega';
  const markers = ['FIXTURE-SECRET-PROMPT-9f3k', 'NOT-PRESENT', 'ab', '', null, 7, 'omega'];
  assert.deepEqual(findLeaks(text, markers), ['FIXTURE-SECRET-PROMPT-9f3k', 'omega']);
  assert.deepEqual(findLeaks('clean text', markers), []);
  assert.deepEqual(findLeaks(text, undefined), []);
  assert.deepEqual(findLeaks(text, []), []);
});

test('findLeaks requires a string haystack match to be exact case-sensitive', () => {
  assert.deepEqual(findLeaks('Secret Token Here', ['secret token']), []);
  assert.deepEqual(findLeaks('Secret Token Here', ['Secret Token']), ['Secret Token']);
});

// ---------------------------------------------------------------------------
// Secret-leak integration: raw fixture prose never reaches public output
// ---------------------------------------------------------------------------

function fixturesWithSecrets() {
  return [
    mkSession({
      timestamps: [BASE, BASE + 5000],
      turns: [
        { timestamp: new Date(BASE).toISOString(), role: 'user', text: SECRET_PROMPT },
        { timestamp: new Date(BASE + 5000).toISOString(), role: 'assistant', text: SECRET_RESPONSE },
      ],
      models: ['gpt-5-codex'],
      cwd: SECRET_PATH,
    }),
    mkSession({
      source: 'vscode',
      timestamps: [BASE + DAY_MS],
      turns: [{ timestamp: new Date(BASE + DAY_MS).toISOString(), role: 'user', text: SECRET_TOOL_ARG }],
      models: ['gpt-4.1'],
      cwd: SECRET_PATH,
    }),
  ];
}

test('public aggregate JSON contains no prompt, response, tool argument or secret path', () => {
  const agg = aggregateSessions(fixturesWithSecrets(), { year: 2026 });
  const text = JSON.stringify(agg);
  assert.deepEqual(findLeaks(text, SENTINELS), []);
  assert.equal(agg.totals.sessions, 2);
});

test('private aggregate JSON and renderStory HTML contain no sentinels', () => {
  const agg = aggregateSessions(fixturesWithSecrets(), { year: 2026 });
  const priv = applyPrivateAliases(agg);
  assert.deepEqual(findLeaks(JSON.stringify(priv), SENTINELS), []);

  const html = renderStory(priv);
  assert.equal(typeof html, 'string');
  assert.ok(html.length > 1000);
  assert.deepEqual(findLeaks(html, SENTINELS), []);
  assert.equal(html.includes('secret-project'), false);
});

// ---------------------------------------------------------------------------
// Synthetic demo marking
// ---------------------------------------------------------------------------

test('aggregateSessions marks synthetic data explicitly and defaults to non-synthetic', () => {
  const real = aggregateSessions(fixturesWithSecrets(), { year: 2026 });
  assert.equal(real.synthetic, false);
  assert.equal(real.syntheticLabel, null);

  const demo = aggregateSessions(fixturesWithSecrets(), { year: 2026, synthetic: true });
  assert.equal(demo.synthetic, true);
  assert.equal(typeof demo.syntheticLabel, 'string');
  assert.match(demo.syntheticLabel.toLowerCase(), /synthetic/);
});
