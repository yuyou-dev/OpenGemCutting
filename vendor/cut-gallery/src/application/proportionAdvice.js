import { resolveGroupReference } from '../domain/groupReference.js';
import { normalizedOpticsPlanes } from '../domain/opticsGeometry.js';
import { measureLightPerformance, scalePlanesAlongZ } from '../domain/lightPerformance.js';
import { summarizeEffectiveFacets } from '../domain/meetJump.js';
import { solveDocument, transformGroup } from './designOperations.js';

/** What an automatic suggestion may change. Anything beyond is a different design
 * and is only reported, never applied. */
export const PROPORTION_LIMITS = Object.freeze({
  angle: 6, depth: Object.freeze([.45, .9]), minimumGain: .03,
  keep: Object.freeze({ return: .97, tiltReturn: .97, fire: .8, contrast: .7 }),
});
const WIDE_ANGLE = 12, WIDE_GAIN = .08;
const steps = (from, to, count) => Array.from({ length: count }, (_, i) => from + (to - from) * i / (count - 1));
const elevation = plane => Math.asin(Math.min(1, Math.abs(plane[2]))) * 180 / Math.PI; // of the normal
const facetAngle = plane => 90 - elevation(plane);

/** Everything the search needs from a solved document, in normalized units. */
function readProportions(document) {
  const solid = solveDocument(document);
  if (solid.kind === 'mesh') throw new RangeError('比例建议只支持由平面刻面组成的凸形琢型。');
  const geometry = normalizedOpticsPlanes(solid);
  const regions = geometry.faceIndices.map(index => solid.faces[index].region);
  if (regions.includes('rough') || !regions.includes('crown') || !regions.includes('pavilion')) {
    throw new RangeError('请先完成冠部、腰部和亭部，再计算比例建议。');
  }
  const extent = axis => { const values = geometry.vertices.map(vertex => vertex[axis]); return [Math.min(...values), Math.max(...values)]; };
  const [x, y, z] = [0, 1, 2].map(extent);
  const source = solid.vertices.map(vertex => vertex.z ?? vertex[2]);
  const scale = (Math.max(...source) - Math.min(...source)) / (z[1] - z[0]), center = (Math.max(...source) + Math.min(...source)) / 2;
  const reference = resolveGroupReference(document);
  const top = (reference.top - center) / scale, bottom = (reference.bottom - center) / scale;
  // The main angle of each half is the one covering most of its surface.
  const area = face => {
    const points = face.vertexIndices.map(index => geometry.vertices[index]), sum = [0, 0, 0];
    points.forEach((a, i) => { const b = points[(i + 1) % points.length]; sum[0] += a[1] * b[2] - a[2] * b[1]; sum[1] += a[2] * b[0] - a[0] * b[2]; sum[2] += a[0] * b[1] - a[1] * b[0]; });
    return Math.hypot(...sum) / 2;
  };
  const main = region => {
    const angles = new Map();
    geometry.planes.forEach((plane, index) => {
      const angle = facetAngle(plane);
      if (regions[index] !== region || angle < .5) return;
      const key = angle.toFixed(1);
      angles.set(key, (angles.get(key) ?? 0) + area(solid.faces[geometry.faceIndices[index]]));
    });
    return Number([...angles].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0);
  };
  return { planes: geometry.planes, regions, top, bottom, effective: summarizeEffectiveFacets(solid).effectiveFacetIds,
    crownHeight: z[1] - top, girdleHeight: top - bottom, pavilionHeight: bottom - z[0], width: Math.min(x[1] - x[0], y[1] - y[0]),
    angles: { crown: main('crown'), pavilion: main('pavilion') } };
}

const depthOf = (shape, crown = 1, pavilion = 1) => (shape.crownHeight * crown + shape.girdleHeight + shape.pavilionHeight * pavilion) / shape.width;
const scaledAngle = (angle, factor) => Math.atan(Math.tan(angle * Math.PI / 180) * factor) * 180 / Math.PI;

/** Search crown and pavilion height only: outline, index, facet count and meets stay.
 * A generator, so a page can spread the work over frames. Yields progress 0–1. */
