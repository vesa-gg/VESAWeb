/**
 * Mapping of Apex Legends internal map names to display names.
 * Internal names sourced from https://apexlegends.wiki.gg/wiki/Map
 *
 * Variant suffixes (`_mu<n>` map update, `_hu` health update, `_holiday`,
 * `_breach`) all resolve to the base map — only the `_night` variants are
 * surfaced under their own display name. E-District is a night map already,
 * so its `_night` variant stays "E-District".
 *
 * A variant missing from this table falls back to its base map (see
 * getApexMapDisplayName), so a new map update shows a readable name instead
 * of the internal one.
 */
export const APEX_MAP_NAMES: Record<string, string> = {
  // Kings Canyon
  'mp_rr_canyonlands_staging':        'Firing Range',
  'mp_rr_canyonlands':                'Kings Canyon', // base, for unlisted variants
  'mp_rr_canyonlands_64k_x_64k':      'Kings Canyon',
  'mp_rr_canyonlands_mu1':            'Kings Canyon',
  'mp_rr_canyonlands_mu1_night':      'Kings Canyon After Dark',
  'mp_rr_canyonlands_mu2':            'Kings Canyon',
  'mp_rr_canyonlands_mu3':            'Kings Canyon',
  'mp_rr_canyonlands_hu':             'Kings Canyon',
  'mp_rr_freedm_skulltown':           'Kings Canyon',

  // World's Edge
  'mp_rr_desertlands':                "World's Edge", // base, for unlisted variants
  'mp_rr_desertlands_64k_x_64k':      "World's Edge",
  'mp_rr_desertlands_holiday':        "World's Edge",
  'mp_rr_desertlands_hu':             "World's Edge",
  'mp_rr_desertlands_hu_breach':      "World's Edge",
  'mp_rr_desertlands_mu1':            "World's Edge",
  'mp_rr_desertlands_mu2':            "World's Edge",
  'mp_rr_desertlands_mu3':            "World's Edge",
  'mp_rr_desertlands_mu4':            "World's Edge",
  'mp_rr_desertlands_mu5':            "World's Edge",

  // Olympus
  'mp_rr_olympus':                    'Olympus',
  'mp_rr_olympus_mu1':                'Olympus',
  'mp_rr_olympus_mu1_night':          'Olympus After Dark',
  'mp_rr_olympus_mu2':                'Olympus',
  'mp_rr_olympus_mu3':                'Olympus',
  'mp_rr_olympus_mu3_breach':         'Olympus',

  // Storm Point
  'mp_rr_tropic_island':              'Storm Point',
  'mp_rr_tropic_island_mu1':          'Storm Point',
  'mp_rr_tropic_island_mu2':          'Storm Point',
  'mp_rr_tropic_island_mu2_landscape':'Storm Point',
  'mp_rr_tropic_island_mu2_landscape_breach':'Storm Point',

  // Broken Moon
  'mp_rr_divided_moon':               'Broken Moon',
  'mp_rr_divided_moon_mu1':           'Broken Moon',

  // E-District
  'mp_rr_district':                   'E-District',
  'mp_rr_district_mu1':               'E-District',
  'mp_rr_district_mu1_breach':        'E-District',
  'mp_rr_district_mu1_night':         'E-District',

  // Mixtape / Arenas
  'mp_rr_party_crasher':              'Party Crasher',
  'mp_rr_arena_phase_runner':         'Phase Runner',
  'mp_rr_aqueduct':                   'Overflow',
  'mp_rr_arena_skygarden':            'Encore',
  'mp_rr_arena_habitat':              'Habitat 4',
  'mp_rr_arena_composite':            'Drop-Off',
};

/** Trailing variant segments that don't change which map it is. */
const VARIANT_SUFFIX = /_(mu\d+|hu|holiday|breach|night|landscape)$/;

export function getApexMapDisplayName(internalName: string): string {
  let name = internalName;
  while (true) {
    const known = APEX_MAP_NAMES[name];
    if (known) return known;
    const base = name.replace(VARIANT_SUFFIX, '');
    if (base === name) return internalName;
    name = base;
  }
}
