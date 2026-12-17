import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { atomicWriteFile, ensureDir } from './io.js';
import { scanCopilotCli } from './discovery/copilot-cli.js';
import { scanVscode } from './discovery/vscode.js';
import { dedupeSessions } from './dedupe.js';
import { aggregateSessions } from './aggregate.js';
import { createDemoSessions } from './demo.js';
import { loadLocalPriceTable } from './pricing.js';
import { resolveLedgerDir, syncLedger } from './ledger.js';
import { applyPrivateAliases } from './privacy.js';
import { buildDiagnostics, formatDiagnostics } from './diagnostics.js';
import { renderStory } from './story.js';

const PACKAGE_JSON_URL = new URL('../package.json', import.meta.url);

function readPackageVersion() {
  try {
    const raw = fs.readFileSync(fileURLToPath(PACKAGE_JSON_URL), 'utf8');
    const parsed = JSON.parse(raw);
    return typeof parsed.version === 'string' ? parsed.version : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

export const VERSION = readPackageVersion();

export const HELP_TEXT = `copilot-wrapped v${VERSION}
Your year with GitHub Copilot, wrapped. Entirely local and offline.

Usage: copilot-wrapped [YEAR] [options]

Reads local GitHub Copilot CLI sessions and local VS Code Copilot chat
sessions, then writes a self-contained animated HTML story. Source files are
only ever read; nothing is uploaded and no network requests are made.

Options:
  --year, -y <YYYY>          Year to wrap (default: current year)
  --all                      Use all history instead of a single year
  --name <name>              Name shown on the story and share card
  --private                  Replace project names with Project A/B/C...
  --out, -o <file>           HTML output path (default: ~/copilot-wrapped-<year>.html)
  --copilot-dir <path>       Extra GitHub Copilot CLI config dir (repeatable)
  --vscode-user-data <path>  Extra VS Code User data dir (repeatable)
  --source <all|cli|vscode>  Which session source to include (default: all)
  --json                     Print the aggregate as JSON instead of HTML
  --diagnose                 Print discovery, parse and schema diagnostics only
  --sync                     Only sync local sessions into the aggregate ledger
  --no-ledger                Do not read or write the ledger
  --no-open                  Do not open the HTML in a browser
  --demo                     Use clearly marked synthetic demo data
  --help, -h                 Show this help
  --version                  Print the version

Environment:
  COPILOT_HOME             GitHub Copilot CLI config dir (default: ~/.copilot)
  COPILOT_WRAPPED_HOME     Directory for this tool's own ledger (default: OS app data)
  COPILOT_WRAPPED_PRICES   Optional local price table JSON for the cost slide

Examples:
  copilot-wrapped                        # current year from local sessions
  copilot-wrapped 2026 --private         # private, share-safe story for 2026
  copilot-wrapped --all --name "Sam"     # all-time story
  copilot-wrapped --demo --no-open       # synthetic demo, no browser
  copilot-wrapped --diagnose             # inspect discovered roots and formats

The ledger stores aggregate session summaries only (no prompts, responses,
tool arguments, code or full paths) under COPILOT_WRAPPED_HOME or the OS
application-data directory, and never inside Copilot or VS Code directories.
`;

const VALUE_FLAGS = new Set([
  '--year', '-y', '--name', '--out', '-o', '--copilot-dir', '--vscode-user-data', '--source',
]);
const BOOLEAN_FLAGS = new Set([
  '--all', '--private', '--json', '--diagnose', '--sync', '--no-ledger', '--no-open', '--demo', '--help', '-h', '--version',
]);

class UsageError extends Error {}

function parseYear(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!/^\d{4}$/.test(text)) throw new UsageError(`Invalid year "${value}" (expected YYYY between 2000 and 2100)`);
  const year = Number(text);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new UsageError(`Invalid year "${value}" (expected YYYY between 2000 and 2100)`);
  }
  return year;
}

/**
 * Parse argv without touching the filesystem. Throws UsageError with a
 * user-facing message on invalid input. Exported for unit tests.
 */
