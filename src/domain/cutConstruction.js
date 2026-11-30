import { normalizeIndex, displayIndex, resolveFacet, resolveFacetPattern } from "./faceting.js";
import { ringCutLayout, ringRatioForIndex } from "./ringCut.js";
import { gridCutFacets } from "./gridCut.js";
import { compositeToolLayout } from "./compositeTools.js";
import { MEET_STATUS, resolvePersistedMeetTarget, solveVertexMeet, solveDualMeet } from "./meetJump.js";

export function parseCustomIndices(value, indexTeeth = 96) {
  const tokens = value.trim() ? value.trim().split(/[\s,，;；]+/) : [];
  if (tokens.length === 0) return { indices: [], error: `请输入至少一个不小于 0、不超过 ${indexTeeth} 的索引。` };

  const values = [];
  for (const token of tokens) {
    const number = Number(token);
    if (!Number.isFinite(number) || number < 0 || number > indexTeeth) {
      return { indices: [], error: `“${token}” 不是不小于 0、不超过 ${indexTeeth} 的有效索引。` };
    }
    values.push(normalizeIndex(number, indexTeeth));
  }

  const indices = [...new Set(values)].sort((left, right) => displayIndex(left, indexTeeth) - displayIndex(right, indexTeeth));
  return { indices, error: "" };
}

export function planeEntry(facet) {
  return {
    ...facet.plane,
    operationId: facet.patternId,
    faceId: facet.id,
    region: facet.region,
    operationType: facet.metadata?.operationType,
  };
}

export function resolveDraftGeometry(draft, region, stock) {
  try {
    if (draft.composite) {
      // One facet per tool cell; `compositeCell` keeps each cell's identity through edits.
      const indexTeeth = draft.indexTeeth ?? 96;
      const layout = compositeToolLayout(draft.composite, { indexTeeth, reference: stock, angle: draft.industryAngle, depth: draft.depth, rotation: Math.round(draft.baseIndex) });
      return {
        facets: layout.facets.map((cell, ordinal) => resolveFacet({
          id: `draft-composite:${cell.cell}`, patternId: "draft-composite", ordinal, region, indexTeeth,
          baseIndex: cell.index, repeat: 1, mirror: 0, index: cell.index,
          industryAngleDeg: cell.industryAngleDeg, depth: cell.depth, metadata: { compositeCell: cell.cell },
        }, { stock })),
        error: layout.facets.length ? "" : "刀具还没有触及毛坯；请增大顶点深度。",
      };
    }
    if (draft.grid) {
      // One facet per grid cell; `gridCell` keeps each cell's identity through edits.
      const indexTeeth = draft.indexTeeth ?? 96;
      return {
        facets: gridCutFacets(draft.grid, { indexTeeth, reference: stock, edgeAngle: draft.industryAngle, depth: draft.depth, rotation: Math.round(draft.baseIndex) })
          .map((cell, ordinal) => resolveFacet({
            id: `draft-grid:${cell.cell}`, patternId: "draft-grid", ordinal, region, indexTeeth,
            baseIndex: cell.index, repeat: 1, mirror: 0, index: cell.index,
            industryAngleDeg: cell.industryAngleDeg, depth: cell.depth, metadata: { gridCell: cell.cell },
          }, { stock })),
        error: "",
      };
    }
    if (draft.patternMode === "symmetric") {
      return {
        facets: resolveFacetPattern({
          patternId: "draft-symmetric",
          region,
          indexTeeth: draft.indexTeeth,
          baseIndex: draft.baseIndex,
          repeat: draft.repeat,
          mirror: draft.mirrorOffset,
          industryAngleDeg: draft.industryAngle,
          depth: draft.depth,
        }, { stock }),
        error: "",
      };
    }
    const parsed = parseCustomIndices(draft.customIndices, draft.indexTeeth);
    if (parsed.error) return { facets: [], error: parsed.error };
    if (!parsed.indices.some((index) => {
      const teeth = draft.indexTeeth ?? 96;
      const distance = Math.abs(index - normalizeIndex(draft.baseIndex, teeth));
      return Math.min(distance, teeth - distance) < 1e-9;
    })) return { facets: [], error: "请从自定义索引集合中选择主切面。" };
    // An arc ring keeps its solved distance ratios: the primary carries the
    // group depth, every other facet's plane is scaled from the primary's.
    const ringLayout = draft.ring?.kind === "arc" ? ringCutLayout(draft.ring, draft.indexTeeth ?? 96) : null;
    const facetAt = (index, ordinal, depth) => resolveFacet({
      id: `draft-arbitrary:${displayIndex(index, draft.indexTeeth)}`,
      patternId: "draft-arbitrary",
      ordinal,
      region,
      indexTeeth: draft.indexTeeth,
      baseIndex: index,
      repeat: 1,
      mirror: 0,
      index,
      industryAngleDeg: draft.industryAngle,
      depth,
    }, { stock });
    return {
      facets: parsed.indices.map((index, ordinal) => {
        const facet = facetAt(index, ordinal, draft.depth);
        const ratio = ringRatioForIndex(ringLayout, index, draft.indexTeeth ?? 96);
        return ratio === 1 ? facet : facetAt(index, ordinal, draft.depth + facet.plane.offset * (1 - ratio));
      }),
      error: "",
    };
  } catch (error) {
    return { facets: [], error: error.message };
  }
}


