/** The one ten-second move used for every finished-cut clip and the gallery's
 * live view: table up, a slow tilt through one full turn, back to table. */
export const TURNTABLE_SECONDS = 10;
const TOP = Math.PI / 2, TILT = 52 * Math.PI / 180;

/** The studio stays put while the stone turns, whoever turns it. */
export function studioLightFrame(spin) {
  const c = Math.cos(spin), s = Math.sin(spin);
  return [c, s, 0, -s, c, 0, 0, 0, 1];
}

// Jewellers' conventions for the way a pointed shape is shown from the table.
const POINT = { heart: -Math.PI / 2, shield: -Math.PI / 2, kite: -Math.PI / 2, pear: Math.PI / 2 };

function convexOutline(vertices) {
  const points = vertices.map(([x, y]) => [x, y]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = list => list.reduce((chain, point) => {
    while (chain.length > 1) {
      const [a, b] = chain.slice(-2);
      if ((b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]) > 1e-12) break;
      chain.pop();
    }
    return [...chain, point];
  }, []).slice(0, -1);
  return [...half(points), ...half(points.reverse())];
}

/** Turn that stands the stone upright at the start: points up or down by
 * convention, every other long shape vertical. Drawings differ in this. */
export function uprightTurn(vertices, shapeKey) {
  const span = axis => vertices.reduce(([low, high], vertex) => [Math.min(low, vertex[axis]), Math.max(high, vertex[axis])], [Infinity, -Infinity]);
  const [x, y] = [span(0), span(1)];
  if (POINT[shapeKey] === undefined) return x[1] - x[0] > (y[1] - y[0]) * 1.02 ? Math.PI / 2 : 0;
  // These outlines carry their weight at the wide end, so the point lies on the
  // side of the box centre away from the outline's centroid.
  const outline = convexOutline(vertices);
  let area = 0, cx = 0, cy = 0;
  outline.forEach(([ax, ay], i) => {
    const [bx, by] = outline[(i + 1) % outline.length], cross = ax * by - bx * ay;
    area += cross; cx += (ax + bx) * cross; cy += (ay + by) * cross;
  });
  const dx = (x[0] + x[1]) / 2 - cx / (3 * area), dy = (y[0] + y[1]) / 2 - cy / (3 * area);
  const tip = Math.round(Math.atan2(dy, dx) / (Math.PI / 2)) * Math.PI / 2;
  return POINT[shapeKey] - tip;
}

/** The same turn in counter-clockwise quarters, 0–3, for turning a flat drawing to match. */
export function uprightQuarters(vertices, shapeKey) {
  return (Math.round(uprightTurn(vertices, shapeKey) / (Math.PI / 2)) % 4 + 4) % 4;
}

/** @param {number} time position in the loop, 0–1; both ends are identical.
 * @param {{start?: number, zoom?: number}} pose the stone's own turn and camera distance. */
export function turntableMoment(time, { start = 0, zoom = 1.04 } = {}) {
  const turn = 2 * Math.PI * time, spin = start + turn;
  const tilt = TILT * (1 - Math.cos(turn)) / 2;
  return {
    // The camera and lights stay in the studio; the stone turns by `spin`.
    yaw: -spin, elevation: TOP - tilt, zoom,
    lightFrame: studioLightFrame(spin),
    // The softbox makes one opposite pass so highlights travel across the crown.
    light: Math.PI / 5 - turn,
  };
}

/** A softbox circling the stone: 24° above the horizon, as in a jeweller's turntable shot. */
export function orbitLight(phase, strength = 4.5) {
  const elevation = .414;
  return [Math.cos(elevation) * Math.sin(phase), -Math.cos(elevation) * Math.cos(phase), Math.sin(elevation), strength];
}
