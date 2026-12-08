// Token Launch Radar entrypoint (Node 22, standard library only).
// Reads the sealed DefiLlama snapshot from /input/snapshot.json (or --input), executes the shared
// empirical-comps valuation and farm-plan model in dashboard/model.js, writes /output/board.json
// and /output/data.js, copies dashboard/ and screenshots/ to /output, and builds /output/dossier.json.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const require = createRequire(import.meta.url);
const model = require('./dashboard/model.js');

const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function getArg(name: string, fallback: string): string {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && idx + 1 < process.argv.length) return process.argv[idx + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

function validateBoard(board: any[], snapshot: any): string | null {
  if (!Array.isArray(board) || board.length < 100 || board.length > 4000) {
    return `board must hold 100..4000 rows, got ${Array.isArray(board) ? board.length : 'non-array'}`;
  }
  const known = new Set(snapshot.protocols.map((p: any) => p.slug));
  const seen = new Set<string>();
  const distinctValues = new Set<number>();
  let prevVal = Infinity;

  for (let i = 0; i < board.length; i++) {
    const r = board[i];
    if (!known.has(r.slug)) return `unknown slug ${r.slug}`;
    if (seen.has(r.slug)) return `duplicate slug ${r.slug}`;
    seen.add(r.slug);
    if (r.rank !== i + 1) return `rank mismatch at ${i}: got ${r.rank}`;
    if (typeof r.name !== 'string' || r.name.trim().length < 1 || r.name.trim().length > 200) return `invalid name at ${r.slug}`;
    if (!Number.isInteger(r.implied_value_usd) || r.implied_value_usd < 1 || r.implied_value_usd > 1e14) {
      return `invalid implied_value_usd at ${r.slug}: ${r.implied_value_usd}`;
    }
    if (r.implied_value_usd > prevVal) return `non-monotonic implied_value_usd at rank ${r.rank}`;
    prevVal = r.implied_value_usd;
    distinctValues.add(r.implied_value_usd);
    if (!Array.isArray(r.farm_steps) || r.farm_steps.length < 3 || r.farm_steps.length > 12) {
      return `invalid farm_steps count at ${r.slug}`;
    }
    for (const step of r.farm_steps) {
      const len = typeof step === 'string' ? step.trim().length : 0;
      if (len < 20 || len > 600) return `farm_step length ${len} out of [20,600] at ${r.slug}`;
    }
  }
  if (distinctValues.size < 2) return 'implied_value_usd values are constant';
  for (const w of snapshot.watchlist) {
    if (!seen.has(w)) return `missing watchlist slug ${w}`;
  }
  return null;
}

function copyDir(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const p = join(from, name);
    if (!statSync(p).isFile()) continue;
    copyFileSync(p, join(to, name));
    copied.push(name);
  }
  return copied;
}

const inputArg = getArg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token-radar: missing snapshot at ${inputFile}\n`);
  process.exit(2);
}

const outDir = getArg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const snapshot = JSON.parse(readFileSync(inputFile, 'utf8'));
const { board, radar } = model.buildRadarModel(snapshot);

const err = validateBoard(board, snapshot);
if (err !== null) {
  process.stderr.write(`token-radar: validation error: ${err}\n`);
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
const boardJson = `${JSON.stringify({ rows: board })}\n`;
writeFileSync(join(outDir, 'board.json'), boardJson);
const safeSnap = JSON.stringify(snapshot).replace(/</g, '\\u003c');
const safeSeal = JSON.stringify(radar.seal).replace(/</g, '\\u003c');
writeFileSync(join(outDir, 'data.js'), `window.SNAPSHOT = ${safeSnap};\nwindow.BOARD_SEAL = ${safeSeal};\n`);

const dashFiles = copyDir(join(here, 'dashboard'), join(outDir, 'dashboard'));
const shotFiles = copyDir(join(here, 'screenshots'), join(outDir, 'screenshots'));

if (process.argv.includes('--skip-dossier')) {
  process.stdout.write(`token-radar: generated board (${board.length} rows) and data.js in ${outDir} (dossier skipped)\n`);
  process.exit(0);
}

if (shotFiles.length < 3 || shotFiles.length > 4) {
  process.stderr.write(`token-radar: screenshots/ needs 3..4 images, found ${shotFiles.length}\n`);
  process.exit(1);
}
for (const name of shotFiles) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token-radar: invalid screenshot filename ${name}\n`);
    process.exit(1);
  }
}

const dossier = buildDossier(outDir, {
  text_max_bytes: TEXT_MAX_BYTES,
  screenshots: SCREENSHOT_CAPS,
  dashboard: { max_files: 400, max_bytes: 4_194_304 },
});
writeFileSync(join(outDir, 'dossier.json'), dossier);

process.stdout.write(
  `token-radar: ${radar.audit.total_snapshot} snapshot -> ${radar.audit.ranked_pre_token} pre-token (${radar.audit.watchlist_count} watchlist + ${radar.audit.off_wl_large_count} off-wl + ${radar.audit.early_count} early), ${radar.audit.live_tokens} live comps, ${radar.audit.excluded_derivatives} filtered\n` +
  `token-radar: wrote board.json, data.js, dashboard (${dashFiles.length} files), screenshots (${shotFiles.length} files), dossier.json (${Buffer.byteLength(dossier)} bytes)\n`,
);
