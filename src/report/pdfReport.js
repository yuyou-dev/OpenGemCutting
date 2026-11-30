import { MATERIAL_SG, measureSize, sizeAtScale } from '../domain/sizeWeight.js';
import { createTranslator } from '../i18n/format.js';
import { getMeshViewGeometry } from "../domain/meshDisplay.js";

import { FACET_REGION_LABELS, FACET_REGION_PREFIXES } from "../domain/faceting.js";
import { MEET_STATUS, summarizeEffectiveFacets } from "../domain/meetJump.js";
import { buildConstructionStages } from "../domain/constructionHistory.js";
import { evaluateDocument } from "../domain/documentGeometry.js";
import { measurePolyhedron } from "../domain/geometry.js";
import { facetIndexForGear, indexCompatibilityReport, indexExportSummary } from "../domain/indexing.js";
import { normalizeConcaveCuts } from "../domain/concaveCuts.js";
import { facetSurfaceState } from "../domain/facetSurface.js";
import { downloadBlob } from "../utils/download.js";
import { formatAngle, formatDepth, safeFileStem } from "../utils/format.js";
import { physicalMeasures } from "../domain/physicalScale.js";

const A4 = { width: 595.28, height: 841.89 };
const MARGIN = 38;
const REGION_ORDER = ["pavilion", "girdle", "crown"];
const REGION_ENGLISH = { pavilion: "PAVILION", crown: "CROWN", girdle: "GIRDLE" };
const REGION_LABELS = Object.fromEntries(
  REGION_ORDER.map((region) => [region, `${FACET_REGION_LABELS[region]} ${REGION_ENGLISH[region]}`]),
);
const REGION_SHORT = FACET_REGION_LABELS;
const COLOR = {
  accent: [0.937, 0.247, 0.447], ink: [0.094, 0.106, 0.114], muted: [0.43, 0.46, 0.49],
  rule: [0.84, 0.85, 0.86], soft: [0.965, 0.968, 0.97], white: [1, 1, 1],
  frost: [0.47, 0.5, 0.53], frostRow: [0.992, 0.94, 0.955],
};
/** Default output treats every face as polished; `annotated` marks frosted faces. */
export const REPORT_SURFACE_MODES = Object.freeze(["polished", "annotated"]);

function fixed(value, digits = 3) {
  return Number.isFinite(value) ? Number(value).toFixed(digits) : "-";
}

function boundsOf(vertices) {
  if (!vertices.length) return { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 }, size: { x: 0, y: 0, z: 0 } };
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  vertices.forEach((vertex) => {
    for (const axis of ["x", "y", "z"]) {
      min[axis] = Math.min(min[axis], vertex[axis]);
      max[axis] = Math.max(max[axis], vertex[axis]);
    }
  });
  return { min, max, size: { x: max.x - min.x, y: max.y - min.y, z: max.z - min.z } };
}

function reportIndex(facet, teeth) {
  const value = Number((facetIndexForGear(facet, teeth) ?? 0).toFixed(10));
  return value === 0 || value === teeth ? teeth : value;
}

function groupFacets(facets, teeth) {
  const groups = new Map();
  facets.forEach((facet) => {
    if (!groups.has(facet.patternId)) groups.set(facet.patternId, []);
    groups.get(facet.patternId).push(facet);
  });
  const counters = { crown: 0, girdle: 0, pavilion: 0 };
  // A grid layer is one tool but several machining settings: one group per angle and depth.
  const machiningGroups = [...groups.values()].flatMap((group) => {
    if (!group[0].metadata?.grid) return [group];
    const levels = new Map();
    for (const facet of group) {
      const key = `${facet.industryAngleDeg.toFixed(6)}|${facet.depth.toFixed(6)}`;
      if (!levels.has(key)) levels.set(key, []);
      levels.get(key).push(facet);
    }
    return [...levels.values()].map((level, order) => Object.assign(level, { gridLevel: order }));
  });
  return machiningGroups.map((group) => {
    const first = group[0];
    if (!group.gridLevel) counters[first.region] += 1;
    const prefix = FACET_REGION_PREFIXES[first.region];
    const label = first.label || `${prefix}${counters[first.region]} ${REGION_SHORT[first.region]}`;
    return {
      id: group.gridLevel === undefined ? first.patternId : `${first.patternId}#${group.gridLevel}`,
      label: group.gridLevel === undefined ? label : `${label} · ${String.fromCharCode(65 + group.gridLevel)}`,
      region: first.region,
      repeat: first.repeat,
      mirror: first.mirror,
      facets: [...group].sort((a, b) => reportIndex(a, teeth) - reportIndex(b, teeth)),
      frostedCount: group.filter((facet) => facetSurfaceState(facet) === "frosted").length,
    };
  });
}

function effectiveFacets(facets, solid) {
  const survivingFacetIds = new Set(summarizeEffectiveFacets(solid).effectiveFacetIds);
  return facets.filter((facet) => survivingFacetIds.has(facet.id));
}

function attachConstructionSummaries(groups, document, hiddenPatternIds, t) {
  const stages = buildConstructionStages(document, { hiddenPatternIds });
  const stageById = new Map(stages.map((stage) => [stage.id, stage]));
  const labelById = new Map(stages.map((stage) => [stage.id, (stage.facets[0].label || stage.id).split(/\s+/)[0]]));
  const describeTarget = (target) => {
    const sources = target.sourceOperationIds.filter((id) => id !== "rough-cube" && id !== "rough-mesh")
      .map((id) => labelById.get(id) ?? id).join(" × ") || t("毛坯");
    const kind = target.kind === "edge-point" ? t("棱点 {0}%", [(target.ratio * 100).toFixed(2)]) : t("顶点");
    return t("{0} · 来源 {1}", [kind, sources]);
  };
  return groups.map((group) => {
    // A grid machining group belongs to its layer's stage.
    const stage = stageById.get(group.facets[0].patternId);
    const metadata = stage.facets[0]?.metadata?.construction;
    const preform = stage.preform;
    if (!metadata) return preform ? { ...group, preform, construction: { status: "valid", text: t("预形工序") } } : group;
    const diagnosis = stage.construction;
    const intent = metadata.type === "dual-meet"
      ? t("双 Meet · A {0}；B {1}", [describeTarget(metadata.target), describeTarget(metadata.secondTarget)])
      : `Meet · ${describeTarget(metadata.target)}`;
    return {
      ...group, preform,
      construction: {
        ...diagnosis,
        text: `${preform ? t("预形 · ") : ""}${intent}${diagnosis.status === MEET_STATUS.VALID ? "" : t("；来源已失效：{0}，当前切面以显式参数为准", [t(diagnosis.message)])}`,
      },
    };
  });
}

