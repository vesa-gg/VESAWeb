/**
 * Copies the generated ELO ratings into Nhost: players.elo, matched by
 * players.overstat_id. Beta: staff can see these values (the league signup
 * sheet reads players.elo).
 *
 *   npm run sync-elo                 dry run: report what would change
 *   npm run sync-elo -- --write      apply it
 *   npm run sync-elo -- --write --force   apply even if a check fails
 *
 * Env: NHOST_ADMIN_SECRET (required). NHOST_SUBDOMAIN / NHOST_REGION default
 * to production (src/environments/environment.prod.ts).
 *
 * The value written is ratings-current.json's priorElo, rounded: the latest
 * rating, pulled toward 1500 for each Apex season the player sat out (see
 * decayedSeed in elo-engine.ts). A player with an elo but no rating (no
 * Overstat link, or never seen in scrims) is set back to null, so stale or
 * test values don't linger.
 *
 * Ratings are recomputed from every scrim on each run, so changing the
 * formula is: edit elo-engine.ts, npm run generate-elo, review, sync.
 *
 * Checks (a failure stops --write unless --force):
 *   - every rating is within 800–2600 and no session is dated in the future
 *   - the ratings file has at least 1000 players
 *   - at most 10% of existing values would be cleared
 *   - existing values move by under 150 points on average
 *
 * With --write, the previous value of every changed row is saved to
 * scripts/.elo-backup/<time>.json first. Restoring one is the same mutation
 * with those values.
 *
 * In GitHub Actions the report is also added to the job summary.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { environment } from '../src/environments/environment.prod.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RATINGS_FILE = path.join(__dirname, '..', 'public', 'data', 'elo', 'ratings-current.json');
const BACKUP_DIR = path.join(__dirname, '.elo-backup');

const ELO_MIN = 800;
const ELO_MAX = 2600;
const MIN_RATED_PLAYERS = 1000;
const MAX_CLEARED_SHARE = 0.1;
const MAX_MEAN_SHIFT = 150;
const PAGE_SIZE = 1000;
const UPDATE_BATCH = 200;

interface RatingsFile {
  generatedAt: string;
  asOfSeason: string | null;
  players: { playerId: string; name: string; priorElo: number; lastPlayed: string }[];
}

interface DbPlayer {
  id: string;
  display_name: string | null;
  overstat_id: string | null;
  elo: number | null;
}

interface Change {
  id: string;
  name: string;
  from: number | null;
  to: number | null;
}

const args = new Set(process.argv.slice(2));
const WRITE = args.has('--write');
const FORCE = args.has('--force');

const subdomain = process.env['NHOST_SUBDOMAIN'] || environment.nhost.subdomain;
const region = process.env['NHOST_REGION'] || environment.nhost.region;
const adminSecret = process.env['NHOST_ADMIN_SECRET'];
const GRAPHQL_URL = `https://${subdomain}.graphql.${region}.nhost.run/v1`;

async function hasura<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(GRAPHQL_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': adminSecret! },
    body: JSON.stringify({ query, variables }),
  });
  const body = (await res.json().catch(() => null)) as { data?: T; errors?: { message: string }[] } | null;
  if (!res.ok || !body?.data || body.errors?.length) {
    const detail = body?.errors?.map(e => e.message).join('; ') ?? `HTTP ${res.status}`;
    throw new Error(`Hasura: ${detail}`);
  }
  return body.data;
}

/** Players that have an Overstat ID or an elo: the only rows a sync can touch. */
async function loadPlayers(): Promise<DbPlayer[]> {
  const all: DbPlayer[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { players } = await hasura<{ players: DbPlayer[] }>(
      `query SyncEloPlayers($limit: Int!, $offset: Int!) {
        players(
          where: { _or: [{ overstat_id: { _is_null: false } }, { elo: { _is_null: false } }] }
          order_by: { id: asc }
          limit: $limit
          offset: $offset
        ) { id display_name overstat_id elo }
      }`,
      { limit: PAGE_SIZE, offset },
    );
    all.push(...players);
    if (players.length < PAGE_SIZE) return all;
  }
}

async function applyChanges(changes: Change[]): Promise<number> {
  let affected = 0;
  for (let i = 0; i < changes.length; i += UPDATE_BATCH) {
    const updates = changes
      .slice(i, i + UPDATE_BATCH)
      .map(c => ({ where: { id: { _eq: c.id } }, _set: { elo: c.to } }));
    const data = await hasura<{ update_players_many: { affected_rows: number }[] }>(
      `mutation SyncElo($updates: [players_updates!]!) {
        update_players_many(updates: $updates) { affected_rows }
      }`,
      { updates },
    );
    affected += data.update_players_many.reduce((sum, r) => sum + r.affected_rows, 0);
  }
  return affected;
}

function median(values: number[]): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