export function* searchProportions(document, material) {
  const shape = readProportions(document);
  const angles = new Set(shape.planes.map((plane, i) => `${shape.regions[i]}:${facetAngle(plane).toFixed(2)}`));
  const angleChange = (crown, pavilion) => [...angles].reduce((most, key) => {
    const [region, value] = key.split(':'), factor = region === 'crown' ? crown : region === 'pavilion' ? pavilion : 1;
    return Math.max(most, Math.abs(scaledAngle(Number(value), factor) - value));
  }, 0);
  const cache = new Map();
  const measure = (crown, pavilion, quality) => {
    const key = `${quality}:${crown.toFixed(4)}:${pavilion.toFixed(4)}`;
    if (!cache.has(key)) cache.set(key, measureLightPerformance(scalePlanesAlongZ(shape.planes, shape.regions, { ...shape, crown, pavilion }), material, { quality }));
    return cache.get(key);
  };
  const [lowest, highest] = PROPORTION_LIMITS.depth, originalDepth = depthOf(shape);
  const depthAllowed = depth => depth >= Math.min(lowest, originalDepth) - 1e-9 && depth <= Math.max(highest, originalDepth) + 1e-9;
  // Fast readings carry no fire (0 on both sides), so that limit binds in the full pass only.
  const holds = (after, before) => Object.entries(PROPORTION_LIMITS.keep).every(([key, share]) => after[key] >= before[key] * share);

  const candidates = [];
  for (const crown of steps(.7, 1.45, 11)) for (const pavilion of steps(.76, 1.36, 13)) {
    const change = angleChange(crown, pavilion);
    if (change <= WIDE_ANGLE && depthAllowed(depthOf(shape, crown, pavilion))) candidates.push({ crown, pavilion, change });
  }
  const baseFast = measure(1, 1, 'fast');
  let done = 0;
  for (const candidate of candidates) {
    candidate.result = measure(candidate.crown, candidate.pavilion, 'fast');
    yield .6 * ++done / candidates.length;
  }
  const base = measure(1, 1, 'search');
  const ranked = candidates.filter(({ result }) => holds(result, baseFast)).sort((a, b) => b.result.score - a.result.score);
  const seeds = [{ crown: 1, pavilion: 1 }, ...ranked.filter(({ change }) => change <= PROPORTION_LIMITS.angle).slice(0, 3)];
  let best = { crown: 1, pavilion: 1, result: base };
  let visited = 0;
  for (const seed of seeds) {
    let local = { ...seed, result: measure(seed.crown, seed.pavilion, 'search') };
    for (const step of [.03, .01]) {
      const center = local;
      for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) {
        const crown = center.crown + a * step, pavilion = center.pavilion + b * step;
        yield .6 + .4 * Math.min(1, ++visited / (seeds.length * 18));
        if (!(a || b) || angleChange(crown, pavilion) > PROPORTION_LIMITS.angle || !depthAllowed(depthOf(shape, crown, pavilion))) continue;
        const result = measure(crown, pavilion, 'search');
        if (holds(result, base) && result.score > local.result.score) local = { crown, pavilion, result };
      }
    }
    if (holds(local.result, base) && local.result.score > best.result.score) best = local;
  }
  const crown = Number(best.crown.toFixed(3)), pavilion = Number(best.pavilion.toFixed(3));
  const before = measure(1, 1, 'full'), after = measure(crown, pavilion, 'full');
  const beyond = ranked.find(({ change, result }) => change > PROPORTION_LIMITS.angle && result.score > measure(crown, pavilion, 'fast').score * (1 + WIDE_GAIN));
  const summary = {
    crown, pavilion, before, after, gain: after.score / before.score - 1,
    angles: { before: shape.angles, after: { crown: scaledAngle(shape.angles.crown, crown), pavilion: scaledAngle(shape.angles.pavilion, pavilion) } },
    depth: { before: originalDepth, after: depthOf(shape, crown, pavilion) },
    beyond: beyond ? { crown: beyond.crown, pavilion: beyond.pavilion, change: beyond.change, gain: beyond.result.score / baseFast.score - 1 } : null,
  };
  if (summary.gain < PROPORTION_LIMITS.minimumGain || !holds(after, before)) return { ...summary, crown: 1, pavilion: 1, after: before, gain: 0, suggested: false,
    angles: { ...summary.angles, after: shape.angles }, depth: { before: originalDepth, after: originalDepth } };
  // The plane search is exact for meets; the real document has the last word.
  return keepsFacets(document, summary, shape.effective) ? { ...summary, suggested: true } : { ...summary, crown: 1, pavilion: 1, after: before, gain: 0, suggested: false, rejected: 'facets' };
}

/** False when a facet would vanish or a plane would leave the rough stock. */
function keepsFacets(document, factors, expected) {
  try {
    const kept = new Set(summarizeEffectiveFacets(solveDocument(applyProportions(document, factors))).effectiveFacetIds);
    return kept.size === expected.length && expected.every(id => kept.has(id));
  } catch { return false; }
}

export function adviseProportions(document, material) {
  const search = searchProportions(document, material);
  for (;;) { const step = search.next(); if (step.done) return step.value; }
}

/** The same group transform a designer would use, one half at a time. */
export function applyProportions(document, { crown = 1, pavilion = 1 }) {
  let next = document;
  if (crown !== 1) next = transformGroup(next, 'crown', { scale: crown });
  if (pavilion !== 1) next = transformGroup(next, 'pavilion', { scale: pavilion });
  return next;
}

/** The optimised copy says so wherever the design travels: name, source record and ASC footnote. */
export function withOptimizedProportions(document, { crown, pavilion }) {
  const next = applyProportions(document, { crown, pavilion }), { asc, preset } = document.metadata ?? {};
  return { ...next, name: `${document.name} · 优化比例`, metadata: { ...next.metadata,
    ...(preset ? { preset: { ...preset, proportions: { crown, pavilion, adjustedBy: 'Facet 96' } } } : {}),
    ...(asc ? { asc: { ...asc, footnotes: [...(asc.footnotes ?? []), `Proportions adjusted by Facet 96 (crown height x${crown}, pavilion depth x${pavilion}); not the designer's original.`] } } : {}),
  } };
}
