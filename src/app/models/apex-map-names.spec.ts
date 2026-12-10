import { getApexMapDisplayName } from './apex-map-names';

describe('getApexMapDisplayName', () => {
  it('maps known internal names', () => {
    expect(getApexMapDisplayName('mp_rr_district_mu1_night')).toBe('E-District');
    expect(getApexMapDisplayName('mp_rr_olympus_mu1_night')).toBe('Olympus After Dark');
    expect(getApexMapDisplayName('mp_rr_tropic_island_mu2')).toBe('Storm Point');
  });

  it('falls back to the base map for unknown variants', () => {
    expect(getApexMapDisplayName('mp_rr_district_mu2_breach')).toBe('E-District');
    expect(getApexMapDisplayName('mp_rr_desertlands_mu6')).toBe("World's Edge");
    expect(getApexMapDisplayName('mp_rr_divided_moon_mu2_night')).toBe('Broken Moon');
  });

  it('returns an unknown map name unchanged', () => {
    expect(getApexMapDisplayName('mp_rr_new_map_mu1')).toBe('mp_rr_new_map_mu1');
    expect(getApexMapDisplayName('')).toBe('');
  });
});
