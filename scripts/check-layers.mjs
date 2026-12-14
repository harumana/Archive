/**
 * Architecture check: `app → features → services → core`.
 *
 * Fails when a module imports from a layer above it (for example a service
 * importing a feature). Same-layer imports are allowed — the domain modules do
 * call each other — but nothing below `src/app/` may import the app layer.
 *
 * Run: npm run check:layers
 */
import fs from 'node:fs';
import path from 'node:path';

const SRC = path.resolve(import.meta.dirname, '..', 'src');
const RANK = { core: 0, services: 1, features: 2, app: 3, root: 4 };

function layerOf(rel) {
  if (rel.startsWith('core/')) return 'core';
  if (rel.startsWith('services/')) return 'services';
  if (rel.startsWith('features/')) return 'features';
  if (rel.startsWith('app/')) return 'app';
  return 'root';
}

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else if (entry.name.endsWith('.js')) out.push(p);
  }
  return out;
}

const files = walk(SRC).filter(f => !f.endsWith(`${path.sep}sw.js`));
const violations = [];

for (const file of files) {
  const rel = path.relative(SRC, file).split(path.sep).join('/');
  const fromRank = RANK[layerOf(rel)];
  if (rel === 'main.js' || rel === 'core/bus.js') continue;
  const text = fs.readFileSync(file, 'utf8');
  for (const m of text.matchAll(/^import\s+(?:\{[^}]*\}|\*\s+as\s+\w+)\s+from\s+'([^']+)';/gm)) {
    const target = path.relative(SRC, path.resolve(path.dirname(file), m[1])).split(path.sep).join('/');
    const toRank = RANK[layerOf(target)];
    if (toRank > fromRank) violations.push(`${rel} → ${target}`);
  }
}

if (violations.length) {
  console.error(`upward imports: ${violations.length}`);
  for (const v of violations) console.error('  ' + v);
  process.exit(1);
}
console.log(`layers ok — app → features → services → core (${files.length} modules)`);
