/**
 * The VUT card silhouette: a shield with a raised centre tab, curved
 * shoulders, straight sides and a tapered, rounded point. Coordinates are
 * 0..1 of the box (SVG clipPathUnits="objectBoundingBox"), so the same path
 * clips the tier rim and the inset face at any card size.
 */
export const VUT_SHIELD_PATH = [
  'M0.11,0.04',
  'L0.38,0.04 Q0.405,0.04 0.42,0.02 L0.43,0.008 Q0.44,0 0.455,0',
  'L0.545,0 Q0.56,0 0.57,0.008 L0.58,0.02 Q0.595,0.04 0.62,0.04',
  'L0.89,0.04 Q1,0.04 1,0.12',
  'L1,0.735 Q1,0.79 0.95,0.82',
  'L0.56,0.986 Q0.5,1.012 0.44,0.986',
  'L0.05,0.82 Q0,0.79 0,0.735',
  'L0,0.12 Q0,0.04 0.11,0.04 Z',
].join(' ');

let nextId = 0;

/** A document-unique clipPath id for one card or pack. */
export function vutClipId(): string {
  return `vut-shield-${++nextId}`;
}