export function parseCliArgs(argv) {
  const opts = {
    year: null,
    all: false,
    name: null,
    private: false,
    out: null,
    copilotDirs: [],
    vscodeUserData: [],
    source: 'all',
    json: false,
    diagnose: false,
    sync: false,
    noLedger: false,
    noOpen: false,
    demo: false,
    help: false,
    version: false,
  };
  const positionals = [];
  const list = Array.isArray(argv) ? argv.map((a) => String(a)) : [];
  const takeValue = (index, inline, flag) => {
    if (inline !== null && inline !== undefined) {
      if (inline === '') throw new UsageError(`Option ${flag} requires a value`);
      return { value: inline, nextIndex: index };
    }
    const next = list[index + 1];
    if (next === undefined || next === '' || (next.startsWith('-') && next !== '-')) {
      throw new UsageError(`Option ${flag} requires a value`);
    }
    return { value: next, nextIndex: index + 1 };
  };

  let afterDoubleDash = false;
  for (let i = 0; i < list.length; i += 1) {
    const token = list[i];
    if (afterDoubleDash) { positionals.push(token); continue; }
    if (token === '--') { afterDoubleDash = true; continue; }
    if (token === '-') throw new UsageError(`Unexpected argument "-"`);
    if (!token.startsWith('-')) { positionals.push(token); continue; }
    let flag = token;
    let inline = null;
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq !== -1) { flag = token.slice(0, eq); inline = token.slice(eq + 1); }
    }
    if (BOOLEAN_FLAGS.has(flag)) {
      if (inline !== null) throw new UsageError(`Option ${flag} does not take a value`);
      if (flag === '--all') opts.all = true;
      else if (flag === '--private') opts.private = true;
      else if (flag === '--json') opts.json = true;
      else if (flag === '--diagnose') opts.diagnose = true;
      else if (flag === '--sync') opts.sync = true;
      else if (flag === '--no-ledger') opts.noLedger = true;
      else if (flag === '--no-open') opts.noOpen = true;
      else if (flag === '--demo') opts.demo = true;
      else if (flag === '--help' || flag === '-h') opts.help = true;
      else if (flag === '--version') opts.version = true;
      continue;
    }
    if (VALUE_FLAGS.has(flag)) {
      const { value, nextIndex } = takeValue(i, inline, flag);
      i = nextIndex;
      if (flag === '--year' || flag === '-y') opts.year = parseYear(value);
      else if (flag === '--name') {
        const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
        if (!cleaned) throw new UsageError('Option --name requires a non-empty value');
        opts.name = cleaned.slice(0, 60);
      } else if (flag === '--out' || flag === '-o') opts.out = value;
      else if (flag === '--copilot-dir') opts.copilotDirs.push(value);
      else if (flag === '--vscode-user-data') opts.vscodeUserData.push(value);
      else if (flag === '--source') {
        if (value !== 'all' && value !== 'cli' && value !== 'vscode') {
          throw new UsageError(`Invalid --source "${value}" (expected all, cli or vscode)`);
        }
        opts.source = value;
      }
      continue;
    }
    throw new UsageError(`Unknown option: ${flag}`);
  }

  if (positionals.length > 1) throw new UsageError(`Unexpected argument: ${positionals[1]}`);
  if (positionals.length === 1) {
    const posYear = parseYear(positionals[0]);
    if (opts.year !== null && opts.year !== posYear) {
      throw new UsageError(`Conflicting years: ${opts.year} and positional ${posYear}`);
    }
    opts.year = posYear;
  }
  if (opts.sync && opts.noLedger) throw new UsageError('--sync needs the ledger; drop --no-ledger.');
  if (opts.diagnose && opts.demo) throw new UsageError('--diagnose cannot be combined with --demo');
  if (opts.diagnose && opts.sync) throw new UsageError('--diagnose cannot be combined with --sync');
  return opts;
}

