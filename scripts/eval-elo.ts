/**
 * Scores the ELO formula against what actually happened, season by season.
 *
 *   npm run eval-elo
 *   npm run eval-elo -- --candidate ratingCarryover=0.5,kStable=40
 *   npm run eval-elo -- --out elo-eval.md
 *
 * Every game is predicted from ratings as they stood before it was played,
 * then compared with the result, so the whole history is an honest test.
 * Only "established" players are scored: seeded from an earlier season or
 * past the provisional games this season. A brand-new player's 1500 says
 * nothing yet.
 *
 * Prediction (is the rating right?)
 *   - Brier skill: how much better the expected outcomes are than always
 *     guessing 0.5 (0% = no better, higher is better).
 *   - Calibration error: average gap between expected and actual outcome,
 *     weighted by bucket (lower is better).
 *   - Pairwise accuracy: for every pair of players in a lobby, does the
 *     higher-rated one do better? 50% is a coin flip. Scored against the
 *     performance outcome the formula uses, and against plain team placement
 *     (a check that doesn't depend on the formula's own scoring).
 *   - Early season: pairwise accuracy in a season's first 14 days, mostly
 *     carried-over ratings; tests ratingCarryover.
 *
 * Baselines (ELO should beat all of these)
 *   - Last season: everyone frozen at their start-of-season rating.
 *   - Recent form: average outcome over the player's last 20 games.
 *   - Coin flip: 50%.
 *
 * Drift and stability (is Apex changing under us?)
 *   - Cap hits: share of player-games at the combat cap (2.5 kill
 *     equivalents) and damage cap (1000). Set so ~20% / 25% hit them on
 *     Season 29; rising shares mean the caps need re-tuning.
 *   - Average damage and kills per player-game.
 *   - Rated players, their rating spread, and weekly top-100 churn.
 *
 * With --candidate, both formulas are scored and compared. Tune on older
 * seasons; only adopt a change that also wins on the newest ones.
 */

import fs from 'fs';
import {
  DEFAULT_ELO_CONFIG,
  EloConfig,
  PlayerRatingState,
  SeasonSeed,
  decayedSeed,
  processGame,
} from '../src/app/services/elo/elo-engine.js';
import { ELO_SEASONS } from '../src/app/services/elo/seasons.js';
import { LoadedSession, loadScrimSessions, sessionsInSeason } from './scrim-data.js';

const FORM_WINDOW = 20;
const EARLY_SEASON_DAYS = 14;
const TOP_N = 100;
// Must match calculatePerformanceScore in elo-engine.ts.
const COMBAT_CAP = 2.5;
const DAMAGE_CAP = 1000;

// ── Metric accumulators ─────────────────────────────────────────────────────

class Pairwise {
  agree = 0;
  pairs = 0;
  /** Adds every pair with different results; tied scores count half. */
  add(scores: number[], results: number[]): void {
    for (let i = 0; i < scores.length; i++) {
      for (let j = i + 1; j < scores.length; j++) {
        const r = results[i] - results[j];
        if (r === 0) continue;
        const s = scores[i] - scores[j];
        this.pairs++;
        if (s === 0) this.agree += 0.5;
        else if (s > 0 === r > 0) this.agree++;
      }
    }
  }
  get accuracy(): number {
    return this.pairs ? this.agree / this.pairs : NaN;
  }
}

interface SeasonMetrics {
  season: string;
  label: string;
  games: number;
  scored: number;
  brier: number;
  brierCoin: number;
  calibration: Map<number, { expected: number; actual: number; n: number }>;
  eloOutcome: Pairwise;
  eloPlacement: Pairwise;
  lastSeasonOutcome: Pairwise;
  formOutcome: Pairwise;
  formPlacement: Pairwise;
  earlyElo: Pairwise;
  playerGames: number;
  combatCapped: number;
  damageCapped: number;
  totalDamage: number;
  totalKills: number;
  rated: number;
  ratedStd: number;
  churn: number[];
}

