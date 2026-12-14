/**
 * VESA scrim data for the ELO scripts: lists the VESA-apex/apex-scrims
 * HuggingFace dataset, downloads each session (cached in scripts/.scrim-cache,
 * gitignored), fixes misdated filenames and turns each file into engine input.
 *
 * Shared by generate-seasonal-elo.ts and eval-elo.ts so both rate exactly the
 * same sessions.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { fetchAllTreePages } from './hf-tree.js';
import type { SessionInput } from '../src/app/services/elo/elo-engine.js';
import type { EloSeason } from '../src/app/services/elo/seasons.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const HF_TREE_URL = 'https://huggingface.co/api/datasets/VESA-apex/apex-scrims/tree/main?limit=1000';
const HF_RESOLVE_BASE = 'https://huggingface.co/datasets/VESA-apex/apex-scrims/resolve/main';
const CACHE_DIR = path.join(__dirname, '.scrim-cache');
const DOWNLOAD_CONCURRENCY = 8;

// ── HuggingFace file index ────────────────────────────────────────────────────

/**
 * Full scrim file list, deduplicated by session id.
 *
 * The dataset has two kinds of duplicates (same session id under two names):
 *  - the Dec 2025 scrim_ → scrims_ uploader rename, and
 *  - older same-scheme timezone double-uploads on adjacent dates.
 * A session counted twice would distort ratings, so unlike the website (which
 * only drops the rename duplicates) we keep exactly one file per session id —
 * the lexicographically last, i.e. the scrims_ copy / the later-dated upload.
 */
async function fetchScrimFileList(): Promise<string[]> {
  const entries = await fetchAllTreePages(HF_TREE_URL);

  const bySessionId = new Map<string, string>();
  for (const e of entries) {
    if (e.type !== 'file' || !/^scrims?_/.test(e.path) || !e.path.endsWith('.json')) continue;
    const id = e.path.match(/_id_(\d+)/)?.[1] ?? e.path;
    const existing = bySessionId.get(id);
    if (!existing || e.path > existing) bySessionId.set(id, e.path);
  }
  return Array.from(bySessionId.values()).sort();
}