/**
 * Open a generated HTML file in the platform browser without waiting for the
 * browser process. Resolves { opened: false, reason } instead of throwing so
 * callers can print the file path as a graceful fallback.
 */
export function openInBrowser(filePath, options = {}) {
  const platform = options.platform || process.platform;
  const env = options.env || process.env;
  const spawnImpl = options.spawn || spawn;
  let command;
  let args;
  let spawnOptions = { detached: true, stdio: 'ignore' };
  if (platform === 'darwin') {
    command = 'open';
    args = [filePath];
  } else if (platform === 'win32') {
    command = 'explorer.exe';
    args = [filePath];
  } else {
    command = 'xdg-open';
    args = [filePath];
    spawnOptions = { ...spawnOptions, env: { ...env } };
  }
  return new Promise((resolve) => {
    let settled = false;
    let child;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(result);
    };
    let timer = null;
    try {
      child = spawnImpl(command, args, spawnOptions);
    } catch (error) {
      resolve({ opened: false, reason: (error && error.code) || 'spawn_failed' });
      return;
    }
    if (!child || typeof child.once !== 'function') {
      resolve({ opened: false, reason: 'spawn_failed' });
      return;
    }
    child.once('error', (error) => finish({ opened: false, reason: (error && error.code) || 'spawn_error' }));
    if (platform === 'win32') {
      child.once('spawn', () => {
        try { child.unref(); } catch { /* ignore */ }
        finish({ opened: true });
      });
      // explorer.exe is a GUI launcher; if neither spawn nor error fires
      // promptly, treat the attempt as handed off rather than hanging.
      timer = setTimeout(() => finish({ opened: true }), 800);
      if (typeof timer.unref === 'function') timer.unref();
      return;
    }
    child.once('spawn', () => {
      timer = setTimeout(() => {
        try { child.unref(); } catch { /* ignore */ }
        finish({ opened: true });
      }, 1500);
      if (typeof timer.unref === 'function') timer.unref();
    });
    child.once('exit', (code) => {
      if (code === 0) {
        try { child.unref(); } catch { /* ignore */ }
        finish({ opened: true });
      } else {
        finish({ opened: false, reason: `exit_${code}` });
      }
    });
  });
}

function defaultYear() {
  return new Date().getFullYear();
}

function createStreams(deps) {
  const stdout = deps.stdout || process.stdout;
  const stderr = deps.stderr || process.stderr;
  const writeOut = (text) => { try { stdout.write(text); } catch { /* ignore */ } };
  const writeErr = (text) => { try { stderr.write(text); } catch { /* ignore */ } };
  return { writeOut, writeErr };
}

function sourceRootPaths(...scans) {
  const roots = [];
  for (const scan of scans) {
    if (!scan || !Array.isArray(scan.roots)) continue;
    for (const root of scan.roots) {
      if (root && typeof root.path === 'string' && root.path) roots.push(root.path);
    }
  }
  return roots;
}

function countFailures(...scans) {
  let count = 0;
  for (const scan of scans) {
    if (scan && Array.isArray(scan.failures)) count += scan.failures.length;
  }
  return count;
}

function printLedgerStatus(writeErr, ledgerResult, opts) {
  if (!ledgerResult) return;
  if (ledgerResult.ok === false) {
    writeErr(`Ledger was not updated (${ledgerResult.reason || 'sync_failed'}). The story was still generated.\n`);
  } else if (ledgerResult.skipped && ledgerResult.reason && ledgerResult.reason !== 'disabled') {
    writeErr(`Ledger skipped (${ledgerResult.reason}). The story was still generated.\n`);
  } else if (ledgerResult.corruptRecovered) {
    writeErr('Recovered a damaged ledger file; a backup was kept and a fresh aggregate ledger was written.\n');
  }
}

