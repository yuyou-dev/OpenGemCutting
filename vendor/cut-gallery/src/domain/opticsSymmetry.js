/** Group the half-spaces of a convex cut so a ray needs to test only the
 * planes that can bound it. Lossless: a point's tightest plane in a ring is the
 * one nearest in azimuth, and in a mirror group the one sharing its signs. */
const TOLERANCE = 1e-4;
const near = (a, b) => Math.abs(a - b) < TOLERANCE;
const turn = plane => (Math.atan2(plane[1], plane[0]) / (2 * Math.PI) + 1) % 1;

function slopeGroups(planes) {
  const groups = [];
  for (const plane of planes) {
    const group = groups.find(([first]) => near(first[2], plane[2]) && near(first[3], plane[3]));
    if (group) group.push(plane); else groups.push([plane]);
  }
  return groups;
}

/** Split one slope group into evenly spaced rings; null when it is irregular. */
function rings(group) {
  if (Math.hypot(group[0][0], group[0][1]) < TOLERANCE) return null;
  const sorted = [...group].sort((a, b) => turn(a) - turn(b));
  for (let strands = 1; strands <= sorted.length / 3; strands++) {
    if (sorted.length % strands) continue;
    const count = sorted.length / strands;
    const split = Array.from({ length: strands }, (_, strand) => sorted.filter((_, index) => index % strands === strand));
    if (split.every(ring => ring.every((plane, index) => {
      const drift = turn(plane) - turn(ring[0]) - index / count;
      return Math.abs(drift - Math.round(drift)) < 2e-5;
    }))) return split;
  }
  return null;
}

function mirrorGroups(planes) {
  const used = new Set(), result = { quads: [], pairsX: [], pairsY: [], singles: [] };
  const mirror = (plane, sx, sy) => planes.findIndex((other, index) => !used.has(index) && other !== plane
    && near(other[0], sx * plane[0]) && near(other[1], sy * plane[1]) && near(other[2], plane[2]) && near(other[3], plane[3]));
  const average = (members, x, y) => {
    const mean = [0, 1, 2, 3].map(axis => members.reduce((sum, plane) => sum + (axis === 0 && x || axis === 1 && y ? Math.abs(plane[axis]) : plane[axis]), 0) / members.length);
    const length = Math.hypot(mean[0], mean[1], mean[2]);
    return mean.map(value => value / length);
  };
  planes.forEach((plane, index) => {
    if (used.has(index)) return;
    used.add(index);
    const offX = Math.abs(plane[0]) > TOLERANCE, offY = Math.abs(plane[1]) > TOLERANCE;
    const x = offX ? mirror(plane, -1, 1) : -1, y = offY ? mirror(plane, 1, -1) : -1;
    const both = offX && offY ? mirror(plane, -1, -1) : -1;
    if (x >= 0 && y >= 0 && both >= 0) {
      [x, y, both].forEach(value => used.add(value));
      result.quads.push(average([plane, planes[x], planes[y], planes[both]], true, true));
    } else if (x >= 0) { used.add(x); result.pairsX.push(average([plane, planes[x]], true, false)); }
    else if (y >= 0) { used.add(y); result.pairsY.push(average([plane, planes[y]], false, true)); }
    else result.singles.push(plane);
  });
  return result;
}

/** @returns {{planes:number[][], rings:number[][], groups:number[], tests:number}}
 * planes in upload order; rings as [offset, count, phase]; groups counts
 * [quads, pairsX, pairsY, singles] following the ring planes. */
export function groupOpticsPlanes(planes) {
  const ringPlanes = [], ringTable = [], loose = [];
  for (const group of slopeGroups(planes)) {
    const split = group.length >= 3 ? rings(group) : null;
    if (!split) { loose.push(...group); continue; }
    for (const ring of split) {
      ringTable.push([ringPlanes.length, ring.length, turn(ring[0]) * ring.length]);
      ringPlanes.push(...ring);
    }
  }
  const mirrored = mirrorGroups(planes);
  const mirrorTests = mirrored.quads.length + mirrored.pairsX.length + mirrored.pairsY.length + mirrored.singles.length;
  const ringTests = ringTable.length * 1.5 + loose.length;
  if (ringTable.length && ringTests < mirrorTests) {
    return { planes: [...ringPlanes, ...loose], rings: ringTable, groups: [0, 0, 0, loose.length], tests: ringTests };
  }
  return { planes: [...mirrored.quads, ...mirrored.pairsX, ...mirrored.pairsY, ...mirrored.singles], rings: [],
    groups: [mirrored.quads.length, mirrored.pairsX.length, mirrored.pairsY.length, mirrored.singles.length], tests: mirrorTests };
}

/** CPU reference of the shader traversal: distance and normal of the exit face. */
export function nextGroupedFace({ planes, rings: ringTable, groups }, origin, direction) {
  let nearest = 1e5, normal = null;
  const clip = plane => {
    const cosine = plane[0] * direction[0] + plane[1] * direction[1] + plane[2] * direction[2];
    if (cosine <= 1e-6) return;
    const distance = Math.max(0, plane[3] - plane[0] * origin[0] - plane[1] * origin[1] - plane[2] * origin[2]) / cosine;
    if (distance < nearest) { nearest = distance; normal = plane; }
  };
  const ringPlanes = ringTable.reduce((sum, [, count]) => sum + count, 0);
  const starts = [ringPlanes, ringPlanes + groups[0], ringPlanes + groups[0] + groups[1], ringPlanes + groups[0] + groups[1] + groups[2]];
  for (let i = 0; i < groups[3]; i++) clip(planes[starts[3] + i]);
  if (!ringTable.length && !groups[0] && !groups[1] && !groups[2]) return { distance: nearest, normal };
  const exit = Math.min(...direction.map((value, axis) => Math.abs(value) < 1e-9 ? 1e5 : ((value > 0 ? 1.0001 : -1.0001) - origin[axis]) / value));
  let trial = Math.min(nearest, Math.max(0, exit));
  for (let step = 0; step < 8; step++) {
    const previous = nearest, x = origin[0] + trial * direction[0], y = origin[1] + trial * direction[1];
    if (ringTable.length) {
      const turns = Math.atan2(y, x) / (2 * Math.PI) + 1;
      for (const [offset, count, phase] of ringTable) clip(planes[offset + ((Math.floor(turns * count - phase + .5) % count) + count) % count]);
      if (nearest === previous && normal) return { distance: nearest, normal };
    } else {
      const sx = x < 0 ? -1 : 1, sy = y < 0 ? -1 : 1;
      for (let i = 0; i < groups[0]; i++) { const p = planes[starts[0] + i]; clip([sx * p[0], sy * p[1], p[2], p[3]]); }
      for (let i = 0; i < groups[1]; i++) { const p = planes[starts[1] + i]; clip([sx * p[0], p[1], p[2], p[3]]); }
      for (let i = 0; i < groups[2]; i++) { const p = planes[starts[2] + i]; clip([p[0], sy * p[1], p[2], p[3]]); }
      const nx = origin[0] + nearest * direction[0], ny = origin[1] + nearest * direction[1];
      if (normal && (nx < 0 ? -1 : 1) === sx && (ny < 0 ? -1 : 1) === sy) return { distance: nearest, normal };
    }
    trial = nearest;
  }
  return { distance: nearest, normal, unresolved: true };
}