function fileDate(filename: string): string {
  const m = filename.match(/(\d{4})_(\d{2})_(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The session's date: the filename's, unless the games' own start times put
 * it more than 2 days away. Then the filename is wrong (e.g. two 2026-07-27
 * sessions were uploaded as scrims_2027_07_27_*), so use the first game's
 * Eastern date. Within 2 days, keep the filename date so boundary sessions
 * don't shift seasons.
 */
function sessionDate(filename: string, games: any[]): string {
  const named = fileDate(filename);
  const starts = games
    .map(g => g?.match_start)
    .filter((t): t is number => typeof t === 'number' && t > 0);
  if (starts.length === 0) return named;
  const firstStart = new Date(Math.min(...starts) * 1000);
  const actual = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(firstStart);
  if (!named || Math.abs(Date.parse(actual) - Date.parse(named)) > 2 * DAY_MS) {
    console.warn(`  ${filename}: filename date ${named || '(none)'} but games started ${actual}; using ${actual}.`);
    return actual;
  }
  return named;
}

function fileSessionId(filename: string): string {
  return filename.match(/_id_(\d+)/)?.[1] ?? filename;
}

async function downloadWithCache(filename: string): Promise<any> {
  const cachePath = path.join(CACHE_DIR, filename);
  if (fs.existsSync(cachePath)) {
    return JSON.parse(fs.readFileSync(cachePath, 'utf-8'));
  }
  const res = await fetch(`${HF_RESOLVE_BASE}/${encodeURIComponent(filename)}`);
  if (!res.ok) throw new Error(`Failed to download ${filename}: ${res.status}`);
  const text = await res.text();
  JSON.parse(text); // validate before caching
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(cachePath, text, 'utf-8');
  return JSON.parse(text);
}

async function downloadAll(filenames: string[]): Promise<Map<string, any>> {
  const results = new Map<string, any>();
  let index = 0;
  let done = 0;
  async function worker(): Promise<void> {
    while (index < filenames.length) {
      const f = filenames[index++];
      try {
        results.set(f, await downloadWithCache(f));
      } catch (e) {
        console.warn(`  Skipping ${f}: ${e}`);
      }
      done++;
      if (done % 100 === 0) console.log(`  fetched ${done}/${filenames.length}...`);
    }
  }
  await Promise.all(Array.from({ length: DOWNLOAD_CONCURRENCY }, worker));
  return results;
}

// ── Transform HF scrim JSON → engine input ────────────────────────────────────

/** Both shapes exist: { stats: { games: [] } } and { games: [] }. */
function gamesOf(json: any): any[] | null {
  const games = json?.stats?.games ?? json?.games;
  return Array.isArray(games) ? games : null;
}

function toSessionInput(filename: string, json: any, date: string): SessionInput | null {
  // Both shapes exist: { stats: { games: [] } } and { games: [] }
  const games: any[] = json?.stats?.games ?? json?.games;
  if (!Array.isArray(games)) {
    console.warn(`  Skipping ${filename}: unexpected shape (keys: ${Object.keys(json ?? {}).join(', ')})`);
    return null;
  }
  return {
    sessionId: fileSessionId(filename),
    date,
    games: games.map(game => ({
      players: (game.teams ?? []).flatMap((team: any) =>
        (team.player_stats ?? []).map((p: any) => ({
          playerId: String(p.playerId),
          name: p.name ?? '',
          placement: p.teamPlacement ?? team.overall_stats?.teamPlacement ?? 0,
          kills: p.kills ?? 0,
          assists: p.assists ?? 0,
          damage: p.damageDealt ?? 0,
          revives: p.revivesGiven ?? 0,
        }))
      ),
    })),
  };
}

/** One session as engine input, plus where it came from. */
export interface LoadedSession extends SessionInput {
  filename: string;
}

/**
 * Every unique scrim session in the dataset as engine input, oldest first.
 * Downloads everything up front: a session's season comes from its date,
 * and a few filenames carry the wrong date (see sessionDate).
 */
export async function loadScrimSessions(): Promise<LoadedSession[]> {
  const raw = await loadRawScrimSessions();
  const sessions: LoadedSession[] = [];
  for (const r of raw) {
    const session = toSessionInput(r.filename, r.json, r.date);
    if (session) sessions.push({ ...session, filename: r.filename });
  }
  return sessions;
}

/** One session's file as downloaded, with its corrected date. */
export interface RawScrimSession {
  filename: string;
  sessionId: string;
  date: string;
  json: any;
  /** The file's games ({ stats: { games } } or { games }); empty if neither. */
  games: any[];
}

/**
 * Every unique scrim session file, oldest first, untransformed: for scripts
 * that need fields the ELO input drops (survival time, legends, knocks).
 */
export async function loadRawScrimSessions(): Promise<RawScrimSession[]> {
  console.log('Fetching scrim file index from HuggingFace...');
  const allFiles = await fetchScrimFileList();
  console.log(`${allFiles.length} unique scrim sessions in dataset.`);
  const jsons = await downloadAll(allFiles);
  const sessions: RawScrimSession[] = [];
  for (const filename of allFiles) {
    const json = jsons.get(filename);
    if (json === undefined) continue;
    const games = gamesOf(json) ?? [];
    sessions.push({ filename, sessionId: fileSessionId(filename), date: sessionDate(filename, games), json, games });
  }
  return sessions.sort((a, b) => a.date.localeCompare(b.date) || a.sessionId.localeCompare(b.sessionId));
}

/** The sessions dated inside a season's window. */
export function sessionsInSeason<T extends SessionInput>(sessions: T[], season: EloSeason): T[] {
  return sessions.filter(s => s.date >= season.start && (season.end === null || s.date <= season.end));
}