export function createFacetReportModel({ document, generatedAt = new Date(), includeGirdle = true, hiddenPatternIds = [], locale = "zh-CN", surfaceFinish = "polished" }) {
  const t = createTranslator(locale);
  if (!REPORT_SURFACE_MODES.includes(surfaceFinish)) throw new Error("不支持的报告表面处理方式。");
  // Reports always describe the committed document, never a hidden or stale
  // preview supplied by a caller. Curved tool surfaces stay out of flat rows.
  const solid = evaluateDocument(document);
  const metrics = measurePolyhedron(solid);
  if (!solid.vertices.length || metrics.volume <= 0) throw new Error("无法为没有剩余实体的项目生成加工报告。");
  const indexTeeth = document.indexGear?.teeth ?? 96;
  const reportFacets = effectiveFacets(document.facets, solid);
  const compatibility = indexCompatibilityReport(document, { scope: "final", finalFacets: reportFacets, gears: [indexTeeth] })[0];
  const concaveOperations = normalizeConcaveCuts(document.concaveCuts).map((cut, index) => ({
    ...cut, code: `NC${index + 1}`,
    surfacePatchCount: solid.faces.filter((face) => face.concaveCutId === cut.id).length,
  }));
  const omittedFacetCount = document.facets.length - reportFacets.length;
  const frostedFacetIds = new Set(reportFacets.filter((facet) => facetSurfaceState(facet) === "frosted").map((facet) => facet.id));
  const surface = { mode: surfaceFinish, frostedCount: frostedFacetIds.size, frostedFacetIds,
    annotate: surfaceFinish === "annotated" && frostedFacetIds.size > 0 };
  const groups = attachConstructionSummaries(groupFacets(reportFacets, indexTeeth), document, hiddenPatternIds, t);
  const bounds = boundsOf(solid.vertices);
  const girdleGroups = groups.filter((group) => group.region === "girdle");
  const girdleFacetCount = girdleGroups.reduce((sum, group) => sum + group.facets.length, 0);
  const includedRegions = includeGirdle ? REGION_ORDER : REGION_ORDER.filter((region) => region !== "girdle");
  const regions = includedRegions.map((region) => {
    const regionGroups = groups.filter((group) => group.region === region).map((group) => ({
      ...group,
      rows: group.facets.map((facet, index) => ({
        group: group.label,
        face: `${index + 1}`,
        index: String(reportIndex(facet, indexTeeth)).padStart(2, "0"),
        authoredIndexTeeth: facet.indexTeeth ?? 96,
        authoredIndex: facet.index,
        industryAngle: `${formatAngle(facet.industryAngleDeg)}°`,
        beta: `${facet.betaDeg > 0 ? "+" : ""}${formatAngle(facet.betaDeg)}°`,
        depth: formatDepth(facet.depth),
        azimuth: `${formatAngle(facet.azimuthDeg)}°`,
        plane: `n(${fixed(facet.plane.normal.x, 3)}, ${fixed(facet.plane.normal.y, 3)}, ${fixed(facet.plane.normal.z, 3)}) d=${fixed(facet.plane.offset, 3)}`,
        frosted: surface.annotate && frostedFacetIds.has(facet.id),
        finish: !surface.annotate ? undefined : frostedFacetIds.has(facet.id)
          ? `${t("磨砂")} α ${fixed(facet.metadata.surfaceFinish.alpha, 2)}` : t("抛光"),
      })),
    }));
    return {
      id: region,
      label: locale === "en" ? REGION_ENGLISH[region] : REGION_LABELS[region],
      groups: regionGroups,
      facetCount: regionGroups.reduce((sum, group) => sum + group.facets.length, 0),
      frostedCount: regionGroups.reduce((sum, group) => sum + group.frostedCount, 0),
      rows: regionGroups.flatMap((group) => group.rows),
    };
  });
  const width = Math.max(bounds.size.y, 1e-9);
  // Millimetres only when the document says how big a model unit is.
  const physical = physicalMeasures(document, { vertices: solid.vertices, volume: metrics.volume });
  const unitNote = physical
    ? t("外包尺寸为 mm，体积为 mm³；视图尺寸、质心及工序参数为模型单位 u（1 u = {0} mm）。", [fixed(physical.millimetersPerModelUnit, 4)])
    : "";
  return {
    name: document.name, stock: document.stock, locale, surface,
    indexTeeth, compatibility, equipment: indexExportSummary(document), concaveOperations,
    activeConcaveCount: concaveOperations.filter((cut) => cut.enabled).length,
    hardwareNote: physical
      ? (locale === "en"
        ? "Index compatibility applies to planar operations only. Existing cavities belong to the stock; added concave cuts require suitable tools, setup and equipment. "
        : "整齿兼容仅针对平面工序；底胚已有凹部与新增凹切需分别准备。凹切须使用匹配刀具、装夹与设备。")
      : locale === "en"
        ? "Index compatibility applies to planar operations only. Existing cavities belong to the stock; added concave cuts require suitable tools, setup and equipment. Dimensions use project units, not an assumed millimetre scale."
        : "整齿兼容仅针对平面工序；底胚已有凹部与新增凹切需分别准备。凹切须使用匹配刀具、装夹与设备；尺寸沿用项目单位，不默认毫米。",
    physical, unitNote,
    generatedAt: generatedAt.toLocaleString(locale, { hour12: false }),
    facetCount: document.facets.length,
    storedFacetCount: document.facets.length,
    effectiveFacetCount: reportFacets.length,
    omittedFacetCount,
    operationCount: groups.length, faceCount: solid.kind === "mesh" ? reportFacets.length : metrics.faces.length,
    surfacePatchCount: solid.faces.length,
    exportedFacetCount: reportFacets.length - (includeGirdle ? 0 : girdleFacetCount),
    includeGirdle,
    girdleSummary: { groupCount: girdleGroups.length, facetCount: girdleFacetCount },
    volume: metrics.volume, surfaceArea: metrics.surfaceArea, centroid: metrics.centroid,
    bounds, solid, regions,
    operationCodes: Object.fromEntries([...groups.map((group) => [group.id, group.label.split(/\s+/)[0]]), ...concaveOperations.map((cut) => [cut.id, cut.code])]),
    ratios: {
      lengthWidth: bounds.size.x / width,
      heightWidth: bounds.size.z / width,
      volumeWidth3: metrics.volume / (width ** 3),
      areaWidth2: metrics.surfaceArea / (width ** 2),
    },
  };
}

function constructionLines(group) {
  if (!group.construction) return [];
  const characters = Array.from(group.construction.text);
  const lines = [];
  for (let index = 0; index < characters.length; index += 65) lines.push(characters.slice(index, index + 65).join(""));
  return lines;
}

export function buildFacetReportPages(model) {
  const pages = [{ kind: "cover", pageNumber: 1 }];
  model.regions.forEach((region) => {
    region.groups.forEach((group) => {
      const chunks = [];
      const rowsPerPage = Math.max(1, Math.min(18, Math.floor((416 - constructionLines(group).length * 10) / 22.5)));
      for (let index = 0; index < group.rows.length; index += rowsPerPage) chunks.push(group.rows.slice(index, index + rowsPerPage));
      chunks.forEach((rows, index) => pages.push({
        kind: "group", region, group, rows, part: index + 1, parts: chunks.length, pageNumber: pages.length + 1,
      }));
    });
  });
  for (let index = 0; index < model.concaveOperations.length; index += 3) {
    pages.push({ kind: "concave", operations: model.concaveOperations.slice(index, index + 3), pageNumber: pages.length + 1 });
  }
  return pages;
}

function viewAxis(axes) {
  return ["x", "y", "z"].find((axis) => !axes.includes(axis));
}

// The table is the topmost effective horizontal (+z) cut face, independent of
// layer order or pattern id, while natural uncut rough stock caps stay excluded.
export function findTableFace(solid) {
  const zOf = (face) => face.vertexIndices.reduce((sum, index) => sum + solid.vertices[index].z, 0) / face.vertexIndices.length;
  const isCutHorizontalTop = (face) => Boolean(face.sourceOperationId)
    && face.sourceOperationId !== "rough-cube"
    && face.sourceOperationId !== "rough-mesh"
    && face.region !== "rough"
    && face.region !== "concave"
    && face.operationType !== "concave"
    && (face.normal?.z || 0) > 0.999;
  const candidates = solid.faces.filter(isCutHorizontalTop).sort((a, b) => zOf(b) - zOf(a));
  if (!candidates.length) return undefined;
  const top = candidates[0];
  if (solid.kind === "mesh") {
    const topZ = zOf(top);
    const samePlane = candidates.filter((face) => Math.abs(zOf(face) - topZ) <= 1e-6);
    return { ...top, vertexIndices: [...new Set(samePlane.flatMap((face) => face.vertexIndices))] };
  }
  return top;
}

function isFaceVisible(face, visibility) {
  if (!visibility) return true;
  if (visibility.vector) {
    const normal = face.normal || {};
    return ((normal.x || 0) * visibility.vector.x
      + (normal.y || 0) * visibility.vector.y
      + (normal.z || 0) * visibility.vector.z) > 1e-6;
  }
  return (face.normal?.[visibility.axis] || 0) * visibility.sign > 1e-6;
}

function vectorEdges(solid, visibility) {
  const edges = new Set();
  solid.faces.filter((face) => isFaceVisible(face, visibility)).forEach((face) => face.vertexIndices.forEach((start, index) => {
    const end = face.vertexIndices[(index + 1) % face.vertexIndices.length];
    edges.add(start < end ? `${start}:${end}` : `${end}:${start}`);
  }));
  return [...edges].map((edge) => edge.split(":").map(Number));
}