function newSeasonMetrics(season: string, label: string): SeasonMetrics {
  return {
    season,
    label,
    games: 0,
    scored: 0,
    brier: 0,
    brierCoin: 0,
    calibration: new Map(),
    eloOutcome: new Pairwise(),
    eloPlacement: new Pairwise(),
    lastSeasonOutcome: new Pairwise(),
    formOutcome: new Pairwise(),
    formPlacement: new Pairwise(),
    earlyElo: new Pairwise(),
    playerGames: 0,
    combatCapped: 0,
    damageCapped: 0,
    totalDamage: 0,
    totalKills: 0,
    rated: 0,
    ratedStd: 0,
    churn: [],
  };
}

function brierSkill(m: SeasonMetrics): number {
  return m.brierCoin ? 1 - m.brier / m.brierCoin : NaN;
}

function calibrationError(m: SeasonMetrics): number {
  let gap = 0;
  let n = 0;
  for (const b of m.calibration.values()) {
    gap += Math.abs(b.actual / b.n - b.expected / b.n) * b.n;
    n += b.n;
  }
  return n ? gap / n : NaN;
}

function std(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.sqrt(values.reduce((a, v) => a + (v - mean) ** 2, 0) / (values.length - 1));
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Monday of the ISO week, as YYYY-MM-DD. */
function weekOf(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

// ── Replay ──────────────────────────────────────────────────────────────────

/** Replays every season like generate-seasonal-elo.ts, scoring each game. */
function evaluate(sessions: LoadedSession[], cfg: EloConfig): SeasonMetrics[] {
  const career = new Map<string, { elo: number; effectiveGames: number; lastSeasonIndex: number }>();
  const form = new Map<string, number[]>();
  const results: SeasonMetrics[] = [];

  for (let i = 0; i < ELO_SEASONS.length; i++) {
    const season = ELO_SEASONS[i];
    const inSeason = sessionsInSeason(sessions, season);
    if (inSeason.length === 0) continue;

    const seeds = new Map<string, SeasonSeed>();
    for (const [pid, c] of career) {
      seeds.set(pid, decayedSeed(c.elo, c.effectiveGames, i - c.lastSeasonIndex, cfg));
    }
    const m = newSeasonMetrics(season.key, season.label);
    const state = new Map<string, PlayerRatingState>();
    const earlyEnd = addDays(season.start, EARLY_SEASON_DAYS);
    let week = '';
    let lastTop: Set<string> | null = null;

    const snapshotTop = () => {
      const top = new Set(
        [...state.values()]
          .filter(r => r.gamesPlayed >= cfg.provisionalGames)
          .sort((a, b) => b.elo - a.elo)
          .slice(0, TOP_N)
          .map(r => r.playerId),
      );
      if (lastTop && lastTop.size === TOP_N && top.size === TOP_N) {
        let kept = 0;
        for (const id of top) if (lastTop.has(id)) kept++;
        m.churn.push(1 - kept / TOP_N);
      }
      lastTop = top;
    };

    for (const session of inSeason) {
      const sessionWeek = weekOf(session.date);
      if (week && sessionWeek !== week) snapshotTop();
      week = sessionWeek;

      for (const game of session.games) {
        const byId = new Map(game.players.map(p => [p.playerId, p]));
        const obs: { playerId: string; eloBefore: number; gamesBefore: number; expected: number; outcome: number }[] = [];
        if (!processGame(game, state, session.date, cfg, seeds, o => obs.push(o))) continue;
        m.games++;

        for (const p of byId.values()) {
          m.playerGames++;
          if (p.kills + p.assists * 0.3 >= COMBAT_CAP) m.combatCapped++;
          if (p.damage >= DAMAGE_CAP) m.damageCapped++;
          m.totalDamage += p.damage;
          m.totalKills += p.kills;
        }

        const established = obs.filter(o => seeds.has(o.playerId) || o.gamesBefore >= cfg.provisionalGames);
        for (const o of established) {
          m.scored++;
          m.brier += (o.expected - o.outcome) ** 2;
          m.brierCoin += (0.5 - o.outcome) ** 2;
          const b = Math.min(9, Math.floor(o.expected * 10));
          const bucket = m.calibration.get(b) ?? { expected: 0, actual: 0, n: 0 };
          bucket.expected += o.expected;
          bucket.actual += o.outcome;
          bucket.n++;
          m.calibration.set(b, bucket);
        }

        const elo = established.map(o => o.eloBefore);
        const outcome = established.map(o => o.outcome);
        // Lower placement is better; negate so higher = better like the rest.
        const placement = established.map(o => -(byId.get(o.playerId)?.placement ?? 0));
        const lastSeason = established.map(o => seeds.get(o.playerId)?.elo ?? cfg.initialElo);
        const recent = established.map(o => {
          const h = form.get(o.playerId);
          return h && h.length ? h.reduce((a, b) => a + b, 0) / h.length : 0.5;
        });

        m.eloOutcome.add(elo, outcome);
        m.eloPlacement.add(elo, placement);
        m.lastSeasonOutcome.add(lastSeason, outcome);
        m.formOutcome.add(recent, outcome);
        m.formPlacement.add(recent, placement);
        if (session.date < earlyEnd) m.earlyElo.add(elo, outcome);

        for (const o of obs) {
          const h = form.get(o.playerId) ?? [];
          h.push(o.outcome);
          if (h.length > FORM_WINDOW) h.shift();
          form.set(o.playerId, h);
        }
      }
    }
    snapshotTop();

    const rated = [...state.values()].filter(r => r.gamesPlayed >= cfg.provisionalGames);
    m.rated = rated.length;
    m.ratedStd = std(rated.map(r => r.elo));
    for (const r of state.values()) {
      career.set(r.playerId, { elo: r.elo, effectiveGames: r.effectiveGames, lastSeasonIndex: i });
    }
    results.push(m);
  }
  return results;
}

// ── Report ──────────────────────────────────────────────────────────────────

const pct = (v: number, digits = 1) => (Number.isFinite(v) ? `${(v * 100).toFixed(digits)}%` : '—');
const num = (v: number, digits = 0) => (Number.isFinite(v) ? v.toFixed(digits) : '—');
const short = (label: string) => label.replace('Apex Legends ', '');

function reportTables(rows: SeasonMetrics[]): string[] {
  const lines: string[] = [];
  lines.push(
    '### Prediction',
    '',
    '| Season | Games | Scored | Brier skill | Calibration error | Pairwise (outcome) | Pairwise (placement) | Early season |',
    '|---|---:|---:|---:|---:|---:|---:|---:|',
    ...rows.map(m =>
      `| ${short(m.label)} | ${m.games} | ${m.scored} | ${pct(brierSkill(m))} | ${num(calibrationError(m), 3)} | ${pct(m.eloOutcome.accuracy)} | ${pct(m.eloPlacement.accuracy)} | ${pct(m.earlyElo.accuracy)} |`,
    ),
    '',
    '### Baselines (pairwise accuracy on outcome; placement in brackets)',
    '',
    '| Season | ELO | Last season | Recent form | Coin flip |',
    '|---|---:|---:|---:|---:|',
    ...rows.map(m =>
      `| ${short(m.label)} | ${pct(m.eloOutcome.accuracy)} (${pct(m.eloPlacement.accuracy)}) | ${pct(m.lastSeasonOutcome.accuracy)} | ${pct(m.formOutcome.accuracy)} (${pct(m.formPlacement.accuracy)}) | 50.0% |`,
    ),
    '',
    '### Drift and stability',
    '',
    '| Season | Combat cap hits | Damage cap hits | Avg damage | Avg kills | Rated players | Rating spread (sd) | Weekly top-100 churn |',
    '|---|---:|---:|---:|---:|---:|---:|---:|',
    ...rows.map(m => {
      const churn = m.churn.length ? m.churn.reduce((a, b) => a + b, 0) / m.churn.length : NaN;
      return `| ${short(m.label)} | ${pct(m.combatCapped / m.playerGames)} | ${pct(m.damageCapped / m.playerGames)} | ${num(m.totalDamage / m.playerGames)} | ${num(m.totalKills / m.playerGames, 2)} | ${m.rated} | ${num(m.ratedStd)} | ${pct(churn, 0)} |`;
    }),
    '',
  );
  return lines;
}

function reportComparison(base: SeasonMetrics[], cand: SeasonMetrics[], overrides: Partial<EloConfig>): string[] {
  const diff = (a: number, b: number, digits = 1) => {
    const d = (b - a) * 100;
    return Number.isFinite(d) ? `${d >= 0 ? '+' : ''}${d.toFixed(digits)}` : '—';
  };
  const lines = [
    `### Candidate vs current: ${Object.entries(overrides).map(([k, v]) => `${k}=${v}`).join(', ')}`,
    '',
    'Points of change (percentage points); positive is better except calibration error.',
    '',
    '| Season | Brier skill | Calibration error | Pairwise (outcome) | Pairwise (placement) | Early season |',
    '|---|---:|---:|---:|---:|---:|',
  ];
  for (let i = 0; i < base.length; i++) {
    const a = base[i];
    const b = cand[i];
    lines.push(
      `| ${short(a.label)} | ${diff(brierSkill(a), brierSkill(b))} | ${diff(calibrationError(a), calibrationError(b), 2)} | ${diff(a.eloOutcome.accuracy, b.eloOutcome.accuracy)} | ${diff(a.eloPlacement.accuracy, b.eloPlacement.accuracy)} | ${diff(a.earlyElo.accuracy, b.earlyElo.accuracy)} |`,
    );
  }
  lines.push('', 'Tune on older seasons; adopt a change only if it also wins on the newest ones.', '');
  return lines;
}

// ── Main ────────────────────────────────────────────────────────────────────

function parseArgs(argv: string[]): { candidate: Partial<EloConfig> | null; out: string | null } {
  let candidate: Partial<EloConfig> | null = null;
  let out: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--candidate') {
      candidate = {};
      for (const pair of (argv[++i] ?? '').split(',').filter(Boolean)) {
        const [key, value] = pair.split('=');
        if (!(key in DEFAULT_ELO_CONFIG)) {
          throw new Error(`Unknown config key "${key}". Keys: ${Object.keys(DEFAULT_ELO_CONFIG).join(', ')}`);
        }
        const n = Number(value);
        if (!Number.isFinite(n)) throw new Error(`"${key}" needs a number, got "${value}"`);
        (candidate as Record<string, number>)[key] = n;
      }
    } else if (argv[i] === '--out') {
      out = argv[++i] ?? null;
    }
  }
  return { candidate, out };
}

async function main(): Promise<void> {
  const { candidate, out } = parseArgs(process.argv.slice(2));
  const sessions = await loadScrimSessions();

  const base = evaluate(sessions, DEFAULT_ELO_CONFIG);
  const lines = [
    '## ELO formula evaluation',
    '',
    `${sessions.length} sessions, ${base.reduce((a, m) => a + m.games, 0)} games. ` +
      'Each game is predicted from ratings before it was played; only established players are scored.',
    '',
    ...reportTables(base),
  ];
  if (candidate && Object.keys(candidate).length > 0) {
    const cand = evaluate(sessions, { ...DEFAULT_ELO_CONFIG, ...candidate });
    lines.push(...reportComparison(base, cand, candidate));
  }

  const report = lines.join('\n');
  console.log(`\n${report}`);
  if (out) fs.writeFileSync(out, report + '\n');
  if (process.env['GITHUB_STEP_SUMMARY']) fs.appendFileSync(process.env['GITHUB_STEP_SUMMARY'], report + '\n');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
