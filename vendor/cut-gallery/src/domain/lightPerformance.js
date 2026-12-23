import { refractiveIndexAt } from "./opticsSpectrum.js";

/** Relative, deterministic light-performance readings for a convex polished cut.
 * They compare proportions of one design under one lamp and one observer; they
 * are not a laboratory grade and say nothing about rough, polish or colour.
 *
 * Light: the upper hemisphere, half uniform and half weighted toward overhead.
 * Observer: above the table with a head that hides about 12° around the view.
 * Face-up averages a 5° wobble (two eyes, a moving hand); a single exact axis
 * would reward proportions that only work at one coincidental angle. */
const HEAD_INNER = Math.cos(8 * Math.PI / 180), HEAD_OUTER = Math.cos(16 * Math.PI / 180);
const MAX_BOUNCES = 20;
const CUTOFF = .02;

/** Sunflower points cover any outline evenly without favouring its symmetry axes. */
const disc = (count) => Array.from({ length: count }, (_, index) => {
  const radius = 1.42 * Math.sqrt((index + .5) / count), angle = index * 2.399963229728653;
  return [radius * Math.cos(angle), radius * Math.sin(angle)];
});
const GRIDS = { fast: disc(110), search: disc(190), full: disc(420) };

function fresnel(cosine, ior) { // inside to air; below the critical angle only
  const outside = Math.sqrt(Math.max(0, 1 - ior * ior * (1 - cosine * cosine)));
  const parallel = (cosine - ior * outside) / (cosine + ior * outside);
  const perpendicular = (ior * cosine - outside) / (ior * cosine + outside);
  return (parallel * parallel + perpendicular * perpendicular) / 2;
}

/** Trace one parallel view and return its energy sums. */
function traceView(planes, view, grid, ior, spread) {
  const count = planes.length / 4, size = planes.length;
  const [vx, vy, vz] = view; // unit vector toward the observer
  // A right-handed frame whose first axis stays horizontal.
  const flat = Math.hypot(vx, vy);
  const [ux, uy] = flat > 1e-9 ? [-vy / flat, vx / flat] : [1, 0];
  const wx = -uy * vz, wy = ux * vz, wz = uy * vx - ux * vy;
  let rays = 0, returned = 0, leaked = 0, head = 0, fire = 0, square = 0;
  const lo = ior - spread / 2, hi = ior + spread / 2;
  for (const [a, b] of grid) {
    let x = 4 * vx + a * ux + b * wx, y = 4 * vy + a * uy + b * wy, z = 4 * vz + b * wz;
    let near = -Infinity, far = Infinity, face = -1;
    for (let i = 0, p = 0; i < count; i++, p += 4) {
      const cosine = -(planes[p] * vx + planes[p + 1] * vy + planes[p + 2] * vz);
      const gap = planes[p + 3] - planes[p] * x - planes[p + 1] * y - planes[p + 2] * z;
      if (Math.abs(cosine) < 1e-9) { if (gap < 0) { face = -1; near = Infinity; far = 0; break; } continue; }
      const t = gap / cosine;
      if (cosine < 0) { if (t > near) { near = t; face = p; } } else if (t < far) far = t;
      if (near > far) break;
    }
    if (near > far || face < 0) continue;
    rays++;
    x -= near * vx; y -= near * vy; z -= near * vz;
    let nx = planes[face], ny = planes[face + 1], nz = planes[face + 2];
    const cosI = nx * vx + ny * vy + nz * vz;
    // Three directions share the face path of the central index; the outer two measure fire.
    const enter = (index) => {
      const eta = 1 / index, cosT = Math.sqrt(1 - eta * eta * (1 - cosI * cosI)), k = eta * cosI - cosT;
      return [-eta * vx + k * nx, -eta * vy + k * ny, -eta * vz + k * nz];
    };
    let [dx, dy, dz] = enter(ior);
    const outer = spread > 0 ? [enter(lo), enter(hi)] : null;
    const cosT = -(dx * nx + dy * ny + dz * nz);
    let energy = 1 - fresnel(cosT, ior), local = 0;
    for (let bounce = 0; bounce < MAX_BOUNCES && energy > CUTOFF; bounce++) {
      let distance = Infinity, exit = 0;
      for (let p = 0; p < size; p += 4) {
        const a = planes[p], b = planes[p + 1], c = planes[p + 2], cosine = a * dx + b * dy + c * dz;
        if (cosine <= 1e-7) continue;
        const gap = planes[p + 3] - a * x - b * y - c * z;
        // Comparing products spares a division for every plane that is not nearer.
        if (gap < distance * cosine) { distance = gap > 0 ? gap / cosine : 0; exit = p; }
      }
      if (distance === Infinity) break;
      x += distance * dx; y += distance * dy; z += distance * dz;
      nx = planes[exit]; ny = planes[exit + 1]; nz = planes[exit + 2];
      const cosine = nx * dx + ny * dy + nz * dz;
      if (ior * ior * (1 - cosine * cosine) < 1) {
        const reflected = fresnel(cosine, ior), share = energy * (1 - reflected);
        const cosO = Math.sqrt(1 - ior * ior * (1 - cosine * cosine)), k = cosO - ior * cosine;
        const ox = ior * dx + k * nx, oy = ior * dy + k * ny, oz = ior * dz + k * nz;
        if (oz <= 0) leaked += share;
        else {
          const shade = Math.min(1, Math.max(0, (ox * vx + oy * vy + oz * vz - HEAD_OUTER) / (HEAD_INNER - HEAD_OUTER)));
          head += share * shade;
          const light = share * (1 - shade) * (.5 + .5 * oz);
          local += light;
          if (outer) {
            const out = outer.map((d, side) => {
              const index = side ? hi : lo, c = nx * d[0] + ny * d[1] + nz * d[2], inside = 1 - index * index * (1 - c * c);
              if (inside <= 0 || c <= 0) return null;
              const m = Math.sqrt(inside) - index * c;
              return [index * d[0] + m * nx, index * d[1] + m * ny, index * d[2] + m * nz];
            });
            if (out[0] && out[1]) {
              const dot = out[0][0] * out[1][0] + out[0][1] * out[1][1] + out[0][2] * out[1][2];
              fire += light * Math.min(12, Math.acos(Math.min(1, dot)) * 180 / Math.PI);
            }
          }
        }
        energy *= reflected;
      }
      dx -= 2 * cosine * nx; dy -= 2 * cosine * ny; dz -= 2 * cosine * nz;
      if (outer) for (const d of outer) {
        const c = 2 * (nx * d[0] + ny * d[1] + nz * d[2]);
        d[0] -= c * nx; d[1] -= c * ny; d[2] -= c * nz;
      }
    }
    returned += local;
    square += local * local;
  }
  const n = Math.max(1, rays), mean = returned / n;
  return { rays, returned: mean, leaked: leaked / n, head: head / n, fire: returned ? fire / returned : 0,
    contrast: mean ? Math.sqrt(Math.max(0, square / n - mean * mean)) / mean : 0 };
}