function fitProjection(solid, axes, box, visibility, basis) {
  const vertices = solid.vertices;
  if (!vertices.length) return { points: [], edges: [] };
  const horizontalValue = basis
    ? (vertex) => vertex.x * basis.horizontal.x + vertex.y * basis.horizontal.y + vertex.z * basis.horizontal.z
    : (vertex) => vertex[axes[0]];
  const verticalValue = basis
    ? (vertex) => vertex.x * basis.vertical.x + vertex.y * basis.vertical.y + vertex.z * basis.vertical.z
    : (vertex) => vertex[axes[1]];
  const xs = vertices.map(horizontalValue);
  const ys = vertices.map(verticalValue);
  const minX = Math.min(...xs); const maxX = Math.max(...xs);
  const minY = Math.min(...ys); const maxY = Math.max(...ys);
  const scale = Math.min(box.width / Math.max(maxX - minX, 1e-6), box.height / Math.max(maxY - minY, 1e-6));
  const project = (vertex) => ({
      x: box.x + box.width / 2 + (horizontalValue(vertex) - (minX + maxX) / 2) * scale,
      y: box.y + box.height / 2 + (verticalValue(vertex) - (minY + maxY) / 2) * scale,
    });
  const points = vertices.map(project);
  let edges = vectorEdges(solid, visibility);
  let visibleFaces = null;
  if (solid.kind === "mesh") {
    const direction = visibility.vector ?? { x: 0, y: 0, z: 0, [visibility.axis]: visibility.sign };
    const visible = getMeshViewGeometry(solid, direction);
    edges = visible.segments.map(segment => segment.map(vertex => { points.push(project(vertex)); return points.length - 1; }));
    visibleFaces = visible.faces;
  }
  return {
    points, edges, project, visibleFaces,
    center: { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    bounds: {
      minX: box.x + box.width / 2 + (minX - (minX + maxX) / 2) * scale,
      maxX: box.x + box.width / 2 + (maxX - (minX + maxX) / 2) * scale,
      minY: box.y + box.height / 2 + (minY - (minY + maxY) / 2) * scale,
      maxY: box.y + box.height / 2 + (maxY - (minY + maxY) / 2) * scale,
    },
  };
}

async function fetchBytes(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`无法载入 PDF 资源：${url}`);
  return new Uint8Array(await response.arrayBuffer());
}

function rgbOf(rgb, value) { return rgb(...value); }
function drawTextTop(page, text, x, top, options) {
  const value = String(text);
  const maxWidth = options.maxWidth ?? A4.width - MARGIN - x;
  const measured = options.font.widthOfTextAtSize(value, options.size);
  const size = measured > maxWidth ? options.size * maxWidth / measured : options.size;
  page.drawText(value, { ...options, size, x, y: A4.height - top - size });
}
function drawRectTop(page, x, top, width, height, options) { page.drawRectangle({ ...options, x, y: A4.height - top - height, width, height }); }
function drawLineTop(page, start, end, options) {
  page.drawLine({ ...options, start: { x: start.x, y: A4.height - start.y }, end: { x: end.x, y: A4.height - end.y } });
}

function drawHeader(page, model, assets, section, pageNumber) {
  const t = createTranslator(model.locale);
  const { font, bold, latin, rgb, logo } = assets;
  if (logo) page.drawImage(logo, { x: MARGIN, y: A4.height - 45, width: 30, height: 30 });
  drawTextTop(page, t("切磨工作台"), MARGIN + 38, 20, { font: bold, size: 12.5, color: rgbOf(rgb, COLOR.ink) });
  drawTextTop(page, "SUVA  ·  FACET 96", MARGIN + 38, 39, { font: latin, size: 6.2, color: rgbOf(rgb, COLOR.muted) });
  const sectionWidth = font.widthOfTextAtSize(section, 7.2);
  drawTextTop(page, section, A4.width - MARGIN - sectionWidth, 21, { font, size: 7.2, color: rgbOf(rgb, COLOR.ink) });
  const reportCode = `${model.indexTeeth} INDEX  /  TECHNICAL REPORT  /  ${String(pageNumber).padStart(2, "0")}`;
  drawTextTop(page, reportCode, A4.width - MARGIN - latin.widthOfTextAtSize(reportCode, 5.7), 41, { font: latin, size: 5.7, color: rgbOf(rgb, COLOR.muted) });
  drawLineTop(page, { x: MARGIN, y: 66 }, { x: A4.width - MARGIN, y: 66 }, { thickness: 0.75, color: rgbOf(rgb, COLOR.ink) });
  drawLineTop(page, { x: MARGIN, y: 802 }, { x: A4.width - MARGIN, y: 802 }, { thickness: 0.35, color: rgbOf(rgb, COLOR.rule) });
  drawTextTop(page, `${model.name}  /  ${model.generatedAt}`, MARGIN, 812, { font, size: 5.8, color: rgbOf(rgb, COLOR.muted) });
  const footerNumber = String(pageNumber).padStart(2, "0");
  drawTextTop(page, footerNumber, A4.width - MARGIN - latin.widthOfTextAtSize(footerNumber, 5.8), 812, { font: latin, size: 5.8, color: rgbOf(rgb, COLOR.muted) });
}

function drawObjectDimension(page, start, end, objectStart, objectEnd, label, vertical, assets) {
  const { latin, rgb, degrees } = assets;
  const ink = rgbOf(rgb, COLOR.ink);
  const rule = rgbOf(rgb, COLOR.rule);
  page.drawLine({ start: objectStart, end: start, thickness: 0.35, color: rule });
  page.drawLine({ start: objectEnd, end, thickness: 0.35, color: rule });
  page.drawLine({ start, end, thickness: 0.65, color: ink });
  const arrow = 4.2;
  if (vertical) {
    page.drawLine({ start, end: { x: start.x - 2.2, y: start.y + arrow }, thickness: 0.7, color: ink });
    page.drawLine({ start, end: { x: start.x + 2.2, y: start.y + arrow }, thickness: 0.7, color: ink });
    page.drawLine({ start: end, end: { x: end.x - 2.2, y: end.y - arrow }, thickness: 0.7, color: ink });
    page.drawLine({ start: end, end: { x: end.x + 2.2, y: end.y - arrow }, thickness: 0.7, color: ink });
    const width = latin.widthOfTextAtSize(label, 6.6);
    page.drawText(label, {
      x: start.x - 10, y: (start.y + end.y) / 2 - width / 2,
      font: latin, size: 6.6, rotate: degrees(90), color: ink,
    });
  } else {
    page.drawLine({ start, end: { x: start.x + arrow, y: start.y - 2.2 }, thickness: 0.7, color: ink });
    page.drawLine({ start, end: { x: start.x + arrow, y: start.y + 2.2 }, thickness: 0.7, color: ink });
    page.drawLine({ start: end, end: { x: end.x - arrow, y: end.y - 2.2 }, thickness: 0.7, color: ink });
    page.drawLine({ start: end, end: { x: end.x - arrow, y: end.y + 2.2 }, thickness: 0.7, color: ink });
    const width = latin.widthOfTextAtSize(label, 6.6);
    page.drawRectangle({ x: (start.x + end.x - width) / 2 - 3, y: start.y - 4, width: width + 6, height: 9, color: rgbOf(rgb, COLOR.white) });
    page.drawText(label, { x: (start.x + end.x - width) / 2, y: start.y - 2.3, font: latin, size: 6.6, color: ink });
  }
}

function projectedFace(face, model, projection) {
  const points = face.vertices ? face.vertices.map(projection.project) : face.vertexIndices.map((index) => projection.points[index]);
  let area = 0, x = 0, y = 0;
  points.forEach((point, index) => {
    const next = points[(index + 1) % points.length];
    const cross = point.x * next.y - next.x * point.y;
    area += cross; x += (point.x + next.x) * cross; y += (point.y + next.y) * cross;
  });
  const center = Math.abs(area) > 1e-9
    ? { x: x / (3 * area), y: y / (3 * area) }
    : { x: points.reduce((sum, point) => sum + point.x, 0) / points.length, y: points.reduce((sum, point) => sum + point.y, 0) / points.length };
  return { points, area: Math.abs(area) / 2, center };
}

