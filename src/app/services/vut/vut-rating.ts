/**
 * VESA Ultimate Team (VUT) card ratings.
 *
 * A card's six face stats are the player's percentile on one measure within
 * the same track and season, mapped onto 40-99. OVR is the weighted mean of
 * the face stats plus a small award bonus, capped at 99. Percentiles keep
 * cards comparable across seasons and tracks of different size.
 *
 * Pure functions: shared by scripts/generate-vut-cards.ts (which writes the
 * card files) and the app (tests, tier lookups).
 */

export type VutTrack = 'open' | 'league';
export type VutTier = 'bronze' | 'silver' | 'gold' | 'elite';
export type VutAward = 'mvp' | 'champion' | 'top-fragger' | 'most-improved';
export type VutStatKey = 'kil' | 'dmg' | 'plc' | 'ast' | 'sur' | 'con';

export const VUT_STAT_KEYS: VutStatKey[] = ['kil', 'dmg', 'plc', 'ast', 'sur', 'con'];

/** Face stat labels and what each is built from (per match). */
export const VUT_STATS: Record<VutStatKey, { label: string; name: string; source: string; weight: number }> = {
  kil: { label: 'KIL', name: 'Kills', source: 'Kills per match', weight: 0.25 },
  dmg: { label: 'DMG', name: 'Damage', source: 'Damage dealt per match', weight: 0.25 },
  plc: { label: 'PLC', name: 'Placement', source: 'Average team placement', weight: 0.2 },
  ast: { label: 'AST', name: 'Assists', source: 'Assists and knocks per match', weight: 0.1 },
  sur: { label: 'SUR', name: 'Survival', source: 'Time alive as a share of the match', weight: 0.1 },
  con: { label: 'CON', name: 'Consistency', source: 'Matches played and steady damage', weight: 0.1 },
};

/** Eligibility, from the feature spec: 12 scrim matches, or 3 league sets. */
export const VUT_THRESHOLDS: Record<VutTrack, { minMatches: number; minSets: number }> = {
  open: { minMatches: 12, minSets: 0 },
  league: { minMatches: 0, minSets: 3 },
};

export const VUT_TIERS: { tier: VutTier; label: string; min: number }[] = [
  { tier: 'elite', label: 'Elite', min: 85 },
  { tier: 'gold', label: 'Gold', min: 75 },
  { tier: 'silver', label: 'Silver', min: 65 },
  { tier: 'bronze', label: 'Bronze', min: 40 },
];

/** Highest-ranked award first: it sets a Special card's frame. */
export const VUT_AWARDS: { award: VutAward; label: string; bonus: number }[] = [
  { award: 'mvp', label: 'Season MVP', bonus: 3 },
  { award: 'champion', label: 'Champion', bonus: 2 },
  { award: 'top-fragger', label: 'Top Fragger', bonus: 1 },
  { award: 'most-improved', label: 'Most Improved', bonus: 1 },
];

export const VUT_MIN_STAT = 40;
export const VUT_MAX_STAT = 99;

export function tierFor(ovr: number): VutTier {
  return (VUT_TIERS.find(t => ovr >= t.min) ?? VUT_TIERS[VUT_TIERS.length - 1]).tier;
}

export function tierLabel(tier: VutTier): string {
  return VUT_TIERS.find(t => t.tier === tier)?.label ?? tier;
}

export function awardLabel(award: VutAward): string {
  return VUT_AWARDS.find(a => a.award === award)?.label ?? award;
}

/** Awards sorted highest-ranked first. */
export function rankAwards(awards: VutAward[]): VutAward[] {
  const order = VUT_AWARDS.map(a => a.award);
  return [...new Set(awards)].sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

/** The highest award's bonus; a second award adds nothing. */
export function awardBonus(awards: VutAward[]): number {
  const top = rankAwards(awards)[0];
  return top ? (VUT_AWARDS.find(a => a.award === top)?.bonus ?? 0) : 0;
}

/**
 * Mid-rank percentile of each value within the pool, 0..1. Equal values
 * get the same percentile; a pool of one is 1.
 */
export function percentiles(values: number[]): number[] {
  const n = values.length;
  if (n === 0) return [];
  if (n === 1) return [1];
  const sorted = [...values].sort((a, b) => a - b);
  const lowerBound = (v: number) => {
    let lo = 0, hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid] < v) lo = mid + 1; else hi = mid;
    }
    return lo;
  };
  const upperBound = (v: number) => {
    let lo = 0, hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid] <= v) lo = mid + 1; else hi = mid;
    }
    return lo;
  };
  return values.map(v => {
    const below = lowerBound(v);
    const equal = upperBound(v) - below;
    return (below + (equal - 1) / 2) / (n - 1);
  });
}

/** stat = 40 + round(59 x percentile) */
export function statFromPercentile(p: number): number {
  const clamped = Math.min(1, Math.max(0, p));
  return VUT_MIN_STAT + Math.round((VUT_MAX_STAT - VUT_MIN_STAT) * clamped);
}

/** OVR = round(sum of w x stat) + award bonus, capped at 99. */
export function overall(stats: Record<VutStatKey, number>, awards: VutAward[] = []): number {
  return withBonus(Math.round(weightedMean(stats)), awards);
}

