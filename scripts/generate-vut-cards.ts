/// <reference types="node" />
/**
 * Generates VESA Ultimate Team (VUT) cards from the data VESA already has:
 *   - Open cards: one per player per Apex (scrim) season, from the
 *     VESA-apex/apex-scrims HuggingFace dataset, seasons from ELO_SEASONS.
 *   - League cards: one per player per league season, from
 *     VESA-apex/apex-league.
 *
 * Writes public/data/vut/<track>-<season>.json (one file per track-season)
 * and public/data/vut/index.json. Ratings, tiers and awards come from
 * src/app/services/vut (shared with the app and its tests).
 *
 * The Card Collection (elimination medallions) is not generated: the match
 * files hold per-player totals only, with no record of who eliminated whom.
 *
 * Run with: npm run generate-vut
 * Downloads are cached in scripts/.scrim-cache/ and scripts/.league-cache/.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadRawScrimSessions } from './scrim-data.js';
import { fetchAllTreePages } from './hf-tree.js';
import { ELO_SEASONS } from '../src/app/services/elo/seasons.js';
import { CURRENT_SEASON } from '../src/app/config/season.js';
import { VutMatchRow, VutSeasonAccumulator } from '../src/app/services/vut/vut-builder.js';
import {
  VUT_THRESHOLDS,
  VUT_TIERS,
  VutIndexEntry,
  VutIndexFile,
  VutSeasonFile,
  VutTrack,
} from '../src/app/services/vut/vut-rating.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_DIR = path.join(__dirname, '..', 'public', 'data', 'vut');
const LEAGUE_CACHE_DIR = path.join(__dirname, '.league-cache');
const ADJUSTMENTS_DIR = path.join(__dirname, 'season-adjustments');
const HF_LEAGUE_TREE_BASE = 'https://huggingface.co/api/datasets/VESA-apex/apex-league/tree/main';
const HF_LEAGUE_RESOLVE_BASE = 'https://huggingface.co/datasets/VESA-apex/apex-league/resolve/main';
const DOWNLOAD_CONCURRENCY = 8;

/** Most Improved needs a real sample this season, not a handful of games. */
const MOST_IMPROVED_MIN_MATCHES: Record<VutTrack, number> = { open: 30, league: 12 };

/** How many of the latest seasons per track to write (older ones add size, not value, for the mock-up). */
const SEASONS_TO_WRITE = Number(process.env['VUT_SEASONS'] ?? 4);

// ── Shared helpers ──────────────────────────────────────────────────────────

