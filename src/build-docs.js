#!/usr/bin/env node
/**
 * build-docs.js — generates the static documentation pages under docs/.
 *
 *   docs/index.html  The full synthetic demo story. Rendered with the exact
 *                    same path the CLI takes for `--demo` (see src/cli.js:
 *                    createDemoSessions()/createDemoAggregate() ->
 *                    renderStory(aggregate)), so it is byte-identical in
 *                    structure to `copilot-wrapped --demo` output and is
 *                    clearly marked as synthetic throughout.
 *   docs/about.html  A small static about page: what the project is, its
 *                    privacy model, and an install/usage quick start.
 *                    No JavaScript, inline CSS only.
 *
 * Both pages are fully self-contained: no external scripts, styles, fonts,
 * or images, and no runtime network requests. They work from file://.
 *
 * Run with: npm run docs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createDemoAggregate } from './demo.js';
import { renderStory, buildSlideList, SLIDE_IDS } from './story.js';

const DOCS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');

const ABOUT_CSP = [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  'img-src data:',
  "script-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

function buildIndexHtml() {
  const aggregate = createDemoAggregate();
  const slideIds = buildSlideList(aggregate).map((slide) => slide.id);
  const unknown = slideIds.filter((id) => !SLIDE_IDS.includes(id));
  if (unknown.length) {
    throw new Error(`Demo render produced unexpected slide ids: ${unknown.join(', ')}`);
  }
  const html = renderStory(aggregate);
  if (!html.includes('<meta http-equiv="Content-Security-Policy"')) {
    throw new Error('Demo story is missing its Content-Security-Policy meta tag.');
  }
  if (!html.includes('Synthetic demo') || !html.includes('Synthetic demo data')) {
    throw new Error('Demo story is missing its synthetic/demo markers.');
  }
  return { html, slideIds };
}

function buildAboutHtml() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${ABOUT_CSP}">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="dark">
<title>About — Copilot Wrapped</title>
<style>
  :root {
    --bg: #0b0d12;
    --panel: #12161f;
    --panel-2: #171c28;
    --ink: #e8ecf4;
    --muted: #9aa5b8;
    --line: #232b3b;
    --accent: #b8ff3d;
    --accent-2: #7c5cff;
    --accent-3: #5cf2d6;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body {
    background: var(--bg);
    color: var(--ink);
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, Ubuntu, Cantarell, "Noto Sans", sans-serif;
    line-height: 1.6;
    -webkit-font-smoothing: antialiased;
  }
  main { max-width: 760px; margin: 0 auto; padding: 48px 24px 64px; }
  .eyebrow {
    display: inline-block;
    margin: 0 0 12px;
    padding: 4px 12px;
    border: 1px solid var(--line);
    border-radius: 999px;
    color: var(--accent-3);
    font-size: 13px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  h1 {
    margin: 0 0 8px;
    font-size: 44px;
    line-height: 1.1;
    letter-spacing: -0.02em;
    background: linear-gradient(92deg, var(--accent) 0%, var(--accent-3) 55%, var(--accent-2) 100%);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
  }
  .lead { margin: 0 0 36px; color: var(--muted); font-size: 18px; }
  section {
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 14px;
    padding: 22px 24px;
    margin: 0 0 18px;
  }
  h2 { margin: 0 0 10px; font-size: 20px; letter-spacing: -0.01em; }
  p { margin: 0 0 10px; }
  ul { margin: 0; padding-left: 20px; }
  li { margin: 0 0 8px; }
  li:last-child { margin-bottom: 0; }
  strong { color: var(--ink); }
  .muted { color: var(--muted); }
  pre {
    margin: 12px 0 0;
    padding: 14px 16px;
    background: var(--panel-2);
    border: 1px solid var(--line);
    border-radius: 10px;
    overflow-x: auto;
    font-size: 13.5px;
    line-height: 1.55;
  }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  .cta {
    display: inline-block;
    margin: 6px 0 0;
    padding: 12px 22px;
    border-radius: 999px;
    background: linear-gradient(92deg, var(--accent) 0%, var(--accent-3) 100%);
    color: #0b0d12;
    font-weight: 700;
    text-decoration: none;
  }
  .cta:hover { filter: brightness(1.08); }
  footer { margin-top: 30px; color: var(--muted); font-size: 13.5px; }
</style>
</head>
<body>
<main>
  <header>
    <p class="eyebrow">Local-only · Offline · Zero dependencies</p>
    <h1>Copilot Wrapped</h1>
    <p class="lead">A Spotify-Wrapped-style year in review for your GitHub Copilot usage — generated entirely on your own machine.</p>
  </header>

  <section>
    <h2>What it is</h2>
    <p><strong>Copilot Wrapped</strong> reads your local GitHub Copilot CLI and VS Code Copilot chat session logs and renders them as a single, self-contained animated HTML story: slides covering volume, activity, records, models, projects, tools, prime time, tokens (only when the data is trustworthy), origin story, growth, model journey, focus, personality, and a summary.</p>
    <ul>
      <li>One HTML file — open it straight from disk (<code>file://</code>) in any modern browser.</li>
      <li>Every slide exports as a <strong>1080×1920 PNG</strong> for sharing.</li>
      <li>Node.js 18+ (ESM), <strong>zero runtime dependencies</strong>, no external assets.</li>
    </ul>
  </section>

  <section>
    <h2>Privacy model</h2>
    <ul>
      <li><strong>Local-only:</strong> only session files on your machine are read. Nothing else is touched.</li>
      <li><strong>Offline:</strong> no network requests, ever — no fonts, scripts, or images are fetched, and there is no telemetry or analytics.</li>
      <li><strong>Zero runtime deps:</strong> nothing is downloaded or installed to run the tool.</li>
      <li><strong>No content leaves your machine:</strong> prompts, responses, code, and full paths are never exported.</li>
      <li>The optional ledger stores only aggregate session summaries, never raw conversation content.</li>
      <li><code>--private</code> replaces project names with aliases before rendering, for share-safe stories.</li>
      <li>The story HTML ships with a restrictive Content-Security-Policy and renders from a single file.</li>
    </ul>
  </section>

  <section>
    <h2>Quick start</h2>
    <p>Requires Node.js 18 or newer. From a clone of this repository:</p>
    <pre><code># Synthetic demo story (no real data needed)
node bin/copilot-wrapped --demo

# Your year, from local sessions only
node bin/copilot-wrapped
node bin/copilot-wrapped 2026 --private --no-open

# Regenerate these documentation pages
npm run docs</code></pre>
    <p class="muted">Quick try without installing (Node 18+ and git): <code>npx -y github:raswinraaj/copilotwrapped</code> for this year, or add <code>--all</code> for all time. To install it globally: <code>npm install -g github:raswinraaj/copilotwrapped</code>, then run <code>copilot-wrapped</code> from anywhere. Use <code>--help</code> for the full flag list, and <code>--diagnose</code> to see where local sessions were discovered.</p>
  </section>

  <p><a class="cta" href="index.html">Open the synthetic demo story →</a></p>

  <footer>The demo story linked above is built from clearly marked synthetic data — it is not a picture of anyone's real usage. This page makes no network requests and loads no external resources.</footer>
</main>
</body>
</html>
`;
}

function writeDocsFile(name, content) {
  const filePath = path.join(DOCS_DIR, name);
  fs.writeFileSync(filePath, content, 'utf8');
  const bytes = Buffer.byteLength(content, 'utf8');
  const rel = path.relative(process.cwd(), filePath);
  console.log(`${rel || filePath} — ${bytes} bytes`);
}

function main() {
  fs.mkdirSync(DOCS_DIR, { recursive: true });

  const { html: indexHtml, slideIds } = buildIndexHtml();
  writeDocsFile('index.html', indexHtml);

  const aboutHtml = buildAboutHtml();
  if (!aboutHtml.includes('<script')) {
    writeDocsFile('about.html', aboutHtml);
  } else {
    throw new Error('about.html must not contain JavaScript.');
  }

  console.log(`${slideIds.length} demo slides: ${slideIds.join(', ')}`);
}

try {
  main();
} catch (error) {
  console.error('build-docs failed:');
  console.error(error && error.stack ? error.stack : String(error));
  process.exit(1);
}