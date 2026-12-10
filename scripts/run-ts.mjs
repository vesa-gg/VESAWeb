/**
 * Runs a TypeScript script from scripts/: bundles it with esbuild, then runs
 * the bundle. Replaces `node --loader ts-node/esm`, which breaks on some Node
 * versions (it failed outright on Node 20.16).
 *
 *   node scripts/run-ts.mjs scripts/generate-seasonal-elo.ts [args...]
 *
 * The bundle is written next to the script, so a script's
 * fileURLToPath(import.meta.url) paths (e.g. ../public/data) still resolve.
 * npm packages stay external and load from node_modules.
 */
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import path from 'node:path';

const [entry, ...args] = process.argv.slice(2);
if (!entry) {
  console.error('usage: node scripts/run-ts.mjs <script.ts> [args...]');
  process.exit(2);
}

const outfile = path.join(path.dirname(entry), `.${path.basename(entry, '.ts')}.bundle.mjs`);
await build({
  entryPoints: [entry],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  logLevel: 'error',
});

try {
  const result = spawnSync(process.execPath, [outfile, ...args], { stdio: 'inherit' });
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(outfile, { force: true });
}
