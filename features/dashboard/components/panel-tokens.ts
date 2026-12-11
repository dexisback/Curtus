// Shared panel/card layout tokens for dashboard styling (constants only, no JSX).

export const PANEL_SHADOW = [
  '0 1px 3px rgba(22,25,37,0.036)',
  '0 14px 40px rgba(112,82,62,0.056)',
  'inset 0 1px 0 rgb(255 255 255 / calc(0.34 * var(--edge-k, 1)))',
].join(',');

export const OUTER_RADIUS = 22;
export const GAP = 14;
export const INNER_RADIUS = OUTER_RADIUS - GAP;
export const SCREW_SIZE = 12;

const midArcRadius = OUTER_RADIUS - GAP / 2;
const corner45Inset = OUTER_RADIUS - midArcRadius / Math.SQRT2;
export const SCREW_INSET = corner45Inset - SCREW_SIZE / 2;
