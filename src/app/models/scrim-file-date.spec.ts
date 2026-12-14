import { scrimPlayedDate, scrimUploadSortKey } from './scrim-file-date';

const NOW = new Date('2026-12-13T22:00:00Z');

describe('scrim file dates', () => {
  it('shows the day before the upload date', () => {
    expect(scrimPlayedDate('scrims_2026_07_28_id_21471.json', NOW)).toBe('2026-07-27');
    expect(scrimPlayedDate('scrim_2025_01_01_id_100.json', NOW)).toBe('2024-12-31');
  });

  it('corrects a mistyped future year', () => {
    expect(scrimPlayedDate('scrims_2027_07_27_id_21455.json', NOW)).toBe('2026-07-26');
    expect(scrimUploadSortKey('scrims_2027_07_27_id_21455.json', NOW)).toBe('2026_07_27');
  });

  it('keeps a file uploaded today', () => {
    expect(scrimPlayedDate('scrims_2026_12_13_id_23604.json', NOW)).toBe('2026-12-12');
  });

  it('returns null or empty for names without a date', () => {
    expect(scrimPlayedDate('notes.json', NOW)).toBeNull();
    expect(scrimUploadSortKey('notes.json', NOW)).toBe('');
  });
});
