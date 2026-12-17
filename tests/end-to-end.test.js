// End-to-end tests for the copilot-wrapped CLI.
//
// These exercise runCli(argv, deps) as a whole: argument parsing, discovery
// against hermetic temp roots, aggregation, privacy aliasing, ledger sync,
// diagnostics, story rendering and every documented exit code. No real user
// data is touched: every scan runs against mkTmp() dirs or the synthetic
// demo dataset.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { runCli, HELP_TEXT, VERSION } from '../src/cli.js';
import {
  mkTmp,
  rmTmp,
  hermeticEnv,
  cliSession,
  evLines,
  writeFixture,
  vscodeRootFixture,
  SECRET_PROMPT,
  SECRET_RESPONSE,
  SECRET_TOOL_ARG,
  SECRET_PATH,
} from './fixtures/builders.js';

const SECRET_MARKERS = [SECRET_PROMPT, SECRET_RESPONSE, SECRET_TOOL_ARG, SECRET_PATH];

/** Collect everything runCli writes through deps.stdout / deps.stderr. */
async function run(argv, deps = {}) {
  const outChunks = [];
  const errChunks = [];
  const code = await runCli(argv, {
    stdout: { write: (text) => { outChunks.push(String(text)); } },
    stderr: { write: (text) => { errChunks.push(String(text)); } },
    ...deps,
  });
  return { code, out: outChunks.join(''), err: errChunks.join('') };
}

/** Write one complete CLI session fixture; returns the --copilot-dir root. */
function writeCliFixture(tmp, sessionOpts = {}) {
  const cliRoot = path.join(tmp, 'copilot-home');
  const events = cliSession({
    usageRecords: [
      { inputTokens: 1200, outputTokens: 340, cacheReadTokens: 500, cacheWriteTokens: 120, reasoningTokens: 60 },
    ],
    ...sessionOpts,
  });
  writeFixture(cliRoot, 'session-state/sess-complete-001/events.jsonl', evLines(events));
  return cliRoot;
}

/** Assert no fabricated conversation content or secret path appears in text. */
function assertNoSecrets(text, label) {
  for (const marker of SECRET_MARKERS) {
    assert.ok(!text.includes(marker), `${label} leaked secret marker ${marker.slice(0, 32)}...`);
  }
  assert.ok(!text.includes('FIXTURE-SECRET'), `${label} leaked a FIXTURE-SECRET marker`);
}