function fillFaces(page, model, projection, faces, style, assets) {
  faces.forEach((face) => {
    const { points } = projectedFace(face, model, projection);
    if (points.length < 3) return;
    const path = `${points.map((point, index) => `${index ? "L" : "M"} ${point.x.toFixed(2)} ${(A4.height - point.y).toFixed(2)}`).join(" ")} Z`;
    page.drawSvgPath(path, {
      y: A4.height, color: rgbOf(assets.rgb, style.color), opacity: style.opacity,
      ...(style.borderColor ? { borderColor: rgbOf(assets.rgb, style.borderColor), borderWidth: model.solid.kind === "mesh" ? 0 : 0.7, borderOpacity: 0.95 } : {}),
    });
  });
}

const isFrostedFace = (model, face) => model.surface.frostedFacetIds.has(face.facetId ?? face.id);
const LABEL_SIZE = 5.8;

/** One code per operation at its largest visible face. Larger operations claim
 * space first; a code that would overlap another, leave the view or not fit its
 * face is left to the group pages, so dense bevels never print illegible stacks. */
export function layoutFaceLabels(entries, { measure, height, box }) {
  const placed = [];
  let skipped = 0;
  [...entries].sort((a, b) => b.total - a.total).forEach(({ label, largest }) => {
    const width = measure(label) + 2;
    const rect = { x: largest.center.x - width / 2, y: largest.center.y - height / 2, width, height };
    const inside = rect.x >= box.x - 12 && rect.x + width <= box.x + box.width + 12
      && rect.y >= box.y - 8 && rect.y + height <= box.y + box.height + 8;
    const overlaps = placed.some(({ rect: other }) => rect.x < other.x + other.width + 1.5 && other.x < rect.x + width + 1.5
      && rect.y < other.y + other.height + 1 && other.y < rect.y + height + 1);
    if (!inside || overlaps || largest.area < width * height * 0.45) skipped += 1;
    else placed.push({ label, rect });
  });
  return { placed, skipped };
}

function drawFaceLabels(page, model, projection, options, assets) {
  const { bold, rgb } = assets;
  const byOperation = new Map();
  (projection.visibleFaces ?? model.solid.faces).filter((face) => isFaceVisible(face, options.visibility)).forEach((face) => {
    if (!face.sourceOperationId || face.sourceOperationId === "rough-mesh" || face.sourceOperationId === "rough-cube") return;
    const projected = projectedFace(face, model, projection);
    const entry = byOperation.get(face.sourceOperationId)
      ?? { label: model.operationCodes[face.sourceOperationId] || face.sourceOperationId, total: 0, largest: null };
    entry.total += projected.area;
    if (!entry.largest || projected.area > entry.largest.area) entry.largest = projected;
    byOperation.set(face.sourceOperationId, entry);
  });
  const { placed, skipped } = layoutFaceLabels(byOperation.values(), {
    measure: (label) => bold.widthOfTextAtSize(label, LABEL_SIZE), height: LABEL_SIZE + 1.5, box: options.box,
  });
  placed.forEach(({ label, rect }) => {
    page.drawRectangle({ ...rect, color: rgbOf(rgb, COLOR.white), opacity: 0.72 });
    page.drawText(label, { x: rect.x + 1, y: rect.y + 1.6, font: bold, size: LABEL_SIZE, color: rgbOf(rgb, COLOR.muted) });
  });
  return skipped;
}

function drawProjectionAnnotations(page, model, projection, axes, options, assets) {
  const { latin, rgb } = assets;
  const skipped = options.showFaceLabels ? drawFaceLabels(page, model, projection, options, assets) : 0;
  if (options.showIndices) {
    const source = model.regions.flatMap((region) => region.groups).find((group) => group.facets.length)?.facets || [];
    const labels = source.length > 12 ? source.filter((_, index) => index % Math.ceil(source.length / 12) === 0) : source;
    labels.forEach((facet) => {
      const radians = facet.azimuthDeg * Math.PI / 180;
      const radiusX = options.indexRadiusX;
      const radiusY = options.indexRadiusY;
      // Facet normals use (cos θ, sin θ) in the x/y plane; keep the index ring
      // radially aligned with the facet it labels.
      const x = projection.center.x + Math.cos(radians) * radiusX;
      const y = projection.center.y + Math.sin(radians) * radiusY;
      const label = String(reportIndex(facet, model.indexTeeth));
      page.drawText(label, {
        x: x - latin.widthOfTextAtSize(label, 5.1) / 2, y: y - 2.5,
        font: latin, size: 5.1, color: rgbOf(rgb, COLOR.muted),
      });
    });
  }
  return skipped;
}

function drawProjection(page, model, config, assets) {
  const { font, bold, latin, rgb } = assets;
  const {
    x, top, width, height, title, subtitle, axes, basis, horizontalLabel, verticalLabel,
    showFaceLabels = false, showIndices = false, viewSign = 1, showTableWidth = false,
    highlightOperationId = null, highlightFacetIds = null, showFrost = false,
  } = config;
  drawRectTop(page, x, top, width, height, { borderWidth: 0.6, borderColor: rgbOf(rgb, COLOR.rule), color: rgbOf(rgb, COLOR.white) });
  drawTextTop(page, title, x + 10, top + 8, { font: bold, size: 7, color: rgbOf(rgb, COLOR.ink) });
  if (subtitle) drawTextTop(page, subtitle, x + width - 10 - latin.widthOfTextAtSize(subtitle, 5.2), top + 10, { font: latin, size: 5.2, color: rgbOf(rgb, COLOR.muted) });
  const box = { x: x + 34, y: A4.height - top - height + 30, width: width - 52, height: height - 52 };
  const visibility = basis ? { vector: basis.view } : { axis: viewAxis(axes), sign: viewSign };
  const projection = fitProjection(model.solid, axes, box, visibility, basis);
  const visibleFaces = (projection.visibleFaces ?? model.solid.faces).filter((face) => isFaceVisible(face, visibility));
  if (showFrost && model.surface.annotate) {
    fillFaces(page, model, projection, visibleFaces.filter((face) => isFrostedFace(model, face)), { color: COLOR.frost, opacity: 0.3 }, assets);
  }
  if (highlightOperationId) {
    // Within the highlighted group, annotated frosted faces read grey inside a pink outline.
    const groupFaces = visibleFaces.filter((face) => (highlightFacetIds ? highlightFacetIds.has(face.facetId) : face.sourceOperationId === highlightOperationId));
    const frosted = model.surface.annotate ? groupFaces.filter((face) => isFrostedFace(model, face)) : [];
    fillFaces(page, model, projection, groupFaces.filter((face) => !frosted.includes(face)), { color: COLOR.accent, opacity: 0.24, borderColor: COLOR.accent }, assets);
    fillFaces(page, model, projection, frosted, { color: COLOR.frost, opacity: 0.42, borderColor: COLOR.accent }, assets);
  }
  projection.edges.forEach(([a, b]) => page.drawLine({ start: projection.points[a], end: projection.points[b], thickness: 0.52, color: rgbOf(rgb, COLOR.ink) }));
  page.drawLine({
    start: { x: box.x + box.width / 2, y: box.y - 5 }, end: { x: box.x + box.width / 2, y: box.y + box.height + 5 },
    thickness: 0.35, color: rgbOf(rgb, COLOR.rule), dashArray: [3, 3],
  });
  const skippedLabels = drawProjectionAnnotations(page, model, projection, axes || [], {
    showFaceLabels, showIndices, visibility, box,
    indexRadiusX: box.width / 2 + 2, indexRadiusY: box.height / 2 + 2,
  }, assets);
  if (horizontalLabel) {
    const y = projection.bounds.minY - 12;
    drawObjectDimension(page,
      { x: projection.bounds.minX, y }, { x: projection.bounds.maxX, y },
      { x: projection.bounds.minX, y: projection.bounds.minY }, { x: projection.bounds.maxX, y: projection.bounds.minY },
      horizontalLabel, false, assets);
  }
  if (verticalLabel) {
    const xPosition = projection.bounds.minX - 12;
    drawObjectDimension(page,
      { x: xPosition, y: projection.bounds.minY }, { x: xPosition, y: projection.bounds.maxY },
      { x: projection.bounds.minX, y: projection.bounds.minY }, { x: projection.bounds.minX, y: projection.bounds.maxY },
      verticalLabel, true, assets);
  }
  if (showTableWidth && axes[1] === "z") {
    const tableFace = findTableFace(model.solid);
    if (tableFace) {
      const tablePoints = tableFace.vertexIndices.map((index) => projection.points[index]);
      const min = tablePoints.reduce((best, point) => point.x < best.x ? point : best, tablePoints[0]);
      const max = tablePoints.reduce((best, point) => point.x > best.x ? point : best, tablePoints[0]);
      const horizontalAxis = axes[0];
      const values = tableFace.vertexIndices.map((index) => model.solid.vertices[index][horizontalAxis]);
      const label = `T ${fixed(Math.max(...values) - Math.min(...values), 3)}${model.physical ? " u" : ""}`;
      const y = Math.max(...tablePoints.map((point) => point.y)) + 10;
      drawObjectDimension(page, { x: min.x, y }, { x: max.x, y }, min, max, label, false, assets);
    }
  }
  return skippedLabels;
}

