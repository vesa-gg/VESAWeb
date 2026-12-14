/**
 * SAMPLE Card Collection for the mock-up.
 *
 * The real collection needs one record per final elimination (killer and
 * victim). VESA's match files only hold per-player totals, so there is no
 * real data to build it from yet. This makes a deterministic, clearly fake
 * collection from a card's id so the medallion UI can be designed and
 * tested. Names are invented handles, never real players.
 */

import { VutCard, VutTier, tierFor } from './vut-rating';

export interface VutMedallion {
  victimName: string;
  victimOvr: number | null;
  victimTier: VutTier | null;
  legend: string;
  count: number;
}

export interface VutCollection {
  sample: true;
  medallions: VutMedallion[];
  uniqueEliminated: number;
  totalEliminations: number;
  eliteCount: number;
  mostHunted: VutMedallion | null;
  nemesis: { name: string; count: number } | null;
}

const SAMPLE_HANDLES = [
  'Sample Static', 'Sample Rook', 'Sample Vanta', 'Sample Ember', 'Sample Kestrel', 'Sample Nyx',
  'Sample Quill', 'Sample Halcyon', 'Sample Drift', 'Sample Morrow', 'Sample Pike', 'Sample Lumen',
  'Sample Cinder', 'Sample Wren', 'Sample Basalt', 'Sample Juno', 'Sample Flint', 'Sample Sable',
  'Sample Orbit', 'Sample Tamsin', 'Sample Vesper', 'Sample Rune', 'Sample Corvid', 'Sample Atlas',
];

const SAMPLE_LEGENDS = [
  'wraith', 'bangalore', 'bloodhound', 'gibraltar', 'lifeline', 'pathfinder', 'octane', 'wattson',
  'crypto', 'horizon', 'valkyrie', 'seer', 'ash', 'madmaggie', 'newcastle', 'catalyst', 'alter',
];

/** mulberry32: a tiny seeded PRNG, so a card always gets the same sample. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * A sample collection sized loosely by the card's real kill total, so a
 * high-kill player's sample looks bigger. Counts are invented.
 */
export function sampleCollection(card: VutCard): VutCollection {
  const rand = rng(hash(card.id));
  const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)];
  const target = Math.max(4, Math.min(SAMPLE_HANDLES.length, Math.round(card.raw.kills / 6)));
  const handles = [...SAMPLE_HANDLES].sort(() => rand() - 0.5).slice(0, target);

  const medallions: VutMedallion[] = handles.map((victimName, i) => {
    const unrated = rand() < 0.15;
    const victimOvr = unrated ? null : Math.round(45 + rand() * 52);
    // A few frequent opponents, a long tail of one-offs.
    const count = i < 2 ? 3 + Math.floor(rand() * 5) : 1 + Math.floor(rand() * rand() * 4);
    return { victimName, victimOvr, victimTier: victimOvr === null ? null : tierFor(victimOvr), legend: pick(SAMPLE_LEGENDS), count };
  });
  medallions.sort((a, b) => b.count - a.count || (b.victimOvr ?? 0) - (a.victimOvr ?? 0));

  const nemesisHandle = pick(SAMPLE_HANDLES);
  return {
    sample: true,
    medallions,
    uniqueEliminated: medallions.length,
    totalEliminations: medallions.reduce((s, m) => s + m.count, 0),
    eliteCount: medallions.filter(m => m.victimTier === 'elite').length,
    mostHunted: medallions[0] ?? null,
    nemesis: { name: nemesisHandle, count: 2 + Math.floor(rand() * 5) },
  };
}