/** `topology` ({ vertices, edges }) may pass the base solid's already enumerated targets. */
export function solveDraftConstruction({ draft, region, stock, meet, baseSolid, topology, fixedAngle = false }) {
  const resolutions = [meet.target, meet.secondTarget].filter(Boolean)
    .map((target) => resolvePersistedMeetTarget(target, baseSolid, topology));
  if (resolutions.some((result) => result.status !== MEET_STATUS.VALID)) {
    return { draft, meet: { ...meet, status: MEET_STATUS.STALE, message: "Meet 来源已失效；请重新选择或解除约束。" } };
  }
  const [target, secondTarget] = resolutions.map((result) => result.target);
  const isFixedHorizontal = Boolean(fixedAngle || draft.fixedAngle);
  const effectiveDraft = isFixedHorizontal ? { ...draft, industryAngle: 0 } : draft;
  const resolved = resolveDraftGeometry(effectiveDraft, region, stock);
  const primary = resolved.facets.find((facet) => normalizeIndex(facet.index, facet.indexTeeth) === normalizeIndex(effectiveDraft.baseIndex, effectiveDraft.indexTeeth));
  if (!primary) return { draft: effectiveDraft, meet: { ...meet, status: MEET_STATUS.STALE, message: resolved.error || "请选择有效主切面。" } };
  const solved = secondTarget
    ? solveDualMeet({
        targetA: target, targetB: secondTarget, baseIndex: effectiveDraft.baseIndex,
        indexTeeth: effectiveDraft.indexTeeth, region, stock, fixedAngle: isFixedHorizontal,
      })
    : solveVertexMeet({ normal: primary.plane.normal, target, stock });
  const messages = {
    "duplicate-points": "A 与 B 重合；请选择不同的第二点。",
    "non-unique-angle": "两点无法确定唯一行业角；请更换第二点或主分度。",
    "non-coplanar-horizontal": Number.isFinite(solved.heightDelta)
      ? `两点水平高度不一致（ΔZ = ${solved.heightDelta.toFixed(4)}）；0° 切面保持水平，请选择等高目标点。`
      : "两点不在同一水平面上；0° 切面保持水平，请选择等高目标点。",
    "angle-out-of-range": "当前主分度下的双 Meet 超出部位角度范围。",
    "negative-depth": "目标超出当前切面的可达范围；请调整角度或主分度。",
  };
  const valid = solved.status === MEET_STATUS.VALID;
  return {
    draft: valid ? { ...effectiveDraft, depth: solved.depth, ...(secondTarget ? { industryAngle: solved.industryAngleDeg } : {}) } : effectiveDraft,
    meet: {
      ...meet, target, ...(secondTarget ? { secondTarget } : {}), status: solved.status,
      reason: solved.reason, requiredDepth: solved.requiredDepth, residual: solved.residual,
      ...(Number.isFinite(solved.heightDelta) ? { heightDelta: solved.heightDelta } : {}),
      message: valid ? "" : messages[solved.reason] || "目标不可达；请调整自由参数或重新选择。",
    },
  };
}

/** Format a Meet target's source facets with tier code and display index(es), e.g. `C3:06/18 × C4:12`. */
export function formatMeetTargetSource(target, facets = [], operations = [], fallback = "毛坯") {
  if (!target) return fallback;
  const facetById = new Map(facets.map((facet) => [facet.id, facet]));
  const operationOrder = new Map(operations.map((operation, order) => [operation.id, order]));
  const labelById = new Map(operations.map((operation) => [operation.id, operation.label?.split(/\s+/)[0] ?? operation.id]));
  for (const facet of facets) {
    if (!labelById.has(facet.patternId)) {
      labelById.set(facet.patternId, (facet.label || facet.patternId).split(/\s+/)[0]);
    }
  }
  const byOperation = new Map();
  for (const faceId of target.sourceFaceIds ?? []) {
    const facet = facetById.get(faceId);
    if (!facet) continue;
    const list = byOperation.get(facet.patternId) ?? [];
    list.push(facet);
    byOperation.set(facet.patternId, list);
  }
  if (byOperation.size > 0) {
    const orderedIds = [...byOperation.keys()].sort((left, right) => {
      const rankL = operationOrder.get(left) ?? Number.MAX_SAFE_INTEGER;
      const rankR = operationOrder.get(right) ?? Number.MAX_SAFE_INTEGER;
      return rankL - rankR || (left < right ? -1 : left > right ? 1 : 0);
    });
    return orderedIds.map((patternId) => {
      const tierCode = labelById.get(patternId) ?? patternId;
      const items = byOperation.get(patternId);
      const indices = [...new Set(items.map((facet) => {
        const value = displayIndex(facet.index, facet.indexTeeth ?? 96);
        return Number.isInteger(value) ? String(value).padStart(2, "0") : String(Number(value.toFixed(4)));
      }))].sort((a, b) => Number(a) - Number(b));
      return `${tierCode}:${indices.join("/")}`;
    }).join(" × ");
  }
  const opLabels = (target.sourceOperationIds ?? [])
    .filter((id) => !["rough-cube", "rough-mesh"].includes(id))
    .map((id) => labelById.get(id) ?? id);
  return opLabels.length ? opLabels.join(" × ") : fallback;
}

export function snapshotMeetTarget(target) {
  const result = Object.fromEntries(["kind", "topologyKey", "sourceFaceIds", "sourceOperationIds", "sourceGeometrySignature", "fallbackWorldPoint", "edgeTopologyKey", "ratio"].filter((key) => target[key] !== undefined).map((key) => [key, target[key]]));
  if (target.endpoints) result.endpoints = target.endpoints.map(snapshotMeetTarget);
  return result;
}