async function runDiagnose(opts, ctx) {
  const { env, homeDir, platform, writeOut, writeErr } = ctx;
  const wantCli = opts.source === 'all' || opts.source === 'cli';
  const wantVscode = opts.source === 'all' || opts.source === 'vscode';
  const year = opts.all ? null : (opts.year ?? defaultYear());
  const [cliScan, vscodeScan] = await Promise.all([
    wantCli ? scanCopilotCli({ copilotDirs: opts.copilotDirs, env, homeDir, platform }) : Promise.resolve(null),
    wantVscode ? scanVscode({ vscodeUserData: opts.vscodeUserData, env, homeDir, platform }) : Promise.resolve(null),
  ]);
  const combined = [...(cliScan?.sessions || []), ...(vscodeScan?.sessions || [])];
  const { sessions } = dedupeSessions(combined);
  const priceInfo = loadLocalPriceTable({ env, appDataDir: resolveLedgerDir({ env, homeDir, platform }) });
  const aggregate = aggregateSessions(sessions, {
    year,
    all: opts.all,
    source: opts.source,
    name: opts.name,
    priceTable: priceInfo.table,
  });
  const report = buildDiagnostics({
    copilotCli: cliScan,
    vscode: vscodeScan,
    sessions,
    aggregate,
    year: year === null ? 'all' : year,
    all: opts.all,
    source: opts.source,
  });
  if (opts.json) {
    writeOut(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    writeOut(`${formatDiagnostics(report)}\n`);
  }
  for (const warning of priceInfo.warnings) writeErr(`Price table warning: ${warning}\n`);
  const found = (cliScan?.sessions?.length || 0) + (vscodeScan?.sessions?.length || 0);
  if (found === 0) {
    writeErr('No local Copilot CLI or VS Code Copilot sessions were found in the discovered roots above.\n');
  }
  return 0;
}

async function runSync(opts, ctx) {
  const { env, homeDir, platform, writeOut, writeErr } = ctx;
  if (opts.demo) {
    writeOut(`${JSON.stringify({
      ok: true, synced: false, skipped: true, reason: 'demo', added: 0, updated: 0, unchanged: 0,
      entriesSkipped: 0, corruptRecovered: false, warnings: ['demo_not_synced'],
    }, null, 2)}\n`);
    return 0;
  }
  const wantCli = opts.source === 'all' || opts.source === 'cli';
  const wantVscode = opts.source === 'all' || opts.source === 'vscode';
  const [cliScan, vscodeScan] = await Promise.all([
    wantCli ? scanCopilotCli({ copilotDirs: opts.copilotDirs, env, homeDir, platform }) : Promise.resolve(null),
    wantVscode ? scanVscode({ vscodeUserData: opts.vscodeUserData, env, homeDir, platform }) : Promise.resolve(null),
  ]);
  const combined = [...(cliScan?.sessions || []), ...(vscodeScan?.sessions || [])];
  const { sessions } = dedupeSessions(combined);
  const result = syncLedger(sessions, {
    env,
    homeDir,
    platform,
    sourceRoots: sourceRootPaths(cliScan, vscodeScan),
  });
  const summary = {
    ok: result.ok,
    synced: Boolean(result.performed && !result.skipped),
    skipped: Boolean(result.skipped),
    reason: result.reason || null,
    added: result.entriesAdded,
    updated: result.entriesUpdated,
    unchanged: result.entriesUnchanged,
    entriesSkipped: result.entriesSkipped,
    corruptRecovered: result.corruptRecovered,
    ledger: result.ledgerDir,
    warnings: result.warnings,
  };
  writeOut(`${JSON.stringify(summary, null, 2)}\n`);
  if (sessions.length === 0) writeErr('No local Copilot CLI or VS Code Copilot sessions were found; nothing was synced.\n');
  const failures = countFailures(cliScan, vscodeScan);
  if (failures > 0) writeErr(`${failures} session file(s) could not be parsed; run --diagnose for details.\n`);
  return result.ok ? 0 : 1;
}

function buildAggregateFromSessions(sessions, opts, priceTable, extra = {}) {
  const year = opts.all ? null : (opts.year ?? defaultYear());
  let aggregate = aggregateSessions(sessions, {
    year,
    all: opts.all,
    source: opts.source,
    name: opts.name,
    priceTable,
    synthetic: Boolean(extra.synthetic),
    generatedAt: extra.generatedAt,
  });
  if (opts.private) aggregate = applyPrivateAliases(aggregate);
  return aggregate;
}

export async function runCli(argv, deps = {}) {
  const { writeOut, writeErr } = createStreams(deps);
  const env = deps.env || process.env;
  const homeDir = deps.homeDir || os.homedir();
  const platform = deps.platform || process.platform;
  const ctx = { env, homeDir, platform, writeOut, writeErr };

  let opts;
  try {
    opts = parseCliArgs(argv);
  } catch (error) {
    if (error instanceof UsageError) {
      writeErr(`copilot-wrapped: ${error.message}\nRun "copilot-wrapped --help" for usage.\n`);
      return 2;
    }
    writeErr(`copilot-wrapped: ${error && error.message ? error.message : 'Invalid arguments'}\n`);
    return 2;
  }

  if (opts.help) { writeOut(HELP_TEXT); return 0; }
  if (opts.version) { writeOut(`${VERSION}\n`); return 0; }

  try {
    if (opts.diagnose) return await runDiagnose(opts, ctx);
    if (opts.sync) return await runSync(opts, ctx);

    const ledgerDir = resolveLedgerDir({ env, homeDir, platform });
    const priceInfo = loadLocalPriceTable({ env, appDataDir: ledgerDir });
    for (const warning of priceInfo.warnings) writeErr(`Price table warning: ${warning}\n`);

    let aggregate;
    let ledgerResult = null;
    let failures = 0;
    let sessionsFound = 0;
    let emptyGuidance = '';
    let synthetic = false;

    if (opts.demo) {
      synthetic = true;
      const demoYear = opts.all ? null : (opts.year ?? 2026);
      if (!opts.all && demoYear !== 2026) {
        writeErr(`Note: synthetic demo data covers 2026; no demo sessions exist for ${demoYear}.\n`);
      }
      aggregate = buildAggregateFromSessions(createDemoSessions(), { ...opts, year: opts.year ?? 2026 }, priceInfo.table, {
        synthetic: true,
        generatedAt: '2026-12-16T12:00:00.000Z',
      });
      sessionsFound = aggregate.totals.sessions;
    } else {
      const wantCli = opts.source === 'all' || opts.source === 'cli';
      const wantVscode = opts.source === 'all' || opts.source === 'vscode';
      const [cliScan, vscodeScan] = await Promise.all([
        wantCli ? scanCopilotCli({ copilotDirs: opts.copilotDirs, env, homeDir, platform }) : Promise.resolve(null),
        wantVscode ? scanVscode({ vscodeUserData: opts.vscodeUserData, env, homeDir, platform }) : Promise.resolve(null),
      ]);
      failures = countFailures(cliScan, vscodeScan);
      const combined = [...(cliScan?.sessions || []), ...(vscodeScan?.sessions || [])];
      const deduped = dedupeSessions(combined);
      const sessions = deduped.sessions;
      sessionsFound = sessions.length;

      if (!opts.noLedger) {
        ledgerResult = syncLedger(sessions, {
          env,
          homeDir,
          platform,
          sourceRoots: sourceRootPaths(cliScan, vscodeScan),
        });
        printLedgerStatus(writeErr, ledgerResult, opts);
      }

      aggregate = buildAggregateFromSessions(sessions, opts, priceInfo.table);
      if (sessionsFound === 0) {
        const rootHints = [];
        for (const scan of [cliScan, vscodeScan]) {
          for (const root of scan?.roots || []) rootHints.push(`${root.path}${root.exists ? '' : ' (not found)'}`);
        }
        if (opts.source === 'cli') emptyGuidance = 'No local GitHub Copilot CLI sessions were found.';
        else if (opts.source === 'vscode') emptyGuidance = 'No local VS Code Copilot chat sessions were found.';
        else emptyGuidance = 'No local GitHub Copilot CLI or VS Code Copilot sessions were found.';
        if (rootHints.length) emptyGuidance += `\nLooked in:\n  ${rootHints.join('\n  ')}`;
        emptyGuidance += '\nUse Copilot for a bit, pass --copilot-dir or --vscode-user-data, or try --demo. Run --diagnose for details.';
      }
    }

    if (opts.json) {
      if (sessionsFound === 0 && !opts.demo) {
        writeOut(`${JSON.stringify(aggregate, null, 2)}\n`);
        writeErr(`${emptyGuidance}\n`);
        return 0;
      }
      writeOut(`${JSON.stringify(aggregate, null, 2)}\n`);
      if (failures > 0) writeErr(`${failures} session file(s) could not be parsed; run --diagnose for details.\n`);
      return 0;
    }

    if (sessionsFound === 0 || aggregate.totals.sessions === 0) {
      if (sessionsFound > 0) {
        const period = opts.all ? 'any time' : String(opts.year ?? defaultYear());
        writeErr(`No sessions matched the selection (period=${period}, source=${opts.source}). Try --all, another --year, or --source all.\n`);
      } else {
        writeErr(`${emptyGuidance}\n`);
      }
      if (failures > 0) writeErr(`${failures} session file(s) could not be parsed; run --diagnose for details.\n`);
      return 1;
    }

    const html = renderStory(aggregate);
    const outPath = path.resolve(opts.out || path.join(homeDir, `copilot-wrapped-${opts.all ? 'all-time' : (opts.year ?? defaultYear())}.html`));
    try {
      ensureDir(path.dirname(outPath));
      atomicWriteFile(outPath, html);
    } catch (error) {
      writeErr(`copilot-wrapped: Could not write ${outPath}: ${error && error.message ? error.message : 'write failed'}\n`);
      return 1;
    }

    const t = aggregate.totals;
    writeOut(`Wrote ${outPath}\n`);
    writeOut(`${t.sessions} session${t.sessions === 1 ? '' : 's'} · ${t.turns} turn${t.turns === 1 ? '' : 's'} · ${aggregate.activity?.activeDays ?? 0} active day${(aggregate.activity?.activeDays ?? 0) === 1 ? '' : 's'}\n`);
    if (synthetic) writeOut('Synthetic demo data — not your usage.\n');
    if (opts.private) writeOut('Private mode: project names replaced with aliases.\n');
    if (failures > 0) writeErr(`${failures} session file(s) could not be parsed; run --diagnose for details.\n`);
    if (ledgerResult && opts.noLedger === false && !opts.demo) {
      if (ledgerResult.performed && !ledgerResult.skipped) {
        const parts = [];
        if (ledgerResult.entriesAdded) parts.push(`${ledgerResult.entriesAdded} added`);
        if (ledgerResult.entriesUpdated) parts.push(`${ledgerResult.entriesUpdated} updated`);
        if (ledgerResult.entriesUnchanged) parts.push(`${ledgerResult.entriesUnchanged} unchanged`);
        writeErr(`Ledger: ${parts.length ? parts.join(', ') : 'already up to date'} (${ledgerDir}).\n`);
      }
    }

    if (!opts.noOpen) {
      const opener = typeof deps.openBrowser === 'function' ? deps.openBrowser : openInBrowser;
      let openResult;
      try {
        openResult = await opener(outPath, { platform, env });
      } catch (error) {
        openResult = { opened: false, reason: (error && error.code) || 'open_failed' };
      }
      if (!openResult || openResult.opened === false) {
        writeErr(`Could not open a browser automatically (${openResult?.reason || 'unavailable'}). Open this file manually:\n${outPath}\n`);
      }
    }
    return 0;
  } catch (error) {
    if (error instanceof UsageError) {
      writeErr(`copilot-wrapped: ${error.message}\nRun "copilot-wrapped --help" for usage.\n`);
      return 2;
    }
    writeErr(`copilot-wrapped: ${error && error.message ? error.message : 'Unexpected error'}\n`);
    return 1;
  }
}

export default runCli;
