// Fails when a production dependency has a license that is not on the MIT-compatible allow list.
// Run after `npm ci`: node scripts/check-licenses.mjs [--list]
// The production packages are read from package-lock.json (every package not marked as development-only), and each
// license from the installed package.json.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ALLOWED = new Set([
  'MIT', 'MIT-0', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Zlib', 'Apache-2.0', '0BSD', 'BlueOak-1.0.0', 'CC0-1.0', 'Unlicense',
]);

const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const rows = [];
for (const [path, entry] of Object.entries(lock.packages)) {
  if (!path || entry.dev || entry.link) continue;
  let license;
  let name = path.replace(/^.*node_modules\//, '');
  let version = entry.version;
  try {
    const pkg = JSON.parse(readFileSync(join(path, 'package.json'), 'utf8'));
    license = typeof pkg.license === 'string' ? pkg.license : (pkg.license?.type ?? pkg.licenses?.map((l) => l.type).join(' OR ') ?? 'UNKNOWN');
    name = pkg.name ?? name;
    version = pkg.version ?? version;
  } catch {
    // Optional packages for other platforms are not installed; the lock file has their license.
    if (!entry.optional) {
      console.error(`${path} is not installed. Run npm ci first.`);
      process.exit(1);
    }
    license = entry.license ?? 'UNKNOWN';
  }
  rows.push({ name, version, license });
}
rows.sort((a, b) => a.name.localeCompare(b.name));

/** Accepts an SPDX expression when every alternative of an OR, or every part of an AND, is allowed as required. */
function ok(expr) {
  const e = expr.replace(/[()]/g, ' ').trim();
  if (/\sOR\s/.test(e)) return e.split(/\s+OR\s+/).some((x) => ok(x));
  if (/\sAND\s/.test(e)) return e.split(/\s+AND\s+/).every((x) => ok(x));
  return ALLOWED.has(e);
}

if (process.argv.includes('--list')) for (const p of rows) console.log(`${p.name}@${p.version}\t${p.license}`);
const bad = rows.filter((p) => !ok(p.license));
const counts = {};
for (const p of rows) counts[p.license] = (counts[p.license] ?? 0) + 1;
console.log(`Checked ${rows.length} production packages:`, counts);
if (bad.length) {
  console.error('Licenses not on the allow list:');
  for (const p of bad) console.error(`  ${p.name}@${p.version}: ${p.license}`);
  process.exit(1);
}