/** Assert the story HTML carries no external network references. */
function assertNoExternalReferences(html, label) {
  const patterns = [
    /src\s*=\s*["']?(?:https?:)?\/\//i,
    /href\s*=\s*["']?(?:https?:)?\/\//i,
    /url\(\s*["']?(?:https?:)?\/\//i,
    /@import\s+(?:https?:)?\/\//i,
  ];
  for (const pattern of patterns) {
    assert.ok(!pattern.test(html), `${label} contains an external network reference`);
  }
}

// ---------------------------------------------------------------------------
// 1. Demo story: self-contained HTML, restrictive CSP, clearly synthetic.
// ---------------------------------------------------------------------------

test('--demo --no-open --out writes a self-contained, CSP-locked synthetic story', async () => {
  const tmp = mkTmp('cw-e2e-demo-');
  try {
    const outFile = path.join(tmp, 'story.html');
    const { code, out } = await run(['--demo', '--no-open', '--out', outFile]);
    assert.equal(code, 0);
    assert.ok(fs.existsSync(outFile), 'story file was not written');
    const html = fs.readFileSync(outFile, 'utf8');

    assert.match(html, /<meta http-equiv="Content-Security-Policy" content="[^"]*default-src 'none'/);
    assertNoExternalReferences(html, 'demo story HTML');
    assert.ok(html.includes('Synthetic demo'), 'story is not marked synthetic');
    assert.ok(html.includes('Synthetic demo data — not real activity'), 'synthetic label missing from story');

    assert.ok(out.includes(`Wrote ${outFile}`), 'stdout did not report the written file');
    assert.match(out, /\d+ sessions? · \d+ turns? · \d+ active days?/);
    assert.ok(out.includes('Synthetic demo data — not your usage.'), 'stdout lacked the synthetic notice');
  } finally {
    rmTmp(tmp);
  }
});

// ---------------------------------------------------------------------------
// 2. Demo JSON aggregate shape.
// ---------------------------------------------------------------------------

test('--demo --json prints a synthetic aggregate with totals, personality and coverage', async () => {
  const { code, out } = await run(['--demo', '--json']);
  assert.equal(code, 0);
  const agg = JSON.parse(out);

  assert.equal(agg.synthetic, true);
  assert.equal(agg.year, 2026);
  assert.equal(typeof agg.syntheticLabel, 'string');
  assert.equal(agg.totals.sessions, 20);
  assert.ok(agg.totals.turns > 0);
  assert.ok(agg.totals.sources.copilotCli.sessions > 0);
  assert.ok(agg.totals.sources.vscode.sessions > 0);

  assert.ok(agg.personality, 'personality missing');
  assert.equal(typeof agg.personality.title, 'string');
  assert.ok(agg.personality.title.length > 0);
  assert.ok(Array.isArray(agg.personality.traits));

  assert.ok(agg.coverage, 'coverage missing');
  assert.ok(['limited', 'partial', 'complete'].includes(agg.coverage.overall));
  assert.ok(Array.isArray(agg.projects) && agg.projects.length >= 4);
});

// ---------------------------------------------------------------------------
// 3. Demo + private: every project aliased, original names absent.
// ---------------------------------------------------------------------------

test('--demo --private --json aliases every demo project', async () => {
  const { code, out } = await run(['--demo', '--private', '--json']);
  assert.equal(code, 0);
  const agg = JSON.parse(out);

  assert.equal(agg.privacyPrivate, true);
  assert.ok(agg.projects.length >= 4);
  for (const project of agg.projects) {
    assert.match(project.displayName, /^Project [A-Z]+$/);
    assert.match(project.normalizedKey, /^private-[a-z]+$/);
  }
  for (const name of ['demo-workspace', 'analytics-kit', 'design-system', 'docs-site']) {
    assert.ok(!out.includes(name), `demo project name leaked into private output: ${name}`);
  }
});

// ---------------------------------------------------------------------------
// 4. Invalid input: unknown flags and bad years exit 2 with a usage hint.
// ---------------------------------------------------------------------------

test('unknown flags exit 2 with a usage hint on stderr', async () => {
  const { code, out, err } = await run(['--definitely-not-a-flag']);
  assert.equal(code, 2);
  assert.equal(out, '');
  assert.ok(err.includes('Unknown option: --definitely-not-a-flag'));
  assert.ok(err.includes('--help'), 'usage hint missing from stderr');
});

test('--year 1999 exits 2 with a clear invalid-year error', async () => {
  const { code, out, err } = await run(['--year', '1999', '--demo']);
  assert.equal(code, 2);
  assert.equal(out, '');
  assert.ok(err.includes('Invalid year "1999"'));
  assert.ok(err.includes('expected YYYY between 2000 and 2100'));
  assert.ok(err.includes('--help'));
});

// ---------------------------------------------------------------------------
// 5. --help and --version.
// ---------------------------------------------------------------------------

test('--help and --version exit 0 with the expected text', async () => {
  const help = await run(['--help']);
  assert.equal(help.code, 0);
  assert.equal(help.out, HELP_TEXT);
  assert.ok(help.out.includes('copilot-wrapped'));

  const version = await run(['--version']);
  assert.equal(version.code, 0);
  assert.equal(version.out, `${VERSION}\n`);
  assert.match(version.out.trim(), /^\d+\.\d+\.\d+/);
});

// ---------------------------------------------------------------------------
// 6. --sync --demo: ledger sync skipped with a clear reason.
// ---------------------------------------------------------------------------

test('--sync --demo skips the ledger with reason "demo" and exit 0', async () => {
  const tmp = mkTmp('cw-e2e-syncdemo-');
  try {
    const { code, out } = await run(['--sync', '--demo'], { env: hermeticEnv(tmp) });
    assert.equal(code, 0);
    const summary = JSON.parse(out);
    assert.equal(summary.ok, true);
    assert.equal(summary.skipped, true);
    assert.equal(summary.synced, false);
    assert.equal(summary.reason, 'demo');
    assert.equal(summary.added, 0);
    assert.deepEqual(summary.warnings, ['demo_not_synced']);
    // The demo skip must not create any ledger state at all.
    assert.ok(!fs.existsSync(path.join(tmp, 'ledger', 'ledger.json')), 'demo sync wrote a ledger file');
  } finally {
    rmTmp(tmp);
  }
});

// ---------------------------------------------------------------------------
// 7. --sync + --no-ledger is a parse-time conflict.
// ---------------------------------------------------------------------------

test('--sync together with --no-ledger exits 2 as a usage conflict', async () => {
  const { code, out, err } = await run(['--sync', '--no-ledger']);
  assert.equal(code, 2);
  assert.equal(out, '');
  assert.ok(err.includes('--sync needs the ledger; drop --no-ledger.'));
});

// ---------------------------------------------------------------------------
// 8. Empty hermetic environment: no crash, exit 1, actionable guidance.
// ---------------------------------------------------------------------------

test('empty hermetic environment exits 1 with helpful guidance and no crash', async () => {
  const tmp = mkTmp('cw-e2e-empty-');
  try {
    const env = hermeticEnv(tmp);
    const { code, out, err } = await run([], { env, homeDir: path.join(tmp, 'home') });
    assert.equal(code, 1);
    assert.equal(out, '', 'nothing should be written to stdout in the empty HTML path');
    assert.ok(err.includes('No local GitHub Copilot CLI or VS Code Copilot sessions were found.'));
    assert.ok(err.includes('Looked in:'));
    assert.ok(err.includes('(not found)'), 'missing roots should be flagged as not found');
    assert.ok(err.includes('--demo'), 'guidance should suggest --demo');
    assert.ok(err.includes('--copilot-dir'), 'guidance should mention --copilot-dir');
    assert.ok(err.includes('Run --diagnose for details.'));
    assert.ok(!err.includes('Unexpected error'));
  } finally {
    rmTmp(tmp);
  }
});

// ---------------------------------------------------------------------------
// 9. --diagnose: roots, counts, schema fingerprints, no conversation content.
// ---------------------------------------------------------------------------

test('--diagnose --json reports roots, counts and schema fingerprints without content', async () => {
  const tmp = mkTmp('cw-e2e-diag-');
  try {
    const cliRoot = writeCliFixture(tmp);
    const env = hermeticEnv(tmp);
    const { code, out, err } = await run(
      ['--diagnose', '--json', '--copilot-dir', cliRoot, '--year', '2026'],
      { env, homeDir: path.join(tmp, 'home') },
    );
    assert.equal(code, 0);
    const report = JSON.parse(out);

    const cli = report.sources.copilotCli;
    assert.ok(Array.isArray(cli.roots) && cli.roots.length >= 1);
    assert.ok(cli.roots.some((r) => r.path === cliRoot && r.exists === true), 'fixture root missing from report');
    assert.ok(cli.filesSeen >= 1);
    assert.equal(cli.sessionsParsed, 1);
    assert.match(cli.schema.fingerprint, /^sha256:[0-9a-f]{64}$/);
    assert.equal(report.totals.copilotCli, 1);
    assert.equal(report.totals.vscode, 0);

    assertNoSecrets(out, 'diagnose --json stdout');
    assertNoSecrets(err, 'diagnose --json stderr');
  } finally {
    rmTmp(tmp);
  }
});

test('--diagnose in text mode exits 0 and prints the schema fingerprint', async () => {
  const tmp = mkTmp('cw-e2e-diagtext-');
  try {
    const cliRoot = writeCliFixture(tmp);
    const env = hermeticEnv(tmp);
    const { code, out, err } = await run(
      ['--diagnose', '--copilot-dir', cliRoot, '--year', '2026'],
      { env, homeDir: path.join(tmp, 'home') },
    );
    assert.equal(code, 0);
    assert.ok(out.includes('Copilot Wrapped diagnostics'));
    assert.match(out, /schema fingerprint: sha256:[0-9a-f]{64}/);
    assert.ok(out.includes(cliRoot), 'text report should name the discovered root');
    assertNoSecrets(out, 'diagnose text stdout');
    assertNoSecrets(err, 'diagnose text stderr');
  } finally {
    rmTmp(tmp);
  }
});

// ---------------------------------------------------------------------------
// 10. Fixture-driven CLI sessions aggregate correctly end to end.
// ---------------------------------------------------------------------------

test('fixture CLI sessions aggregate correctly through --copilot-dir --json', async () => {
  const tmp = mkTmp('cw-e2e-fixture-');
  try {
    const cliRoot = writeCliFixture(tmp);
    const env = hermeticEnv(tmp);
    const { code, out } = await run(
      ['--copilot-dir', cliRoot, '--year', '2026', '--json'],
      { env, homeDir: path.join(tmp, 'home') },
    );
    assert.equal(code, 0);
    const agg = JSON.parse(out);

    assert.equal(agg.totals.sessions, 1);
    assert.equal(agg.totals.turns, 2);
    assert.equal(agg.totals.userTurns, 1);
    assert.equal(agg.totals.assistantTurns, 1);
    assert.equal(agg.totals.sources.copilotCli.sessions, 1);
    assert.equal(agg.totals.sources.vscode.sessions, 0);
    assert.equal(agg.activity.activeDays, 1);

    const model = agg.models.find((m) => m.name === 'gpt-5-codex');
    assert.ok(model, 'fixture model missing from aggregate');
    assert.equal(model.turns, 1);

    assert.equal(agg.tools.length, 1);
    assert.equal(agg.tools[0].name, 'read_file');
    assert.equal(agg.tools[0].count, 1);
    assert.equal(agg.tools[0].success, 1);
    assert.equal(agg.tools[0].failure, null);

    assert.equal(agg.usage.input, 1200);
    assert.equal(agg.usage.output, 340);
    assert.equal(agg.usage.cacheRead, 500);
    assert.equal(agg.usage.cacheWrite, 120);
    assert.equal(agg.usage.reasoning, 60);
    assert.equal(agg.usage.requestCount, 1);

    assert.equal(agg.projects.length, 1);
    assert.equal(agg.projects[0].displayName, 'secret-project');
    assert.equal(agg.projects[0].sessions, 1);
    assert.equal(agg.projects[0].turns, 2);

    assert.equal(agg.coverage.overall, 'complete');
    assertNoSecrets(out, 'fixture aggregate JSON');
  } finally {
    rmTmp(tmp);
  }
});

// ---------------------------------------------------------------------------
// 11. Secret-leak check: generated HTML from secret-bearing fixtures.
// ---------------------------------------------------------------------------

test('generated HTML never leaks fixture secrets or absolute fixture paths', async () => {
  const tmp = mkTmp('cw-e2e-leak-');
  try {
    const cliRoot = writeCliFixture(tmp);
    const outFile = path.join(tmp, 'story.html');
    const env = hermeticEnv(tmp);
    const { code, out } = await run(
      ['--copilot-dir', cliRoot, '--year', '2026', '--no-open', '--out', outFile],
      { env, homeDir: path.join(tmp, 'home') },
    );
    assert.equal(code, 0);
    const html = fs.readFileSync(outFile, 'utf8');

    assertNoSecrets(html, 'story HTML');
    assert.ok(!html.includes(SECRET_PATH), 'story HTML leaked the fixture cwd path');
    assert.ok(!html.includes(tmp), 'story HTML leaked the temp fixture directory path');
    assert.match(html, /default-src 'none'/, 'story HTML lost its CSP');
    assert.ok(out.includes(`Wrote ${outFile}`));
  } finally {
    rmTmp(tmp);
  }
});

// ---------------------------------------------------------------------------
// 12. --private HTML: aliases replace real project names.
// ---------------------------------------------------------------------------

test('--private HTML replaces project display names with Project A-style aliases', async () => {
  const tmp = mkTmp('cw-e2e-private-');
  try {
    const cliRoot = writeCliFixture(tmp);
    const outFile = path.join(tmp, 'private.html');
    const env = hermeticEnv(tmp);
    const { code, out } = await run(
      ['--copilot-dir', cliRoot, '--year', '2026', '--private', '--no-open', '--out', outFile],
      { env, homeDir: path.join(tmp, 'home') },
    );
    assert.equal(code, 0);
    const html = fs.readFileSync(outFile, 'utf8');

    assert.ok(html.includes('Project A'), 'private alias missing from story');
    assert.ok(!html.includes('secret-project'), 'original project name leaked into private story');
    assertNoSecrets(html, 'private story HTML');
    assert.ok(out.includes('Private mode: project names replaced with aliases.'));
  } finally {
    rmTmp(tmp);
  }
});

// ---------------------------------------------------------------------------
// 13. Ledger idempotency: rescanning the same fixture adds nothing.
// ---------------------------------------------------------------------------

test('ledger sync is idempotent: a repeated fixture scan adds nothing', async () => {
  const tmp = mkTmp('cw-e2e-ledger-');
  try {
    const cliRoot = writeCliFixture(tmp);
    const env = hermeticEnv(tmp);
    const homeDir = path.join(tmp, 'home');
    const ledgerFile = path.join(tmp, 'ledger', 'ledger.json');

    const first = await run(['--sync', '--copilot-dir', cliRoot], { env, homeDir });
    assert.equal(first.code, 0);
    const firstSummary = JSON.parse(first.out);
    assert.equal(firstSummary.ok, true);
    assert.equal(firstSummary.synced, true);
    assert.equal(firstSummary.skipped, false);
    assert.equal(firstSummary.added, 1);
    assert.equal(firstSummary.unchanged, 0);
    assert.ok(fs.existsSync(ledgerFile), 'ledger file was not created');
    const afterFirst = fs.readFileSync(ledgerFile, 'utf8');

    const second = await run(['--sync', '--copilot-dir', cliRoot], { env, homeDir });
    assert.equal(second.code, 0);
    const secondSummary = JSON.parse(second.out);
    assert.equal(secondSummary.added, 0, 'rescan re-added an existing entry');
    assert.equal(secondSummary.updated, 0);
    assert.equal(secondSummary.unchanged, 1);
    assert.equal(
      fs.readFileSync(ledgerFile, 'utf8'),
      afterFirst,
      'ledger file was rewritten even though nothing changed',
    );

    const ledger = JSON.parse(afterFirst);
    assert.equal(Object.keys(ledger.entries).length, 1, 'ledger accumulated duplicate entries');
    assert.equal(ledger.totals.sessions, 1);
    assert.equal(ledger.totals.turns, 2);
  } finally {
    rmTmp(tmp);
  }
});

// ---------------------------------------------------------------------------
// 14. --source filters and per-source empty guidance.
// ---------------------------------------------------------------------------

test('--source cli and --source vscode filter sessions by source', async () => {
  const tmp = mkTmp('cw-e2e-source-');
  try {
    const cliRoot = writeCliFixture(tmp);
    const vs = vscodeRootFixture(tmp);
    const env = hermeticEnv(tmp);
    const homeDir = path.join(tmp, 'home');
    const base = ['--copilot-dir', cliRoot, '--vscode-user-data', vs.userDir, '--year', '2026'];

    const cliOnly = await run([...base, '--source', 'cli', '--json'], { env, homeDir });
    assert.equal(cliOnly.code, 0);
    const cliAgg = JSON.parse(cliOnly.out);
    assert.equal(cliAgg.totals.sessions, 1);
    assert.equal(cliAgg.totals.sources.copilotCli.sessions, 1);
    assert.equal(cliAgg.totals.sources.vscode.sessions, 0);
    assert.equal(cliAgg.coverage.filters.source, 'cli');
    // The scan is pre-filtered by --source, so nothing is handed to the
    // aggregator for exclusion.
    assert.equal(cliAgg.coverage.filters.sourceExcluded, 0);

    const vsOnly = await run([...base, '--source', 'vscode', '--json'], { env, homeDir });
    assert.equal(vsOnly.code, 0);
    const vsAgg = JSON.parse(vsOnly.out);
    assert.equal(vsAgg.totals.sessions, 1);
    assert.equal(vsAgg.totals.turns, 4, 'two VS Code requests should yield four turns');
    assert.equal(vsAgg.totals.sources.vscode.sessions, 1);
    assert.equal(vsAgg.totals.sources.copilotCli.sessions, 0);
    assert.equal(vsAgg.coverage.filters.source, 'vscode');
    assert.equal(vsAgg.coverage.filters.sourceExcluded, 0);
    assert.deepEqual(vsAgg.models.map((m) => m.name).sort(), ['claude-sonnet-4.5', 'gpt-4.1']);
    assert.equal(vsAgg.projects[0].displayName, 'fixture-workspace');
  } finally {
    rmTmp(tmp);
  }
});

test('source-specific empty guidance names the right product and exits 1', async () => {
  const tmp = mkTmp('cw-e2e-srcempty-');
  try {
    const env = hermeticEnv(tmp);
    const homeDir = path.join(tmp, 'home');

    const cliRun = await run(['--source', 'cli'], { env, homeDir });
    assert.equal(cliRun.code, 1);
    assert.ok(cliRun.err.includes('No local GitHub Copilot CLI sessions were found.'));

    const vsRun = await run(['--source', 'vscode'], { env, homeDir });
    assert.equal(vsRun.code, 1);
    assert.ok(vsRun.err.includes('No local VS Code Copilot chat sessions were found.'));
  } finally {
    rmTmp(tmp);
  }
});

test('--source rejects values other than all, cli or vscode with exit 2', async () => {
  const { code, out, err } = await run(['--source', 'banana']);
  assert.equal(code, 2);
  assert.equal(out, '');
  assert.ok(err.includes('Invalid --source "banana"'));
});

// ---------------------------------------------------------------------------
// 15. Browser hand-off through deps.openBrowser when --no-open is absent.
// ---------------------------------------------------------------------------

test('without --no-open the written story is handed to deps.openBrowser', async () => {
  const tmp = mkTmp('cw-e2e-open-');
  try {
    const cliRoot = writeCliFixture(tmp);
    const outFile = path.join(tmp, 'story.html');
    const env = hermeticEnv(tmp);
    const calls = [];
    const { code } = await run(
      ['--copilot-dir', cliRoot, '--year', '2026', '--out', outFile],
      {
        env,
        homeDir: path.join(tmp, 'home'),
        openBrowser: async (target, options) => {
          calls.push({ target, options });
          return { opened: true };
        },
      },
    );
    assert.equal(code, 0);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].target, outFile);
    assert.ok(calls[0].options && typeof calls[0].options.platform === 'string');
    assert.ok(fs.existsSync(outFile));
  } finally {
    rmTmp(tmp);
  }
});
// ---------------------------------------------------------------------------
// Story metric slides: origin, growth, model journey, focus.
// ---------------------------------------------------------------------------

const METRIC_SLIDES = ['origin', 'growth', 'journey', 'focus'];

function slideIdsOf(html) {
  return [...html.matchAll(/<section class="slide[^"]*" id="slide-([a-z]+)"/g)].map((m) => m[1]);
}

test('demo story renders all four metric slides with consecutive eyebrow numbers', async () => {
  const tmp = mkTmp('cw-e2e-metrics-');
  try {
    const outFile = path.join(tmp, 'story.html');
    const { code } = await run(['--demo', '--no-open', '--out', outFile]);
    assert.equal(code, 0);
    const html = fs.readFileSync(outFile, 'utf8');
    const ids = slideIdsOf(html);
    for (const id of METRIC_SLIDES) assert.ok(ids.includes(id), `demo story missing ${id} slide`);
    assert.deepEqual(ids.slice(ids.indexOf('origin'), ids.indexOf('focus') + 1), METRIC_SLIDES);
    assert.ok(ids.indexOf('origin') > ids.indexOf('peak') && ids.indexOf('focus') < ids.indexOf('personality'));
    const numbers = [...html.matchAll(/<div class="eyebrow reveal" style="--i:0">(\d{2}) · /g)].map((m) => Number(m[1]));
    assert.deepEqual(numbers, numbers.map((_, i) => i + 1), 'eyebrow numbers must be consecutive');
  } finally {
    rmTmp(tmp);
  }
});

test('--demo --private aliases the origin project like the Projects slide', async () => {
  const { code, out } = await run(['--demo', '--private', '--json']);
  assert.equal(code, 0);
  const agg = JSON.parse(out);
  assert.match(agg.origin.projectDisplayName, /^Project [A-Z]+$/);
  assert.match(agg.origin.projectKey, /^private-[a-z]+$/);
});

test('single-month fixture omits the growth slide and leaks no raw content', async () => {
  const tmp = mkTmp('cw-e2e-metrics-fixture-');
  try {
    const cliRoot = writeCliFixture(tmp);
    const outFile = path.join(tmp, 'story.html');
    const { code } = await run(
      ['--copilot-dir', cliRoot, '--year', '2026', '--no-open', '--out', outFile],
      { env: hermeticEnv(tmp), homeDir: path.join(tmp, 'home') },
    );
    assert.equal(code, 0);
    const html = fs.readFileSync(outFile, 'utf8');
    const ids = slideIdsOf(html);
    assert.ok(ids.includes('origin'), 'origin slide should render for a dated session');
    assert.ok(!ids.includes('growth'), 'growth slide must be omitted with a single active month');
    assertNoSecrets(html, 'metric slides HTML');
    assert.ok(!html.includes(SECRET_PATH), 'metric slides leaked the fixture cwd path');
    assert.ok(!html.includes('sess-complete-001'), 'metric slides leaked a session id');
  } finally {
    rmTmp(tmp);
  }
});

test('an empty selection renders none of the metric slides', async () => {
  const { buildSlideList } = await import('../src/story.js');
  const { aggregateSessions } = await import('../src/aggregate.js');
  const ids = buildSlideList(aggregateSessions([], { year: 2026 })).map((s) => s.id);
  for (const id of METRIC_SLIDES) assert.ok(!ids.includes(id), `${id} slide rendered without data`);
});
