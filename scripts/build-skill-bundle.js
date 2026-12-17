#!/usr/bin/env node
/**
 * build-skill-bundle.js — packages copilot-wrapped into a self-contained,
 * drop-in agent-skill folder so others can run it on their laptop without npm
 * or a clone: just copy the folder into the agent's skills directory.
 *
 * Output: dist/skills/copilot-wrapped/
 *   SKILL.md  bin/  src/  package.json  README.md
 *
 * The bundled CLI runs with `node <bundle>/bin/copilot-wrapped ...` and needs
 * only Node.js 18+ on the target machine. Nothing here is published or sent
 * anywhere; this is a local, reproducible snapshot of the runtime. Re-run
 * `npm run skill-bundle` any time to refresh it from the current source.
 *
 * Usage: node scripts/build-skill-bundle.js   (or: npm run skill-bundle)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist', 'skills', 'copilot-wrapped');
const SKILL_SRC = path.join(ROOT, '.github', 'skills', 'copilot-wrapped', 'SKILL.md');

// Paths copied verbatim into the bundle (relative to project root).
const COPY = [
  ['bin', 'bin'],
  ['src', 'src'],
  ['package.json', 'package.json'],
  ['README.md', 'README.md'],
  ['LICENSE', 'LICENSE'],
];

// Dev-only files that are not part of the runtime CLI. build-docs.js writes the
// static docs site and is irrelevant (and non-functional) inside the bundle.
const EXCLUDE = new Set(['build-docs.js']);

function copyTree(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isFile()) {
    if (EXCLUDE.has(path.basename(src))) return 0;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
    return 1;
  }
  let n = 0;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    n += copyTree(path.join(src, entry.name), path.join(dest, entry.name));
  }
  return n;
}

if (!fs.existsSync(SKILL_SRC)) {
  console.error(`Missing skill definition: ${SKILL_SRC}`);
  process.exitCode = 1;
} else {
  // Fresh output directory so stale files never linger.
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  let count = 0;
  for (const [from, to] of COPY) {
    count += copyTree(path.join(ROOT, from), path.join(OUT, to));
  }

  // Same SKILL.md the repo uses; it already handles the "bundled next to bin/
  // and src/" case, so one definition works in both the repo and the bundle.
  fs.copyFileSync(SKILL_SRC, path.join(OUT, 'SKILL.md'));
  count += 1;

  // assets/ (the README demo GIF) is not bundled, so drop its image reference.
  const bundledReadme = path.join(OUT, 'README.md');
  const readme = fs.readFileSync(bundledReadme, 'utf8');
  fs.writeFileSync(bundledReadme, readme.replace(/^<p align="center"><img src="assets\/[^\n]*\n\n?/m, ''));

  console.log(`Bundled ${count} file(s) into ${OUT}`);
  console.log(`Run it with:  node "${path.join(OUT, 'bin', 'copilot-wrapped')}" --version`);
}