function drawSpecRow(page, x, top, width, label, value, assets, accent = false) {
  const { font, latin, latinBold, rgb } = assets;
  drawLineTop(page, { x, y: top + 17 }, { x: x + width, y: top + 17 }, { thickness: 0.35, color: rgbOf(rgb, COLOR.rule) });
  drawTextTop(page, label, x, top + 3, { font, size: 5.7, color: rgbOf(rgb, COLOR.muted) });
  const valueFont = /^[\d+\-.,:/ A-Z²³]+$/.test(value) ? latinBold : font;
  drawTextTop(page, value, x + width - valueFont.widthOfTextAtSize(value, 6.5), top + 2, {
    font: valueFont, size: 6.5, color: rgbOf(rgb, accent ? COLOR.accent : COLOR.ink),
  });
}

function drawCover(page, model, assets, pageNumber) {
  const t = createTranslator(model.locale);
  const { font, bold, latinBold, rgb } = assets;
  drawHeader(page, model, assets, t("切型技术报告"), pageNumber);
  drawTextTop(page, `FACETING DESIGN DOSSIER  /  ${model.indexTeeth} INDEX`, MARGIN, 88, { font: latinBold, size: 6.8, color: rgbOf(rgb, COLOR.accent) });
  drawTextTop(page, model.name, MARGIN, 106, { font: bold, size: 22, color: rgbOf(rgb, COLOR.ink) });
  drawTextTop(page, t("精密切型技术图谱 · 尺寸比例 · 切面编号 · 逐面参数"), MARGIN, 138, { font, size: 7.2, color: rgbOf(rgb, COLOR.muted) });
  const compatibilityLabel = model.compatibility.compatible
    ? (model.locale === "en" ? "Final planar directions match whole teeth." : "最终平面方向符合整齿；此判断不含凹切设备能力。")
    : (model.locale === "en"
      ? `${model.compatibility.incompatibleCount} planar directions need fractional indices; geometry is not rounded.`
      : `${model.compatibility.incompatibleCount} 个平面方向需小数分度；报告保留原方向，不取整。`);
  drawTextTop(page, compatibilityLabel, MARGIN, 149, { font, size: 5.8, color: rgbOf(rgb, COLOR.accent) });
  drawRectTop(page, MARGIN, 158, 519, 2.4, { color: rgbOf(rgb, COLOR.accent) });

  drawTextTop(page, t("ORTHOGRAPHIC STUDY  /  正投影技术图"), MARGIN, 176, { font: bold, size: 6.2, color: rgbOf(rgb, COLOR.ink) });
  let skippedLabels = 0;
  const gap = 8;
  const wideDiagramWidth = (A4.width - MARGIN * 2 - gap) / 2;
  const narrowDiagramWidth = (A4.width - MARGIN * 2 - gap * 2) / 3;
  const sqrt2 = Math.sqrt(2);
  const sqrt6 = Math.sqrt(6);
  const sqrt3 = Math.sqrt(3);
  skippedLabels += drawProjection(page, model, {
    x: MARGIN, top: 190, width: narrowDiagramWidth, height: 158, title: t("斜45°标准视图 / 45°"), subtitle: "OPAQUE",
    basis: {
      horizontal: { x: 1 / sqrt2, y: -1 / sqrt2, z: 0 },
      vertical: { x: -1 / sqrt6, y: -1 / sqrt6, z: 2 / sqrt6 },
      view: { x: 1 / sqrt3, y: 1 / sqrt3, z: 1 / sqrt3 },
    },
    showFaceLabels: true, showFrost: true,
  }, assets);
  skippedLabels += drawProjection(page, model, {
    x: MARGIN + narrowDiagramWidth + gap, top: 190, width: narrowDiagramWidth, height: 158, title: t("顶面视图 / TOP"), subtitle: "OPAQUE +Z",
    axes: ["x", "y"], horizontalLabel: `L ${fixed(model.bounds.size.x, 3)}${model.physical ? " u" : ""}`,
    verticalLabel: `W ${fixed(model.bounds.size.y, 3)}${model.physical ? " u" : ""}`, showIndices: true, showFaceLabels: true, viewSign: 1, showFrost: true,
  }, assets);
  skippedLabels += drawProjection(page, model, {
    x: MARGIN + (narrowDiagramWidth + gap) * 2, top: 190, width: narrowDiagramWidth, height: 158, title: t("底面视图 / BOTTOM"), subtitle: "OPAQUE -Z",
    axes: ["x", "y"], horizontalLabel: `L ${fixed(model.bounds.size.x, 3)}${model.physical ? " u" : ""}`,
    verticalLabel: `W ${fixed(model.bounds.size.y, 3)}${model.physical ? " u" : ""}`, showIndices: true, showFaceLabels: true, viewSign: -1, showFrost: true,
  }, assets);
  skippedLabels += drawProjection(page, model, {
    x: MARGIN, top: 360, width: wideDiagramWidth, height: 158, title: t("正面视图 / FRONT"), subtitle: "OPAQUE +Y",
    axes: ["x", "z"], horizontalLabel: `L ${fixed(model.bounds.size.x, 3)}${model.physical ? " u" : ""}`,
    verticalLabel: `H ${fixed(model.bounds.size.z, 3)}${model.physical ? " u" : ""}`, showFaceLabels: true, viewSign: 1, showTableWidth: true, showFrost: true,
  }, assets);
  skippedLabels += drawProjection(page, model, {
    x: MARGIN + wideDiagramWidth + gap, top: 360, width: wideDiagramWidth, height: 158, title: t("侧面视图 / SIDE"), subtitle: "OPAQUE +X",
    axes: ["y", "z"], horizontalLabel: `W ${fixed(model.bounds.size.y, 3)}${model.physical ? " u" : ""}`,
    verticalLabel: `H ${fixed(model.bounds.size.z, 3)}${model.physical ? " u" : ""}`, showFaceLabels: true, viewSign: 1, showTableWidth: true, showFrost: true,
  }, assets);
  const viewNotes = [
    model.surface.annotate ? t("灰色填充为磨砂面") : "",
    skippedLabels ? t("细小切面的代号见各组参数页") : "",
  ].filter(Boolean).join("  ·  ");
  if (viewNotes) drawTextTop(page, viewNotes, A4.width - MARGIN - font.widthOfTextAtSize(viewNotes, 5.6), 177, { font, size: 5.6, color: rgbOf(rgb, COLOR.muted) });

  const specWidth = 250;
  drawTextTop(page, "DESIGN SPECIFICATION", MARGIN, 540, { font: latinBold, size: 6.2, color: rgbOf(rgb, COLOR.accent) });
  drawTextTop(page, model.name, MARGIN, 557, { font: bold, size: 12.5, color: rgbOf(rgb, COLOR.ink) });
  drawTextTop(page, "SUVA FACET 96  /  TECHNICAL CUT", MARGIN, 578, { font: latinBold, size: 5.6, color: rgbOf(rgb, COLOR.muted) });
  drawSpecRow(page, MARGIN, 595, specWidth, t("分度系统"), `${model.indexTeeth} INDEX`, assets, true);
  drawSpecRow(page, MARGIN, 614, specWidth, t("存储 / 有效记录"), `${model.storedFacetCount} / ${model.effectiveFacetCount} FACES`, assets);
  if (model.physical) {
    const mm = model.physical.size;
    drawSpecRow(page, MARGIN, 633, specWidth, t("外包尺寸 L / W / H（mm）"), `${fixed(mm.x, 2)} / ${fixed(mm.y, 2)} / ${fixed(mm.z, 2)}`, assets);
  } else {
    drawSpecRow(page, MARGIN, 633, specWidth, t("外包尺寸 L / W / H"), `${fixed(model.bounds.size.x, 3)} / ${fixed(model.bounds.size.y, 3)} / ${fixed(model.bounds.size.z, 3)}${model.physical ? " u" : ""}`, assets);
  }
  if (model.surface.frostedCount) drawSpecRow(page, MARGIN, 652, specWidth, t("表面处理"), model.surface.annotate
    ? t("磨砂 {0} / {1} 面 · 已标注", [model.surface.frostedCount, model.effectiveFacetCount])
    : t("按全抛光导出 · 设计含 {0} 个磨砂面", [model.surface.frostedCount]), assets, model.surface.annotate);
  const ratioX = 307;
  drawTextTop(page, "MEASURED RATIOS", ratioX, 540, { font: latinBold, size: 6.2, color: rgbOf(rgb, COLOR.ink) });
  drawSpecRow(page, ratioX, 557, specWidth, "L / W", fixed(model.ratios.lengthWidth, 3), assets);
  drawSpecRow(page, ratioX, 576, specWidth, "H / W", fixed(model.ratios.heightWidth, 3), assets);
  drawSpecRow(page, ratioX, 595, specWidth, "VOL / W³", fixed(model.ratios.volumeWidth3, 3), assets);
  drawSpecRow(page, ratioX, 614, specWidth, "AREA / W²", fixed(model.ratios.areaWidth2, 3), assets);
  drawSpecRow(page, ratioX, 633, specWidth, model.physical ? "CENTROID Z (u)" : "CENTROID Z", fixed(model.centroid.z, 3), assets);
  if (model.physical) drawSpecRow(page, ratioX, 652, specWidth, "VOLUME mm³", fixed(model.physical.volume, 2), assets);

  drawTextTop(page, t("FACET STRUCTURE  /  切面结构"), MARGIN, 674, { font: bold, size: 6.2, color: rgbOf(rgb, COLOR.ink) });
  model.regions.forEach((region, index) => {
    const x = MARGIN + index * 176;
    drawRectTop(page, x, 690, 166, 53, { color: rgbOf(rgb, index % 2 ? COLOR.white : COLOR.soft), borderColor: rgbOf(rgb, COLOR.rule), borderWidth: 0.35 });
    drawTextTop(page, region.label, x + 10, 700, { font: bold, size: 7, color: rgbOf(rgb, COLOR.ink) });
    const groupsLabel = `${region.groups.length} GROUPS`;
    drawTextTop(page, groupsLabel, x + 10, 720, { font: assets.latin, size: 5.6, color: rgbOf(rgb, COLOR.muted) });
    if (model.surface.annotate && region.frostedCount) drawTextTop(page, t("磨砂 {0} 面", [region.frostedCount]), x + 10, 731, { font, size: 5.6, color: rgbOf(rgb, COLOR.accent) });
    const faceLabel = `${region.facetCount} FACES`;
    drawTextTop(page, faceLabel, x + 156 - assets.latinBold.widthOfTextAtSize(faceLabel, 8.5), 715, { font: assets.latinBold, size: 8.5, color: rgbOf(rgb, COLOR.ink) });
  });
  if (!model.includeGirdle && model.girdleSummary.facetCount > 0) {
    const noteX = MARGIN + model.regions.length * 176;
    drawRectTop(page, noteX, 690, 166, 53, { borderColor: rgbOf(rgb, COLOR.rule), borderWidth: 0.35 });
    drawTextTop(page, t("腰部 GIRDLE"), noteX + 10, 700, { font: bold, size: 7, color: rgbOf(rgb, COLOR.muted) });
    drawTextTop(page, t("{0} FACES · 逐面表未导出", [model.girdleSummary.facetCount]), noteX + 10, 720, { font, size: 5.6, color: rgbOf(rgb, COLOR.muted) });
  }
  const equipmentLine = model.locale === 'en'
    ? `Indices: ${model.indexTeeth} teeth. Compatible wheels (all planar cuts): ${model.equipment.supportedTeeth.join(', ') || 'none'}.`
    : `读数采用 ${model.indexTeeth} 分度 · 兼容盘（全部平切工序）：${model.equipment.supportedTeeth.join('、') || '无'}`;
  drawTextTop(page, equipmentLine, MARGIN, 748, { font, size: 6.1, color: rgbOf(rgb, COLOR.ink) });
  const notice = model.locale === 'en'
    ? (model.indexTeeth !== 96 ? 'Non-96 indices: do not use these readings on a 96-tooth wheel.' : '') + (!model.equipment.compatibleWith96 ? ' This design cannot be cut on whole 96-wheel teeth.' : '')
    : model.equipment.notice;
  drawTextTop(page, notice, MARGIN, 761, { font, size: 6.1, color: rgbOf(rgb, COLOR.accent) });
  if (model.unitNote) drawTextTop(page, model.unitNote, MARGIN, 762, { font, size: 5.8, color: rgbOf(rgb, COLOR.muted) });
  drawTextTop(page, model.hardwareNote, MARGIN, 774, { font, size: 5.8, color: rgbOf(rgb, COLOR.muted) });
  if (model.concaveOperations.length) drawTextTop(page, model.locale === "en"
    ? `Concave appendix: ${model.activeConcaveCount} active / ${model.concaveOperations.length} stored operations. Curved surfaces are not flat facet instructions.`
    : `凹切附录：${model.activeConcaveCount} 个启用 / ${model.concaveOperations.length} 个存储工序；曲面不计入逐面平切指令。`, MARGIN, 785, { font, size: 5.7, color: rgbOf(rgb, COLOR.accent) });
  if (model.omittedFacetCount > 0 && !model.concaveOperations.length) {
    drawTextTop(page, t("最终实体已省略 {0} 条被后续切割覆盖的存储记录；完整 CUT STACK 请查阅 JSON 主文件。", [model.omittedFacetCount]), MARGIN, 789, {
      font, size: 5.8, color: rgbOf(rgb, COLOR.accent),
    });
  }
}

