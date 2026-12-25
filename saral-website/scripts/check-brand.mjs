#!/usr/bin/env node
/**
 * Brand guard: fails if a banned word appears anywhere in the website sources,
 * docs or build output. The banned words are built from character codes so this
 * file never contains them itself.
 */
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const banned = [[116, 111, 114, 117, 115]].map((codes) => String.fromCharCode(...codes));
const pattern = new RegExp(banned.join('|'), 'i');

const targets = ['src', 'public', 'scripts', 'dist', 'README.md', 'IMPLEMENTATION_PLAN.md', 'astro.config.mjs', 'package.json'];
const textExt = new Set(['.astro', '.ts', '.js', '.mjs', '.css', '.html', '.md', '.json', '.svg', '.txt', '.xml', '.webmanifest', '']);

const hits = [];
function scan(path) {
  if (!existsSync(path)) return;
  const stat = statSync(path);
  if (stat.isDirectory()) {
    for (const entry of readdirSync(path)) scan(join(path, entry));
    return;
  }
  const rel = relative(root, path);
  if (pattern.test(rel)) hits.push(`${rel} (file name)`);
  if (!textExt.has(extname(path))) return;
  const lines = readFileSync(path, 'utf8').split('\n');
  lines.forEach((line, i) => {
    if (pattern.test(line)) hits.push(`${rel}:${i + 1}`);
  });
}

for (const target of targets) scan(join(root, target));

if (hits.length) {
  console.error(`\n✖ Brand guard: banned word found in ${hits.length} place(s):`);
  for (const hit of hits.slice(0, 50)) console.error(`  - ${hit}`);
  process.exit(1);
}
console.log('✓ Brand guard: no banned words found.');