async function main(): Promise<void> {
  if (!adminSecret) {
    throw new Error('NHOST_ADMIN_SECRET is not set.');
  }
  const ratings = JSON.parse(fs.readFileSync(RATINGS_FILE, 'utf-8')) as RatingsFile;
  const today = new Date().toISOString().slice(0, 10);
  const failures: string[] = [];

  // ── Checks on the ratings file ───────────────────────────────────────────
  const outOfRange = ratings.players.filter(p => !(p.priorElo >= ELO_MIN && p.priorElo <= ELO_MAX));
  if (outOfRange.length) {
    failures.push(`${outOfRange.length} rating(s) outside ${ELO_MIN}–${ELO_MAX}, e.g. ${outOfRange[0].name} ${outOfRange[0].priorElo}`);
  }
  // A day of slack for time zones.
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const future = ratings.players.filter(p => p.lastPlayed > tomorrow);
  if (future.length) {
    failures.push(`${future.length} player(s) last played after ${today}, e.g. ${future[0].name} ${future[0].lastPlayed}; a scrim file is misdated`);
  }
  if (ratings.players.length < MIN_RATED_PLAYERS) {
    failures.push(`only ${ratings.players.length} rated players (expected at least ${MIN_RATED_PLAYERS})`);
  }

  const ratingOf = new Map<string, number>();
  for (const p of ratings.players) {
    ratingOf.set(String(p.playerId), Math.round(p.priorElo));
  }

  const targetFor = (p: DbPlayer): number | null =>
    (p.overstat_id ? ratingOf.get(p.overstat_id) : undefined) ?? null;

  // ── Diff against the database ────────────────────────────────────────────
  const players = await loadPlayers();
  const changes: Change[] = [];
  let matched = 0;
  let unchanged = 0;
  for (const p of players) {
    const target = targetFor(p);
    if (target !== null) matched++;
    const current = p.elo === null ? null : Number(p.elo);
    if (current === target) {
      unchanged++;
      continue;
    }
    changes.push({ id: p.id, name: p.display_name ?? p.overstat_id ?? p.id, from: current, to: target });
  }

  const existing = players.filter(p => p.elo !== null).length;
  const added = changes.filter(c => c.from === null);
  const cleared = changes.filter(c => c.to === null);
  const moved = changes.filter(c => c.from !== null && c.to !== null);

  if (existing >= 20 && cleared.length / existing > MAX_CLEARED_SHARE) {
    failures.push(`would clear ${cleared.length} of ${existing} existing values (over ${MAX_CLEARED_SHARE * 100}%)`);
  }
  const meanShift = moved.length
    ? moved.reduce((sum, c) => sum + Math.abs(c.to! - c.from!), 0) / moved.length
    : 0;
  if (moved.length >= 20 && meanShift > MAX_MEAN_SHIFT) {
    failures.push(`existing values would move ${meanShift.toFixed(0)} points on average (limit ${MAX_MEAN_SHIFT})`);
  }

  // ── Report ───────────────────────────────────────────────────────────────
  const written = players.map(targetFor).filter((v): v is number => v !== null);
  const byShift = [...moved].sort((a, b) => (b.to! - b.from!) - (a.to! - a.from!));
  const row = (c: Change) => `| ${c.name.replace(/\|/g, '\\|')} | ${c.from ?? '—'} | ${c.to ?? '—'} | ${c.from !== null && c.to !== null ? (c.to - c.from > 0 ? '+' : '') + (c.to - c.from) : ''} |`;
  const lines = [
    `## ELO sync ${WRITE ? '' : '(dry run)'}`.trim(),
    '',
    `Ratings: \`ratings-current.json\` generated ${ratings.generatedAt} (${ratings.asOfSeason ?? 'no season'}), ${ratings.players.length} rated players.`,
    '',
    '| | Players |',
    '|---|---:|',
    `| Checked (have an Overstat ID or an elo) | ${players.length} |`,
    `| Matched to a rating | ${matched} |`,
    `| New value (was empty) | ${added.length} |`,
    `| Changed value | ${moved.length} |`,
    `| Cleared (no rating) | ${cleared.length} |`,
    `| Unchanged | ${unchanged} |`,
    '',
    written.length
      ? `Values after sync: min ${Math.min(...written)}, median ${median(written)}, max ${Math.max(...written)}.`
      : 'No values to write.',
    moved.length ? `Changed values moved ${meanShift.toFixed(1)} points on average.` : '',
    '',
  ];
  if (moved.length) {
    lines.push('Biggest moves:', '', '| Player | From | To | Change |', '|---|---:|---:|---:|');
    const top = [...byShift.slice(0, 5), ...byShift.slice(-5).reverse()].filter((c, i, a) => a.indexOf(c) === i);
    lines.push(...top.map(row), '');
  }
  if (cleared.length) {
    lines.push('Cleared:', '', '| Player | From | To | Change |', '|---|---:|---:|---:|', ...cleared.slice(0, 10).map(row), '');
  }
  lines.push(failures.length ? `**Checks failed:**\n${failures.map(f => `- ${f}`).join('\n')}` : 'All checks passed.', '');

  const report = lines.join('\n');
  console.log(report);
  if (process.env['GITHUB_STEP_SUMMARY']) {
    fs.appendFileSync(process.env['GITHUB_STEP_SUMMARY'], report + '\n');
  }
  if (process.env['ELO_SYNC_REPORT']) {
    fs.writeFileSync(process.env['ELO_SYNC_REPORT'], report + '\n');
  }

  if (!WRITE) {
    if (failures.length) process.exitCode = 1;
    return;
  }
  if (failures.length && !FORCE) {
    console.error('Not writing: checks failed (use --force to override).');
    process.exitCode = 1;
    return;
  }
  if (changes.length === 0) {
    console.log('Nothing to write.');
    return;
  }

  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const backupFile = path.join(BACKUP_DIR, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(
    backupFile,
    JSON.stringify({ ratingsGeneratedAt: ratings.generatedAt, previous: changes.map(c => ({ id: c.id, elo: c.from })) }, null, 2),
  );
  console.log(`Previous values saved to ${backupFile}`);

  const affected = await applyChanges(changes);
  console.log(`Updated ${affected} player row(s).`);
  if (affected !== changes.length) {
    throw new Error(`Expected ${changes.length} updates, Hasura reported ${affected}.`);
  }
}

main().catch(err => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
