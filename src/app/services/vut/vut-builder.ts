/**
 * Builds one track-season's VUT cards from per-match player rows.
 *
 * Feed every match with addMatch(), then call build(). Pure and
 * synchronous, so scripts/generate-vut-cards.ts and the tests drive it the
 * same way.
 */

import {
  VUT_STAT_KEYS,
  VutAward,
  VutBestMatch,
  VutCard,
  VutMeasures,
  VutSeasonFile,
  VutTrack,
  cardId,
  coefficientOfVariation,
  curveOverall,
  rankAwards,
  rateFaceStats,
  tierFor,
  weightedMean,
  withBonus,
} from './vut-rating.js';

/** One player's line in one match (one Apex game). */
export interface VutMatchRow {
  playerId: string;
  name: string;
  team: string | null;
  legend: string | null;
  kills: number;
  damage: number;
  assists: number;
  knockdowns: number;
  placement: number;
  /** Seconds alive this match. */
  survivalTime: number;
}

export interface VutMatchInput {
  /** Scrim session id or league match-day file: one "set". */
  setId: string;
  /** ISO date (YYYY-MM-DD). */
  date: string;
  division?: string | null;
  rows: VutMatchRow[];
}

interface PlayerAcc {
  playerId: string;
  name: string;
  matches: number;
  sets: Set<string>;
  kills: number;
  damage: number;
  assists: number;
  knockdowns: number;
  wins: number;
  placementSum: number;
  survivalShareSum: number;
  damages: number[];
  legends: Map<string, number>;
  teams: Map<string, number>;
  divisions: Map<string, number>;
  /** Latest date played in each division, to break ties toward the most recent. */
  divisionLast: Map<string, string>;
  best: VutBestMatch | null;
}

export interface VutBuildOptions {
  track: VutTrack;
  season: string;
  label: string;
  final: boolean;
  minMatches: number;
  minSets: number;
  /** Players on the league's Match Point champion teams. */
  champions?: Set<string>;
  /** Last season's OVR on this track, for Most Improved. */
  previousOvr?: Map<string, number>;
  /** Fewest matches to be considered for Most Improved. */
  mostImprovedMinMatches?: number;
  generatedAt?: string;
}

function bump(map: Map<string, number>, key: string | null | undefined, by = 1): void {
  if (!key) return;
  map.set(key, (map.get(key) ?? 0) + by);
}

/** The division played most; ties go to the one played most recently. */
export function mainDivision(counts: Map<string, number>, last: Map<string, string>): string | null {
  let best: string | null = null;
  for (const [k, c] of counts) {
    if (best === null) { best = k; continue; }
    const bc = counts.get(best)!;
    const newer = (last.get(k) ?? '') > (last.get(best) ?? '');
    if (c > bc || (c === bc && newer)) best = k;
  }
  return best;
}