function drawGroupAnalysis(page, model, region, group, top, assets) {
  const t = createTranslator(model.locale);
  const { font, bold, latin, latinBold, rgb } = assets;
  const diagramWidth = 226;
  const projection = region.id === "girdle"
    ? {
      axes: ["x", "z"], viewSign: 1,
      title: t("腰部正视 / GIRDLE FRONT"), subtitle: "OPAQUE +Y",
      horizontalLabel: `L ${fixed(model.bounds.size.x, 3)}${model.physical ? " u" : ""}`,
      verticalLabel: `H ${fixed(model.bounds.size.z, 3)}${model.physical ? " u" : ""}`,
    }
    : {
      axes: ["x", "y"], viewSign: region.id === "crown" ? 1 : -1,
      title: region.id === "crown" ? t("冠部顶视 / CROWN TOP") : t("亭部底视 / PAVILION BOTTOM"),
      subtitle: region.id === "crown" ? "OPAQUE +Z" : "OPAQUE -Z",
      horizontalLabel: `L ${fixed(model.bounds.size.x, 3)}${model.physical ? " u" : ""}`,
      verticalLabel: `W ${fixed(model.bounds.size.y, 3)}${model.physical ? " u" : ""}`,
    };
  drawProjection(page, model, {
    x: MARGIN, top, width: diagramWidth, height: 160,
    ...projection, highlightOperationId: group.id,
    // A grid machining group is part of one layer: highlight its own facets.
    highlightFacetIds: group.id.includes("#") ? new Set(group.facets.map((facet) => facet.id)) : null,
  }, assets);
  if (model.surface.annotate && group.frostedCount) {
    // Legend in the free bottom-left corner, below the dimension lines.
    let x = MARGIN + 10;
    [[COLOR.accent, 0.24, t("本组抛光")], [COLOR.frost, 0.42, t("本组磨砂")]].forEach(([color, opacity, label]) => {
      drawRectTop(page, x, top + 149, 7, 5, { color: rgbOf(rgb, color), opacity, borderColor: rgbOf(rgb, COLOR.accent), borderWidth: 0.5 });
      drawTextTop(page, label, x + 10, top + 148.5, { font, size: 5.4, maxWidth: 200, color: rgbOf(rgb, COLOR.muted) });
      x += 10 + font.widthOfTextAtSize(label, 5.4) + 12;
    });
  }
  const panelX = MARGIN + diagramWidth + 17;
  const panelWidth = 276;
  drawRectTop(page, panelX, top, panelWidth, 160, { color: rgbOf(rgb, COLOR.soft) });
  drawTextTop(page, region.label, panelX + 12, top + 12, { font, size: 6, color: rgbOf(rgb, COLOR.muted) });
  drawTextTop(page, group.label, panelX + 12, top + 29, { font: bold, size: 11, color: rgbOf(rgb, COLOR.ink) });
  const angles = group.facets.map((facet) => facet.industryAngleDeg);
  const depths = group.facets.map((facet) => facet.depth);
  const angleRange = angles.length ? `${formatAngle(Math.min(...angles))}°  /  ${formatAngle(Math.max(...angles))}°` : "-";
  const depthRange = depths.length ? `${formatDepth(Math.min(...depths))}  /  ${formatDepth(Math.max(...depths))}` : "-";
  drawSpecRow(page, panelX + 12, top + 51, panelWidth - 24, t("记录面"), `${group.facets.length} FACES`, assets);
  drawSpecRow(page, panelX + 12, top + 70, panelWidth - 24, t("重复 / 镜像"), `${group.repeat} / ${group.mirror ? `+${group.mirror}` : "AXIS"}`, assets);
  drawSpecRow(page, panelX + 12, top + 89, panelWidth - 24, t("行业角范围"), angleRange, assets);
  drawSpecRow(page, panelX + 12, top + 108, panelWidth - 24, t(model.physical ? "深度范围（u）" : "深度范围"), depthRange, assets);
  if (model.surface.annotate) drawSpecRow(page, panelX + 12, top + 127, panelWidth - 24, t("表面处理"), group.frostedCount
    ? t("磨砂 {0} / {1} 面", [group.frostedCount, group.facets.length]) : t("全部抛光"), assets, group.frostedCount > 0);
  const indices = group.facets.map((facet) => String(reportIndex(facet, model.indexTeeth)).padStart(2, "0")).join("-");
  const indexTop = model.surface.annotate ? top + 149 : top + 134;
  drawTextTop(page, "INDEX", panelX + 12, indexTop, { font: latinBold, size: 5.6, color: rgbOf(rgb, COLOR.accent) });
  drawTextTop(page, indices.length > 64 ? `${indices.slice(0, 61)}...` : indices, panelX + 50, indexTop - 1, { font: latin, size: 5.4, color: rgbOf(rgb, COLOR.ink) });
}