const cone = (degrees, start) => [0, 1, 2, 3].map((quarter) => {
  const azimuth = (quarter + start) * Math.PI / 2, tilt = degrees * Math.PI / 180;
  return [Math.sin(tilt) * Math.cos(azimuth), Math.sin(tilt) * Math.sin(azimuth), Math.cos(tilt)];
});
const FACE_UP = [[0, 0, 1], ...cone(5, .6)], TILTS = cone(15, .25);

/** @param {number[][]} planes unit normals and offsets, table up, half-width about 1
 * @param {{preset?:string, ior:number, dispersion:number}} material */
export function measureLightPerformance(planes, material, { quality = "full" } = {}) {
  const packed = new Float64Array(planes.length * 4);
  planes.forEach((plane, index) => packed.set(plane, index * 4));
  const ior = refractiveIndexAt(material, 550);
  const spread = refractiveIndexAt(material, 450) - refractiveIndexAt(material, 650);
  // The fast reading ranks candidates only: fewer rays and views, and no fire.
  const fast = quality === "fast", grid = GRIDS[quality];
  const views = (fast ? FACE_UP.slice(0, 3) : FACE_UP).map((view) => traceView(packed, view, grid, ior, fast ? 0 : spread));
  const mean = (key) => views.reduce((sum, value) => sum + value[key], 0) / views.length;
  const up = { returned: mean("returned"), leaked: mean("leaked"), head: mean("head"), contrast: mean("contrast"), fire: mean("fire") };
  const tilted = (fast ? TILTS.slice(0, 2) : TILTS).map((view) => traceView(packed, view, grid, ior, 0).returned);
  const tiltReturn = tilted.reduce((sum, value) => sum + value, 0) / tilted.length;
  const fireScale = Math.max(1, material.dispersion * 100);
  return {
    return: up.returned, leakage: up.leaked, headShadow: up.head, contrast: up.contrast, fire: up.fire,
    tiltReturn, stability: up.returned ? Math.min(1, tiltReturn / up.returned) : 0,
    score: .5 * up.returned + .3 * tiltReturn + .1 * Math.min(1, up.contrast / .6) + .1 * Math.min(1, up.fire / fireScale),
  };
}

/** Scale one half of the stone along Z around its girdle edge; every meet keeps its
 * plan position. `regions` follows the planes; the girdle never moves. */
export function scalePlanesAlongZ(planes, regions, { crown = 1, pavilion = 1, top, bottom }) {
  return planes.map((plane, index) => {
    const factor = regions[index] === "crown" ? crown : regions[index] === "pavilion" ? pavilion : 1;
    if (factor === 1) return plane;
    const [x, y, z, offset] = plane;
    const anchor = regions[index] === "crown" ? top : bottom, length = Math.hypot(x, y, z / factor);
    return [x / length, y / length, z / factor / length, (offset + z * anchor * (1 / factor - 1)) / length];
  });
}