function topKey(map: Map<string, number>): string | null {
  let best: string | null = null;
  let bestCount = -1;
  for (const [k, c] of map) {
    if (c > bestCount || (c === bestCount && best !== null && k < best)) {
      best = k;
      bestCount = c;
    }
  }
  return best;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

export class VutSeasonAccumulator {
  private players = new Map<string, PlayerAcc>();

  addMatch(match: VutMatchInput): void {
    const rows = match.rows.filter(r => r.playerId);
    if (!rows.length) return;
    // A match's length is the longest anyone stayed alive in it.
    const length = Math.max(1, ...rows.map(r => r.survivalTime || 0));
    for (const r of rows) {
      let p = this.players.get(r.playerId);
      if (!p) {
        p = {
          playerId: r.playerId, name: r.name, matches: 0, sets: new Set(),
          kills: 0, damage: 0, assists: 0, knockdowns: 0, wins: 0,
          placementSum: 0, survivalShareSum: 0, damages: [],
          legends: new Map(), teams: new Map(), divisions: new Map(), divisionLast: new Map(), best: null,
        };
        this.players.set(r.playerId, p);
      }
      if (r.name) p.name = r.name; // latest name wins
      p.matches++;
      p.sets.add(match.setId);
      p.kills += r.kills;
      p.damage += r.damage;
      p.assists += r.assists;
      p.knockdowns += r.knockdowns;
      if (r.placement === 1) p.wins++;
      p.placementSum += r.placement > 0 ? r.placement : 20;
      p.survivalShareSum += Math.min(1, (r.survivalTime || 0) / length);
      p.damages.push(r.damage);
      bump(p.legends, r.legend);
      bump(p.teams, r.team);
      bump(p.divisions, match.division ?? null);
      if (match.division && (p.divisionLast.get(match.division) ?? '') < match.date) {
        p.divisionLast.set(match.division, match.date);
      }
      const b = p.best;
      if (!b || r.kills > b.kills || (r.kills === b.kills && r.damage > b.damage)) {
        p.best = { kills: r.kills, damage: r.damage, placement: r.placement, date: match.date };
      }
    }
  }

  get playerCount(): number {
    return this.players.size;
  }

  build(opts: VutBuildOptions): VutSeasonFile {
    const all = [...this.players.values()];
    const eligible = all.filter(p => p.matches >= opts.minMatches && p.sets.size >= opts.minSets);
    const ineligible = all
      .filter(p => !eligible.includes(p))
      .map(p => ({ playerId: p.playerId, name: p.name, matches: p.matches, sets: p.sets.size }))
      .sort((a, b) => b.matches - a.matches || a.name.localeCompare(b.name));

    const measures: VutMeasures[] = eligible.map(p => ({
      killsPerMatch: p.kills / p.matches,
      damagePerMatch: p.damage / p.matches,
      negAvgPlacement: -(p.placementSum / p.matches),
      assistsKnocksPerMatch: (p.assists + p.knockdowns) / p.matches,
      survivalShare: p.survivalShareSum / p.matches,
      matches: p.matches,
      negDamageCv: -coefficientOfVariation(p.damages),
    }));
    const faces = rateFaceStats(measures);
    // MVP and the curve use the unrounded weighted mean, so near-ties stay apart.
    const baseOvr = faces.map(f => weightedMean(f));
    const curved = curveOverall(baseOvr);

    // Awards.
    const awards = eligible.map(() => [] as VutAward[]);
    if (eligible.length) {
      const maxOvr = Math.max(...baseOvr);
      baseOvr.forEach((o, i) => { if (o === maxOvr) awards[i].push('mvp'); });
      const maxKills = Math.max(...eligible.map(p => p.kills));
      eligible.forEach((p, i) => { if (p.kills === maxKills && maxKills > 0) awards[i].push('top-fragger'); });
      if (opts.champions) {
        eligible.forEach((p, i) => { if (opts.champions!.has(p.playerId)) awards[i].push('champion'); });
      }
      if (opts.previousOvr && opts.previousOvr.size) {
        const minM = opts.mostImprovedMinMatches ?? 0;
        let bestGain = 0;
        const gains = eligible.map((p, i) => {
          const prev = opts.previousOvr!.get(p.playerId);
          return prev === undefined || p.matches < minM ? -Infinity : curved[i] - prev;
        });
        bestGain = Math.max(0, ...gains.filter(g => Number.isFinite(g)));
        if (bestGain > 0) gains.forEach((g, i) => { if (g === bestGain) awards[i].push('most-improved'); });
      }
    }

    const cards: VutCard[] = eligible.map((p, i) => {
      const ranked = rankAwards(awards[i]);
      const ovr = withBonus(curved[i], ranked);
      return {
        id: cardId(opts.track, opts.season, p.playerId),
        playerId: p.playerId,
        name: p.name,
        track: opts.track,
        season: opts.season,
        ovr,
        tier: tierFor(ovr),
        awards: ranked,
        stats: Object.fromEntries(VUT_STAT_KEYS.map(k => [k, faces[i][k]])) as VutCard['stats'],
        legend: topKey(p.legends),
        team: topKey(p.teams),
        division: mainDivision(p.divisions, p.divisionLast),
        raw: {
          matches: p.matches,
          sets: p.sets.size,
          kills: p.kills,
          damage: Math.round(p.damage),
          assists: p.assists,
          knockdowns: p.knockdowns,
          wins: p.wins,
          avgPlacement: round1(p.placementSum / p.matches),
          survivalShare: round3(p.survivalShareSum / p.matches),
          best: p.best,
        },
      };
    });
    cards.sort((a, b) => b.ovr - a.ovr || b.raw.kills - a.raw.kills || a.name.localeCompare(b.name));

    return {
      track: opts.track,
      season: opts.season,
      label: opts.label,
      final: opts.final,
      generatedAt: opts.generatedAt ?? new Date().toISOString(),
      eligibility: { minMatches: opts.minMatches, minSets: opts.minSets },
      ineligible,
      cards,
    };
  }
}