function drawGroupPage(page, model, descriptor, assets) {
  const t = createTranslator(model.locale);
  const { font, bold, latin, rgb } = assets;
  const { region, group, rows, part, parts, pageNumber } = descriptor;
  drawHeader(page, model, assets, `${group.label} / ${region.label}`, pageNumber);
  drawTextTop(page, "FACET GROUP SCHEDULE", MARGIN, 88, { font: assets.latinBold, size: 6.2, color: rgbOf(rgb, COLOR.accent) });
  drawTextTop(page, group.label, MARGIN, 104, { font: bold, size: 18, color: rgbOf(rgb, COLOR.ink) });
  const summary = t("{0} · {1} 面 · {2}/{3}", [region.label, group.facets.length, part, parts]);
  drawTextTop(page, summary, A4.width - MARGIN - font.widthOfTextAtSize(summary, 7), 113, { font, size: 7, color: rgbOf(rgb, COLOR.muted) });
  drawGroupAnalysis(page, model, region, group, 140, assets);
  const columns = model.surface.annotate ? [
    { x: MARGIN, label: t("组 / 面") }, { x: 133, label: t("索引") }, { x: 170, label: t("行业角") },
    { x: 222, label: t("几何 β") }, { x: 274, label: t(model.physical ? "深度 u" : "深度") }, { x: 318, label: t("方位角") },
    { x: 370, label: t("表面") }, { x: 432, label: t(model.physical ? "法向 / 偏移（u）" : "裁切平面 normal / offset") },
  ] : [
    { x: MARGIN, label: t("组 / 面") }, { x: 143, label: t("索引") }, { x: 188, label: t("行业角") },
    { x: 249, label: t("几何 β") }, { x: 310, label: t(model.physical ? "深度 u" : "深度") }, { x: 365, label: t("方位角") },
    { x: 435, label: t(model.physical ? "法向 / 偏移（u）" : "裁切平面 normal / offset") },
  ];
  const planeColumn = columns.length - 1;
  const intentLines = constructionLines(group);
  intentLines.forEach((line, index) => drawTextTop(page, line, MARGIN, 310 + index * 10, {
    font, size: 7, color: rgbOf(rgb, group.construction.status === MEET_STATUS.VALID ? COLOR.accent : COLOR.muted),
  }));
  const tableTop = 320 + intentLines.length * 10;
  drawRectTop(page, MARGIN, tableTop, 519, 24, { color: rgbOf(rgb, COLOR.ink) });
  columns.forEach((column, columnIndex) => drawTextTop(page, column.label, column.x + 5, tableTop + 8, { font: bold, size: columnIndex === planeColumn ? 5.6 : 6.2, color: rgbOf(rgb, COLOR.white) }));
  const rowHeight = 22.5;
  rows.forEach((row, index) => {
    const top = tableTop + 24 + index * rowHeight;
    drawRectTop(page, MARGIN, top, 519, rowHeight, { color: rgbOf(rgb, row.frosted ? COLOR.frostRow : index % 2 ? COLOR.white : COLOR.soft) });
    const values = [`${row.group} / ${row.face}`, row.index, row.industryAngle, row.beta, row.depth, row.azimuth,
      ...(model.surface.annotate ? [row.finish] : []), row.plane];
    columns.forEach((column, columnIndex) => {
      const finish = model.surface.annotate && columnIndex === planeColumn - 1;
      drawTextTop(page, values[columnIndex], column.x + 5, top + 8.5, {
        font: columnIndex === 0 || finish ? bold : latin, size: columnIndex === planeColumn ? 5.2 : 6.3,
        maxWidth: (columns[columnIndex + 1]?.x ?? A4.width - MARGIN) - column.x - 10,
        color: rgbOf(rgb, finish && row.frosted ? COLOR.accent : COLOR.ink),
      });
    });
  });
  const tableBottom = tableTop + 24 + rows.length * rowHeight;
  drawLineTop(page, { x: MARGIN, y: tableBottom }, { x: A4.width - MARGIN, y: tableBottom }, { thickness: 0.7, color: rgbOf(rgb, COLOR.ink) });
}