/** Sum of w x stat, unrounded. */
export function weightedMean(stats: Record<VutStatKey, number>): number {
  return VUT_STAT_KEYS.reduce((sum, k) => sum + VUT_STATS[k].weight * stats[k], 0);
}

/** An OVR plus the award bonus, capped at 99. */
export function withBonus(ovr: number, awards: VutAward[]): number {
  return Math.min(VUT_MAX_STAT, ovr + awardBonus(awards));
}

/**
 * Pool percentile -> OVR anchors. The six stats rise and fall together
 * (good fraggers also deal damage and place well), so the weighted mean
 * spreads almost evenly from 45 to 96 and a straight 85+ cut puts ~20% of
 * players in Elite. Curving OVR by its rank in the pool keeps the spec's
 * tier cut-offs (65 / 75 / 85) while landing roughly 35% Bronze, 30% Silver,
 * 25% Gold and 10% Elite. Face stats are not curved.
 */
export const VUT_OVR_CURVE: [percentile: number, ovr: number][] = [
  [0, 45],
  [0.35, 65],
  [0.65, 75],
  [0.9, 85],
  [1, 97],
];

function interpolate(curve: [number, number][], x: number): number {
  for (let i = 1; i < curve.length; i++) {
    const [x0, y0] = curve[i - 1];
    const [x1, y1] = curve[i];
    if (x <= x1) return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
  }
  return curve[curve.length - 1][1];
}

/** Each base OVR's place in the pool, curved onto VUT_OVR_CURVE (before award bonus). */
export function curveOverall(baseOvrs: number[]): number[] {
  return percentiles(baseOvrs).map(p => Math.round(interpolate(VUT_OVR_CURVE, p)));
}

/** Per-player measures a card is rated from. Higher is better for each. */
export interface VutMeasures {
  killsPerMatch: number;
  damagePerMatch: number;
  /** Negated average placement, so higher is better. */
  negAvgPlacement: number;
  assistsKnocksPerMatch: number;
  survivalShare: number;
  matches: number;
  /** Negated coefficient of variation of per-match damage. */
  negDamageCv: number;
}

/**
 * Face stats for every player in one track-season pool, in input order.
 * CON blends the matches-played and steadiness percentiles equally.
 */
export function rateFaceStats(pool: VutMeasures[]): Record<VutStatKey, number>[] {
  const pct = (pick: (m: VutMeasures) => number) => percentiles(pool.map(pick));
  const kil = pct(m => m.killsPerMatch);
  const dmg = pct(m => m.damagePerMatch);
  const plc = pct(m => m.negAvgPlacement);
  const ast = pct(m => m.assistsKnocksPerMatch);
  const sur = pct(m => m.survivalShare);
  const played = pct(m => m.matches);
  const steady = pct(m => m.negDamageCv);
  return pool.map((_, i) => ({
    kil: statFromPercentile(kil[i]),
    dmg: statFromPercentile(dmg[i]),
    plc: statFromPercentile(plc[i]),
    ast: statFromPercentile(ast[i]),
    sur: statFromPercentile(sur[i]),
    con: statFromPercentile((played[i] + steady[i]) / 2),
  }));
}

/** Coefficient of variation (std / mean); 0 for fewer than two values or a zero mean. */
export function coefficientOfVariation(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  if (mean === 0) return 0;
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance) / mean;
}

// ── Card files (public/data/vut) ────────────────────────────────────────────

export interface VutBestMatch {
  kills: number;
  damage: number;
  placement: number;
  /** ISO date (YYYY-MM-DD) of the session or match day. */
  date: string;
}

export interface VutCard {
  /** `${track}:${season}:${playerId}` */
  id: string;
  playerId: string;
  name: string;
  track: VutTrack;
  season: string;
  ovr: number;
  tier: VutTier;
  /** Highest-ranked award first; the first one sets a Special frame. */
  awards: VutAward[];
  stats: Record<VutStatKey, number>;
  /** Most-played legend (Overstat id), if recorded. */
  legend: string | null;
  team: string | null;
  /** League only: the division played most. */
  division: string | null;
  raw: {
    matches: number;
    /** Scrim nights (open) or match-day sets (league). */
    sets: number;
    kills: number;
    damage: number;
    assists: number;
    knockdowns: number;
    wins: number;
    avgPlacement: number;
    survivalShare: number;
    best: VutBestMatch | null;
  };
}

export interface VutSeasonFile {
  track: VutTrack;
  season: string;
  label: string;
  /** False while the season is still being played (a live preview). */
  final: boolean;
  generatedAt: string;
  eligibility: { minMatches: number; minSets: number };
  /** Players who played but fell under the threshold. */
  ineligible: { playerId: string; name: string; matches: number; sets: number }[];
  cards: VutCard[];
}

export interface VutIndexEntry {
  track: VutTrack;
  season: string;
  label: string;
  final: boolean;
  cards: number;
}

export interface VutIndexFile {
  generatedAt: string;
  seasons: VutIndexEntry[];
}

export function cardId(track: VutTrack, season: string, playerId: string): string {
  return `${track}:${season}:${playerId}`;
}