/** Strips Overstat's trailing "@tag"/"#tag" decorations from team names. */
function cleanTeamName(name: string | null | undefined): string | null {
  const cleaned = (name ?? '').replace(/(?:\s*[@#]\S+)+$/g, '').trim();
  return cleaned || null;
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

/** One game's player rows, in either file shape. */
function gameRows(game: any): VutMatchRow[] {
  return (game?.teams ?? []).flatMap((team: any) => {
    const teamName = cleanTeamName(team.name ?? team.overall_stats?.name);
    const teamPlacement = num(team.overall_stats?.teamPlacement);
    return (team.player_stats ?? team.players ?? [])
      .filter((p: any) => p.playerId != null || p.player_id != null)
      .map((p: any): VutMatchRow => ({
        playerId: String(p.playerId ?? p.player_id),
        name: String(p.name ?? p.playerName ?? p.player_name ?? ''),
        team: teamName,
        legend: p.characterName ?? p.character ?? null,
        kills: num(p.kills),
        damage: num(p.damageDealt ?? p.damage_dealt),
        assists: num(p.assists),
        knockdowns: num(p.knockdowns),
        placement: num(p.teamPlacement) || teamPlacement,
        survivalTime: num(p.survivalTime ?? p.survival_time),
      }));
  });
}

function writeSeason(file: VutSeasonFile): void {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const out = path.join(OUTPUT_DIR, `${file.track}-${file.season}.json`);
  fs.writeFileSync(out, JSON.stringify(file), 'utf-8');
  const kb = (fs.statSync(out).size / 1024).toFixed(0);
  const tiers = VUT_TIERS.map(t => `${t.label} ${file.cards.filter((c: VutSeasonFile['cards'][number]) => c.tier === t.tier).length}`).join(', ');
  const mvp = file.cards.find(c => c.awards.includes('mvp'));
  console.log(
    `  ${file.track}-${file.season}: ${file.cards.length} cards (${file.ineligible.length} under threshold), ${kb} KB` +
    `\n    ${tiers}${mvp ? ` · MVP ${mvp.name} ${mvp.ovr}` : ''}`
  );
}

// ── Open track (scrims) ─────────────────────────────────────────────────────

async function buildOpen(): Promise<VutSeasonFile[]> {
  const sessions = await loadRawScrimSessions();
  const files: VutSeasonFile[] = [];
  let previousOvr = new Map<string, number>();
  for (const season of ELO_SEASONS) {
    const inSeason = sessions.filter(s => s.date >= season.start && (season.end === null || s.date <= season.end));
    if (!inSeason.length) continue;
    const acc = new VutSeasonAccumulator();
    for (const s of inSeason) {
      for (const game of s.games) acc.addMatch({ setId: s.sessionId, date: s.date, rows: gameRows(game) });
    }
    const file = acc.build({
      track: 'open',
      season: season.key,
      label: season.label,
      final: season.end !== null,
      ...VUT_THRESHOLDS.open,
      previousOvr,
      mostImprovedMinMatches: MOST_IMPROVED_MIN_MATCHES.open,
    });
    files.push(file);
    previousOvr = new Map(file.cards.map(c => [c.playerId, c.ovr]));
  }
  return files;
}

// ── League track ────────────────────────────────────────────────────────────

async function downloadWithCache(url: string, cacheKey: string): Promise<any> {
  const cachePath = path.join(LEAGUE_CACHE_DIR, cacheKey);
  if (fs.existsSync(cachePath)) return JSON.parse(fs.readFileSync(cachePath, 'utf-8'));
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to download ${url}: ${res.status}`);
  const text = await res.text();
  JSON.parse(text);
  fs.mkdirSync(LEAGUE_CACHE_DIR, { recursive: true });
  fs.writeFileSync(cachePath, text, 'utf-8');
  return JSON.parse(text);
}

async function downloadAll(jobs: { url: string; cacheKey: string }[]): Promise<Map<string, any>> {
  const results = new Map<string, any>();
  let index = 0;
  async function worker(): Promise<void> {
    while (index < jobs.length) {
      const job = jobs[index++];
      try {
        results.set(job.cacheKey, await downloadWithCache(job.url, job.cacheKey));
      } catch (e) {
        console.warn(`  Skipping ${job.cacheKey}: ${e}`);
      }
    }
  }
  await Promise.all(Array.from({ length: DOWNLOAD_CONCURRENCY }, worker));
  return results;
}

function isPlayoffsFile(filename: string): boolean {
  const lower = filename.toLowerCase();
  return lower.includes('playoffs') || lower.includes('finals') || lower.includes('_mp');
}

interface TeamAdjustment { excludeFromMp?: boolean; hideFromMpDisplay?: boolean }

function loadSeasonAdjustments(season: string): Record<string, Record<string, TeamAdjustment>> {
  const filePath = path.join(ADJUSTMENTS_DIR, `${season.replace(/^Season_/, 'S')}.json`);
  if (!fs.existsSync(filePath)) return {};
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  delete raw._comment;
  return raw;
}

const normKey = (name: string) => (cleanTeamName(name) ?? '').toLowerCase();

/**
 * Match Point champion's player ids: VESA's MP is a race, so the champion is
 * 1st place in the set's last game (same rule as generate-home-stats.ts),
 * skipping DQ'd and hidden teams from season-adjustments.
 */
function championPlayerIds(games: any[], adj: Record<string, TeamAdjustment>): string[] {
  if (!games.length) return [];
  const last = [...games].sort((a, b) => num(a.game) - num(b.game)).at(-1);
  const skip = new Set(
    Object.entries(adj).filter(([, a]) => a.excludeFromMp || a.hideFromMpDisplay).map(([n]) => normKey(n))
  );
  const winner = (last.teams ?? [])
    .filter((t: any) => !skip.has(normKey(t.name ?? t.overall_stats?.name ?? '')))
    .sort((a: any, b: any) => num(a.overall_stats?.teamPlacement || 99) - num(b.overall_stats?.teamPlacement || 99))[0];
  return (winner?.player_stats ?? []).map((p: any) => p.playerId).filter((id: any) => id != null).map(String);
}

function earliestDate(games: any[]): string {
  const starts = games.map(g => g?.match_start).filter((t): t is number => typeof t === 'number' && t > 0);
  if (!starts.length) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(Math.min(...starts) * 1000));
}

async function buildLeague(): Promise<VutSeasonFile[]> {
  console.log('\nFetching league season list...');
  const top = await fetchAllTreePages(HF_LEAGUE_TREE_BASE);
  const seasons = top
    .filter(e => e.type === 'directory' && /^Season_\d+$/.test(e.path))
    .map(e => e.path)
    .sort((a, b) => parseInt(a.split('_')[1], 10) - parseInt(b.split('_')[1], 10));
  console.log(`${seasons.length} league seasons: ${seasons.join(', ')}`);

  const files: VutSeasonFile[] = [];
  let previousOvr = new Map<string, number>();
  for (const season of seasons) {
    const seasonNum = parseInt(season.split('_')[1], 10);
    const adjustments = loadSeasonAdjustments(season);
    const divisions = (await fetchAllTreePages(`${HF_LEAGUE_TREE_BASE}/${encodeURIComponent(season)}`))
      .filter(e => e.type === 'directory' && /Division_\d+$/.test(e.path))
      .map(e => e.path.split('/').pop()!);

    const acc = new VutSeasonAccumulator();
    const champions = new Set<string>();
    for (const divDir of divisions) {
      const divPath = `${season}/${divDir}`;
      const matchFiles = (await fetchAllTreePages(`${HF_LEAGUE_TREE_BASE}/${encodeURIComponent(divPath)}`))
        .filter(e => e.type === 'file' && e.path.endsWith('.json') && !e.path.includes('_summary'))
        .map(e => e.path.split('/').pop()!);
      const jsons = await downloadAll(matchFiles.map(filename => ({
        url: `${HF_LEAGUE_RESOLVE_BASE}/${encodeURIComponent(divPath)}/${encodeURIComponent(filename)}`,
        cacheKey: `${season}_${divDir}_${filename}`,
      })));
      const division = divDir.replace('Division_', '');
      for (const filename of matchFiles) {
        const json = jsons.get(`${season}_${divDir}_${filename}`);
        const games: any[] = json?.stats?.games ?? json?.games ?? [];
        if (!Array.isArray(games) || !games.length) continue;
        const date = earliestDate(games);
        for (const game of games) acc.addMatch({ setId: `${divDir}/${filename}`, date, division, rows: gameRows(game) });
        if (isPlayoffsFile(filename)) {
          championPlayerIds(games, adjustments[divDir] ?? {}).forEach(id => champions.add(id));
        }
      }
    }
    if (!acc.playerCount) continue;
    const file = acc.build({
      track: 'league',
      season: `season-${seasonNum}`,
      label: `VESA League Season ${seasonNum}`,
      final: seasonNum < CURRENT_SEASON,
      ...VUT_THRESHOLDS.league,
      champions,
      previousOvr,
      mostImprovedMinMatches: MOST_IMPROVED_MIN_MATCHES.league,
    });
    files.push(file);
    previousOvr = new Map(file.cards.map(c => [c.playerId, c.ovr]));
  }
  return files;
}

// ── Main ────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const open = await buildOpen();
  const league = await buildLeague();

  // Every season is rated (Most Improved needs the one before), but only the
  // latest few are written.
  const toWrite = [...open.slice(-SEASONS_TO_WRITE), ...league.slice(-SEASONS_TO_WRITE)];
  fs.rmSync(OUTPUT_DIR, { recursive: true, force: true });
  console.log('\nWriting cards:');
  toWrite.forEach(writeSeason);

  const index: VutIndexFile = {
    generatedAt: new Date().toISOString(),
    seasons: toWrite.map((f): VutIndexEntry => ({
      track: f.track, season: f.season, label: f.label, final: f.final, cards: f.cards.length,
    })),
  };
  fs.writeFileSync(path.join(OUTPUT_DIR, 'index.json'), JSON.stringify(index, null, 2), 'utf-8');
  console.log(`\nWrote ${toWrite.length} season files and index.json to ${OUTPUT_DIR}`);
}

main().catch(e => {
  console.error(e);
  process.exit(1);
});