function drawConcavePage(page, model, descriptor, assets) {
  const { font, bold, latinBold, rgb } = assets;
  const en = model.locale === "en";
  drawHeader(page, model, assets, en ? "Concave operations" : "凹切工序附录", descriptor.pageNumber);
  drawTextTop(page, "CONCAVE TOOL SCHEDULE", MARGIN, 88, { font: latinBold, size: 6.8, color: rgbOf(rgb, COLOR.accent) });
  drawTextTop(page, en ? "Independent subtractive tools" : "独立凹切刀具参数", MARGIN, 108, { font: bold, size: 20, color: rgbOf(rgb, COLOR.ink) });
  if (model.unitNote) drawTextTop(page, model.unitNote, MARGIN, 153, { font, size: 5.8, color: rgbOf(rgb, COLOR.muted) });
  drawTextTop(page, model.hardwareNote, MARGIN, 144, { font, size: 6.3, color: rgbOf(rgb, COLOR.muted) });
  drawTextTop(page, en
    ? "Project coordinates; rotation is around machine Z, independent of the planar index gear. V wheel length is its axial width."
    : "刀具使用项目坐标，按角度绕机台 Z 轴重复，不套用平切齿数。V 形轮的全长指轴向宽度。", MARGIN, 161, { font, size: 6.3, color: rgbOf(rgb, COLOR.muted) });
  descriptor.operations.forEach((cut, index) => {
    const top = 194 + index * 190;
    drawRectTop(page, MARGIN, top, 519, 175, { color: rgbOf(rgb, COLOR.soft) });
    drawTextTop(page, `${cut.code} · ${cut.label || cut.id}`, MARGIN + 12, top + 12, { font: bold, size: 11, maxWidth: 330, color: rgbOf(rgb, COLOR.ink) });
    const status = cut.enabled ? (en ? "ENABLED" : "已启用") : (en ? "DISABLED" : "已停用");
    drawTextTop(page, status, MARGIN + 429, top + 15, { font, size: 7, color: rgbOf(rgb, cut.enabled ? COLOR.accent : COLOR.muted) });
    const vector = (value) => value.map((part) => fixed(part, 6)).join(", ");
    const rows = [
      [en ? "Tool / ID" : "刀具 / ID", `${cut.type === "sphere" ? (en ? "Sphere" : "球刀") : cut.type === "v-wheel" ? (en ? "V-edged wheel" : "V 形开槽轮") : cut.type === "triangular-prism" ? (en ? "Triangular prism" : "三角柱刀") : (en ? "Cylinder" : "圆柱刀")} / ${cut.id}`],
      cut.type === "triangular-prism"
        ? [en ? "Width / length / tip angle" : "宽度 / 长度 / 尖角", `${fixed(cut.width, 6)} / ${fixed(cut.length, 6)} / ${fixed(cut.tipAngle, 2)}°`]
        : [en ? "Radius / full length" : "半径 / 全长", `${fixed(cut.radius, 6)} / ${cut.type !== "sphere" ? fixed(cut.length, 6) : "-"}`],
      [en ? "Center (X, Y, Z)" : "中心 (X, Y, Z)", vector(cut.position)],
      [en ? "Axis (X, Y, Z)" : "轴向 (X, Y, Z)", cut.type !== "sphere" ? vector(cut.axis) : "-"],
      [en ? "Repeat / phase" : "重复数 / 起始方位", `${cut.repeat} / ${fixed(cut.phaseDeg, 6)}°`],
      [en ? "Resolution / final patches" : "圆周细分 / 最终面片", `${cut.segments} / ${cut.surfacePatchCount}`],
    ];
    rows.forEach(([label, value], row) => drawSpecRow(page, MARGIN + 12, top + 36 + row * 20, 495, label, value, assets));
  });
}

/** Noto Serif SC's `locl` swaps Latin digits and punctuation for full-width
 * glyphs narrowed only by GPOS, which pdf-lib does not apply: every digit would
 * print 1 em wide. The default glyphs carry their true advance; CJK is unchanged. */
export const CJK_FONT_FEATURES = Object.freeze({ locl: false });
// fontkit writes its resolved features back into the object it receives.
export const cjkFontFeatures = () => ({ ...CJK_FONT_FEATURES });

export async function createFacetReportPdfBytes(input, resources) {
  const t = createTranslator(input.locale ?? "zh-CN");
  const [{ PDFDocument, StandardFonts, degrees, rgb }, fontkit] = await Promise.all([import("pdf-lib"), import("@pdf-lib/fontkit")]);
  const { regularBytes, boldBytes, logoBytes = null } = resources;
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit.default ?? fontkit);
  const [font, bold, latin, latinBold, logo] = await Promise.all([
    pdf.embedFont(regularBytes, { features: cjkFontFeatures() }), pdf.embedFont(boldBytes, { features: cjkFontFeatures() }), pdf.embedFont(StandardFonts.Helvetica),
    pdf.embedFont(StandardFonts.HelveticaBold), logoBytes ? pdf.embedPng(logoBytes) : null,
  ]);
  const model = createFacetReportModel(input);
  const assets = { font, bold, latin, latinBold, logo, degrees, rgb };
  buildFacetReportPages(model).forEach((descriptor) => {
    const page = pdf.addPage([A4.width, A4.height]);
    if (descriptor.kind === "cover") drawCover(page, model, assets, descriptor.pageNumber);
    else if (descriptor.kind === "concave") drawConcavePage(page, model, descriptor, assets);
    else drawGroupPage(page, model, descriptor, assets);
  });
  if (input.document.metadata?.sizeWeight && model.physical) {
    const measures = measureSize(input.document, model.solid);
    const material = input.document.metadata.sizeWeight;
    const values = sizeAtScale(measures, model.physical.millimetersPerModelUnit, material.sg);
    const page = pdf.addPage([A4.width, A4.height]);
    drawHeader(page, model, assets, t('尺寸与重量'), pdf.getPageCount());
    drawTextTop(page, t('尺寸与重量'), MARGIN, 88, { font: bold, size: 18, color: rgbOf(rgb, COLOR.ink) });
    const rows = [['成品长度 L', values.length, 'mm'], ['成品宽度 W', values.width, 'mm'], ['总高 H', values.height, 'mm'], ['冠高 C', values.crown, 'mm'], ['亭深 P', values.pavilion, 'mm'], ['腰厚 G', values.girdle, 'mm'], ['台面长 T', values.tableLength, 'mm'], ['台面宽 U', values.tableWidth, 'mm'], ['体积', values.volume, 'mm³'], ['估算成品重量', values.weight, 'ct']];
    rows.forEach(([label,value,unit], i) => {
      drawTextTop(page, t(label), MARGIN, 140+i*30, { font, size: 11, color: rgbOf(rgb, COLOR.ink) });
      drawTextTop(page, `${value == null ? '—' : value.toFixed(3)} ${unit}`, 300, 140+i*30, { font, size: 11, color: rgbOf(rgb, COLOR.ink) });
    });
    drawTextTop(page, `${MATERIAL_SG.some(([name]) => name === material.material) ? t(material.material) : material.material} · SG ${material.sg}`, MARGIN, 470, { font, size: 11, color: rgbOf(rgb, COLOR.ink) });
    if (measures.girdleStatus === 'uneven') drawTextTop(page, t('腰线不平齐：冠高、亭深与腰厚采用腰线包络。'), MARGIN, 530, { font, size: 9, color: rgbOf(rgb, COLOR.muted) });
    drawTextTop(page, t('比重预设仅作估算，可按实测修改；未提供真实原石重量，不计算出成率。'), MARGIN, 500, { font, size: 9, color: rgbOf(rgb, COLOR.muted) });
  }
  pdf.setTitle(t("{0} - 切磨技术报告", [model.name]));
  pdf.setSubject(`Facet ${model.indexTeeth} index planar instructions, concave tools and measured vector drawings`);
  pdf.setAuthor(t("SUVA 切磨工作台"));
  pdf.setCreator("SUVA Facet 96");
  return pdf.save({ useObjectStreams: true });
}

/** Static resources follow the deployment base, e.g. GitHub Pages under /OpenGemCutting/. */
export function reportAssetUrl(file, base = import.meta.env?.BASE_URL ?? "/") {
  return `${base.endsWith("/") ? base : `${base}/`}${file}`;
}

export async function createFacetReportPdf(input) {
  const [regularBytes, boldBytes, logoBytes] = await Promise.all([
    fetchBytes(reportAssetUrl("fonts/NotoSerifSC-Light.ttf")), fetchBytes(reportAssetUrl("fonts/NotoSerifSC-SemiBold.ttf")),
    fetchBytes(reportAssetUrl("brand/logo-report.png")).catch(() => null),
  ]);
  const bytes = await createFacetReportPdfBytes(input, { regularBytes, boldBytes, logoBytes });
  return new Blob([bytes], { type: "application/pdf" });
}

export async function downloadFacetReport(input) {
  const t = createTranslator(input.locale ?? "zh-CN");
  const blob = await createFacetReportPdf(input);
  const safeName = safeFileStem(input.document.name);
  downloadBlob(blob, t("{0}-切磨技术报告.pdf", [safeName]));
}
