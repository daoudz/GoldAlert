/**
 * Verifies the emitted production build in `dist/` is configured for the root custom domain
 * (`https://goldalert.live`, base `/`) and contains no legacy sub-path or github.io URLs.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import assert from 'node:assert/strict';

const DIST_DIR = resolve(process.cwd(), 'dist');
const TEXT_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.webmanifest', '.json', '.svg', '.txt', '.xml']);
const FORBIDDEN = /github\.io|\/GoldAlert\//i;

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...walk(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

const files = walk(DIST_DIR);
assert.ok(files.length > 0, 'dist/ is empty — run npm run build first');

const matches: string[] = [];
let scanned = 0;

for (const file of files) {
  if (!TEXT_EXTS.has(extname(file).toLowerCase())) continue;
  scanned++;
  const content = readFileSync(file, 'utf8');
  const m = content.match(FORBIDDEN);
  if (m) {
    matches.push(`${relative(DIST_DIR, file)}: matched "${m[0]}"`);
  }
}

assert.equal(matches.length, 0, `Forbidden legacy host/path found in dist/:\n${matches.join('\n')}`);

const html = readFileSync(join(DIST_DIR, 'index.html'), 'utf8');
assert.match(html, /<link rel="canonical" href="https:\/\/goldalert\.live\/"\s*\/?>/);
assert.match(html, /src="\/assets\/[^"]+\.js"/);
assert.match(html, /href="\/assets\/[^"]+\.css"/);
assert.match(html, /href="\/manifest\.webmanifest"/);
assert.match(html, /href="\/favicon\.ico"/);
assert.equal(/["']\.\/(assets\/|manifest\.webmanifest)/.test(html), false, 'dist/index.html must use root-based / paths, not ./');

const manifest = JSON.parse(readFileSync(join(DIST_DIR, 'manifest.webmanifest'), 'utf8'));
assert.equal(manifest.start_url, '/');
assert.equal(manifest.scope, '/');
assert.ok(Array.isArray(manifest.icons) && manifest.icons.length > 0);
for (const icon of manifest.icons) {
  assert.ok(String(icon.src).startsWith('/'), `Manifest icon must start with /, got ${icon.src}`);
}

console.log(`verify:build passed (${scanned} emitted files checked in dist/; base="/", canonical="https://goldalert.live/").`);
