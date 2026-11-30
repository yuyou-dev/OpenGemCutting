import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import {
  createWorkbenchDocument,
  ensureTableFacet,
} from '../domain/document.js';
import {
  createPresetStockDocument,
  STOCK_PRESETS,
} from '../domain/stockPresets.js';
import {
  createCommandHistory,
  createReplaceDocumentCommand,
  executeFacetingCommand,
  exportFacetingJSON,
  importFacetingJSON,
  redoFacetingCommand,
  undoFacetingCommand,
  validateFacetingDocument,
} from '../domain/faceting.js';
import {
  HORIZONTAL_COPLANAR_TOLERANCE,
  enumerateTopologyVertices,
  generateDualJumpCandidates,
  solveDualMeet,
  summarizeEffectiveFacets,
} from '../domain/meetJump.js';
import {
  formatMeetTargetSource,
  solveDraftConstruction,
} from '../domain/cutConstruction.js';
import { buildConstructionStages } from '../domain/constructionHistory.js';
import {
  constructionPrefix,
  groupFacets,
  inspectDesign,
  planDesign,
  solveDocument,
  topologyOf,
} from './designOperations.js';
import { readAscDesign } from '../domain/gemcadAsc.js';
import { readGcsDesign, writeGcsDesign } from '../domain/formats/gcs.js';
import { designFromDocument, documentFromDesign } from '../domain/formats/planeDesign.js';
import { exportDocumentObj } from '../domain/formats/obj.js';
import { createFacetReportModel, findTableFace } from '../report/pdfReport.js';
import { measurePolyhedron } from '../domain/geometry.js';

const coords = (vertex) => ({
  x: vertex.fallbackWorldPoint[0],
  y: vertex.fallbackWorldPoint[1],
  z: vertex.fallbackWorldPoint[2],
});

function buildNovice10Asc({ tableDistance = 0.274800000005, extraTableDistance = null } = {}) {
  const twelve = '6 18 24 30 42 48 54 66 72 78 90 96';
  const lines = [
    'GemCad 5.0',
    'g96 0.0',
    'y 1 n',
    'I 2.417',
    `a -41.000000000000 0.428884777124891 ${twelve} n P1`,
    `a 90.000000000000 0.705000000000000 ${twelve} n G1`,
    'a 44.180000000000 0.542930300072338 24 48 72 96 n C1',
    'a 37.000000000000 0.481748246615917 6 18 30 42 54 66 78 90 n C2',
    'a 24.000000000000 0.405788444785040 6 18 30 42 54 66 78 90 n C3',
    'a 30.003517955896 0.443899551415144 12 36 60 84 n C4',
    `a 0.000000000000 ${tableDistance.toFixed(15)} 96 n T1`,
  ];
  if (extraTableDistance !== null) {
    lines.push(`a 0.000000000000 ${extraTableDistance.toFixed(15)} 96 n T2`);
  }
  return lines.join('\n');
}

function importNovice10Document(options) {
  const parsed = readAscDesign(buildNovice10Asc(options));
  assert.ok(parsed.design);
  const converted = documentFromDesign(parsed.design);
  assert.ok(converted.document);
  return converted;
}

test('Novice 10: reordering T1 after C1-C4 and locking single-point Meet solves exact 49-facet table and exports cleanly', () => {
  // Start with a shallow rough table (higher +Z offset = 0.42) so the C3 × C4 crown meetpoints form untouched.
  const { document: initial } = importNovice10Document({ tableDistance: 0.42 });
  const initialGroups = groupFacets(initial);
  const tableId = initialGroups.find((g) => g.facets[0].metadata?.operationType === 'table').id;
  assert.equal(initialGroups[0].id, tableId);

  const reorderedOrder = [
    ...initialGroups.filter((g) => g.id !== tableId).map((g) => g.id),
    tableId,
  ];
  const reordered = planDesign(initial, [{ kind: 'reorder', order: reorderedOrder }]).document;
  assert.equal(groupFacets(reordered).at(-1).id, tableId);

  const beforeTableSolid = constructionPrefix(reordered, tableId);
  const { vertices } = topologyOf(beforeTableSolid);
  const c3Group = groupFacets(reordered).find((g) => g.facets[0].label.startsWith('C3'));
  const c4Group = groupFacets(reordered).find((g) => g.facets[0].label.startsWith('C4'));
  assert.ok(c3Group && c4Group);

  const crownTableVertex = vertices.find((vertex) => (
    vertex.sourceOperationIds.includes(c3Group.id)
    && vertex.sourceOperationIds.includes(c4Group.id)
    && Math.abs(coords(vertex).z - 0.274800000005) < 1e-4
  ));
  assert.ok(crownTableVertex, 'expected C3 × C4 crown intersection vertex on beforeSolid');

  const operations = groupFacets(reordered).map((g) => ({ id: g.id, label: g.facets[0].label }));
  const sourceLabel = formatMeetTargetSource(crownTableVertex, reordered.facets, operations);
  assert.match(sourceLabel, /C3:/);
  assert.match(sourceLabel, /C4:/);

  const solved = planDesign(reordered, [{
    kind: 'cut',
    patternId: tableId,
    meet: { a: crownTableVertex.topologyKey },
  }]).document;

  const tableFacet = solved.facets.find((f) => f.patternId === tableId);
  assert.equal(tableFacet.industryAngleDeg, 0);
  assert.ok(Math.abs(tableFacet.plane.normal.z - 1) < 1e-12);
  assert.equal(tableFacet.metadata?.construction?.type, 'vertex-meet');

  const summary = inspectDesign(solved);
  assert.equal(summary.effectiveCutPlanes, 49);
  const solvedSolid = solveDocument(solved);
  assert.equal(solvedSolid.vertices.length, 45);
  const tableFace = findTableFace(solvedSolid);
  assert.equal(tableFace?.vertexIndices.length, 8);
  assert.equal(tableFace?.sourceOperationId, tableId);

  const stages = buildConstructionStages(solved);
  const tableStage = stages.find((stage) => stage.id === tableId);
  assert.equal(tableStage?.construction?.status, 'valid');

  // Lossless JSON roundtrip without schema migration.
  const jsonText = exportFacetingJSON(solved);
  const reimported = ensureTableFacet(importFacetingJSON(jsonText));
  assert.equal(validateFacetingDocument(reimported).valid, true);
  assert.equal(inspectDesign(reimported).effectiveCutPlanes, 49);

  // GCS roundtrip keeps all 49 facets and 45 vertices.
  const gcsOut = designFromDocument(solved, { target: 'GCS' });
  const writtenGcs = writeGcsDesign(gcsOut.design, { diagnostics: gcsOut.diagnostics });
  assert.notEqual(writtenGcs.status, 'error');
  assert.ok(writtenGcs.text);
  const gcsRoundtrip = readGcsDesign(writtenGcs.text);
  assert.equal(gcsRoundtrip.summary.facetCount, 49);

  // Millimeter OBJ export keeps 49 non-degenerate polygonal faces.
  const objPolygons = exportDocumentObj(solved, { solid: solvedSolid, triangulate: false });
  const objFaces = objPolygons.text.split('\n').filter((line) => line.startsWith('f '));
  assert.equal(objFaces.length, 49);
  const objTriangles = exportDocumentObj(solved, { solid: solvedSolid, triangulate: true });
  assert.ok(objTriangles.faceCount >= 86);
});

test('adding a deeper 0° table cut overwrites earlier rough table to 0 effective facets while preserving stack history and undo/redo', () => {
  const { document: rough } = importNovice10Document({ tableDistance: 0.42 });
  const roughTableId = groupFacets(rough).find((g) => g.facets[0].metadata?.operationType === 'table').id;

  const currentSolid = solveDocument(rough);
  const { vertices } = topologyOf(currentSolid);
  const c3Group = groupFacets(rough).find((g) => g.facets[0].label.startsWith('C3'));
  const c4Group = groupFacets(rough).find((g) => g.facets[0].label.startsWith('C4'));
  const crownVertex = vertices.find((vertex) => (
    vertex.sourceOperationIds.includes(c3Group.id)
    && vertex.sourceOperationIds.includes(c4Group.id)
    && Math.abs(coords(vertex).z - 0.274800000005) < 1e-4
  ));
  assert.ok(crownVertex);

  const recut = planDesign(rough, [{
    kind: 'cut',
    patternId: 'table-finish',
    label: 'T2 台面',
    region: 'crown',
    draft: {
      industryAngle: 0,
      depth: 0.7,
      baseIndex: 0,
      repeat: 1,
      mirrorOffset: 0,
      patternMode: 'symmetric',
    },
    meet: { a: crownVertex.topologyKey },
  }]).document;

  const inspected = inspectDesign(recut);
  assert.equal(inspected.effectiveCutPlanes, 49);
  const solid = solveDocument(recut);
  assert.equal(solid.vertices.length, 45);
  const roughGroup = inspected.groups.find((g) => g.patternId === roughTableId);
  const finishGroup = inspected.groups.find((g) => g.patternId === 'table-finish');
  assert.ok(roughGroup && finishGroup);
  assert.equal(roughGroup.effectivePlanes, 0);
  assert.equal(roughGroup.generatedPlanes, 1);
  assert.equal(finishGroup.effectivePlanes, 1);
  assert.equal(recut.facets.find((f) => f.patternId === 'table-finish').metadata?.operationType, 'table');

  // Report omits overwritten T1 from effective facet rows while finding T2 as the +Z table face.
  const report = createFacetReportModel({
    document: recut,
    solid,
    metrics: measurePolyhedron(solid),
  });
  assert.equal(report.effectiveFacetCount, 49);
  assert.equal(report.omittedFacetCount, 1);
  assert.equal(findTableFace(solid)?.sourceOperationId, 'table-finish');

  // A shallower 0° table cut above T2 removes no material and is blocked as a no-op.
  assert.throws(() => planDesign(recut, [{
    kind: 'cut',
    patternId: 'table-too-shallow',
    label: 'T3 台面',
    region: 'crown',
    draft: {
      industryAngle: 0,
      depth: 0.2,
      baseIndex: 0,
      repeat: 1,
      mirrorOffset: 0,
      patternMode: 'symmetric',
    },
  }]), { code: 'CUT_BLOCKED' });

  // Undo and redo preserve both stack history and effective geometry.
  let history = createCommandHistory(rough);
  history = executeFacetingCommand(history, createReplaceDocumentCommand(recut, { description: '添加 T2 台面' }));
  assert.equal(inspectDesign(history.present).effectiveCutPlanes, 49);
  history = undoFacetingCommand(history);
  assert.equal(inspectDesign(history.present).groups.find((g) => g.patternId === roughTableId).effectivePlanes, 1);
  assert.equal(history.present.facets.some((f) => f.patternId === 'table-finish'), false);
  history = redoFacetingCommand(history);
  assert.equal(inspectDesign(history.present).groups.find((g) => g.patternId === roughTableId).effectivePlanes, 0);
  assert.equal(inspectDesign(history.present).groups.find((g) => g.patternId === 'table-finish').effectivePlanes, 1);
});

test('0° horizontal Dual Meet locks mirror-symmetric coplanar pairs, blocks height mismatches without tilting, and flags upstream coplanarity drift as stale', () => {
  const { document: initial } = importNovice10Document({ tableDistance: 0.42 });
  const groups = groupFacets(initial);
  const tableId = groups.find((g) => g.facets[0].metadata?.operationType === 'table').id;
  const reordered = planDesign(initial, [{
    kind: 'reorder',
    order: [...groups.filter((g) => g.id !== tableId).map((g) => g.id), tableId],
  }]).document;

  const beforeSolid = constructionPrefix(reordered, tableId);
  const topology = topologyOf(beforeSolid);
  const c3Id = groupFacets(reordered).find((g) => g.facets[0].label.startsWith('C3')).id;
  const c4Id = groupFacets(reordered).find((g) => g.facets[0].label.startsWith('C4')).id;
  const coplanarCrownVertices = topology.vertices.filter((v) => (
    v.sourceOperationIds.includes(c3Id)
    && Math.abs(coords(v).z - 0.274800000005) < 1e-4
  ));
  assert.ok(coplanarCrownVertices.length >= 4);

  // Pick a mirror-symmetric pair across X or Y that would fail sloped Dual Meet with non-unique-angle!
  const targetA = coplanarCrownVertices[0];
  const targetB = coplanarCrownVertices.find((v) => (
    v.topologyKey !== targetA.topologyKey
    && Math.abs(coords(v).y - coords(targetA).y) < 1e-5
    && Math.abs(coords(v).x + coords(targetA).x) < 1e-5
  )) ?? coplanarCrownVertices.find((v) => (
    v.topologyKey !== targetA.topologyKey
    && Math.abs(coords(v).x - coords(targetA).x) < 1e-5
    && Math.abs(coords(v).y + coords(targetA).y) < 1e-5
  )) ?? coplanarCrownVertices[1];

  const directHorizontal = solveDualMeet({
    targetA,
    targetB,
    baseIndex: 0,
    indexTeeth: 96,
    region: 'crown',
    stock: reordered.stock,
    fixedAngle: true,
  });
  assert.equal(directHorizontal.status, 'valid');
  assert.equal(directHorizontal.industryAngleDeg, 0);
  assert.ok(directHorizontal.residual <= HORIZONTAL_COPLANAR_TOLERANCE);

  const dualCandidates = generateDualJumpCandidates({
    baseSolid: beforeSolid,
    targetA,
    baseIndex: 0,
    indexTeeth: 96,
    region: 'crown',
    stock: reordered.stock,
    fixedAngle: true,
    targets: topology.vertices,
  });
  assert.ok(dualCandidates.length >= coplanarCrownVertices.length - 1);
  assert.ok(dualCandidates.every((item) => item.industryAngleDeg === 0));

  const dualLocked = planDesign(reordered, [{
    kind: 'cut',
    patternId: tableId,
    meet: { a: targetA.topologyKey, b: targetB.topologyKey },
  }]).document;
  const dualFacet = dualLocked.facets.find((f) => f.patternId === tableId);
  assert.equal(dualFacet.industryAngleDeg, 0);
  assert.equal(dualFacet.metadata?.construction?.type, 'dual-meet');
  assert.equal(buildConstructionStages(dualLocked).find((s) => s.id === tableId)?.construction?.status, 'valid');

  // Non-coplanar second point: keeps 0° angle untouched and reports heightDelta conflict.
  const lowerVertex = topology.vertices.find((v) => Math.abs(coords(v).z - coords(targetA).z) > 0.05);
  assert.ok(lowerVertex);
  const mismatch = solveDraftConstruction({
    draft: {
      indexTeeth: 96,
      industryAngle: 0,
      depth: 0.5,
      baseIndex: 0,
      repeat: 1,
      mirrorOffset: 0,
      patternMode: 'symmetric',
      fixedAngle: true,
    },
    region: 'crown',
    stock: reordered.stock,
    meet: { target: targetA, secondTarget: lowerVertex },
    baseSolid: beforeSolid,
    topology,
    fixedAngle: true,
  });
  assert.equal(mismatch.draft.industryAngle, 0);
  assert.equal(mismatch.meet.status, 'unreachable');
  assert.equal(mismatch.meet.reason, 'non-coplanar-horizontal');
  assert.ok(mismatch.meet.heightDelta > 0.05);
  assert.match(mismatch.meet.message, /ΔZ =/);

  assert.throws(() => planDesign(reordered, [{
    kind: 'cut',
    patternId: tableId,
    meet: { a: targetA.topologyKey, b: lowerVertex.topologyKey },
  }]), { code: 'MEET_UNREACHABLE' });

  // Upstream angle edit breaking coplanarity between two independent crown tiers marks Dual Meet as stale.
  let twoTierDoc = createWorkbenchDocument('coplanar-drift-check');
  const girdleId = groupFacets(twoTierDoc).find((g) => g.id !== 'table-facet').id;
  twoTierDoc = planDesign(twoTierDoc, [
    {
      kind: 'cut',
      patternId: 'c-north',
      label: 'C1 北侧冠面',
      region: 'crown',
      draft: { industryAngle: 38, depth: 0.36, baseIndex: 0, repeat: 1, mirrorOffset: 0, patternMode: 'arbitrary', customIndices: '96 24' },
    },
    {
      kind: 'cut',
      patternId: 'c-south',
      label: 'C2 南侧冠面',
      region: 'crown',
      draft: { industryAngle: 38, depth: 0.36, baseIndex: 48, repeat: 1, mirrorOffset: 0, patternMode: 'arbitrary', customIndices: '48 72' },
    },
    {
      kind: 'reorder',
      order: [girdleId, 'c-north', 'c-south', 'table-facet'],
    },
  ]).document;
  const twoTierBefore = constructionPrefix(twoTierDoc, 'table-facet');
  const twoTierVertices = enumerateTopologyVertices(twoTierBefore);
  const northV = twoTierVertices.find((v) => v.sourceOperationIds.includes('c-north') && !v.sourceOperationIds.includes('c-south') && coords(v).z > 0.4 && coords(v).z < 0.99);
  const southV = twoTierVertices.find((v) => v.sourceOperationIds.includes('c-south') && !v.sourceOperationIds.includes('c-north') && Math.abs(coords(v).z - coords(northV).z) < 1e-8);
  assert.ok(northV && southV);

  const lockedTwoTier = planDesign(twoTierDoc, [{
    kind: 'cut',
    patternId: 'table-facet',
    meet: { a: northV.topologyKey, b: southV.topologyKey },
  }]).document;
  assert.equal(buildConstructionStages(lockedTwoTier).find((s) => s.id === 'table-facet')?.construction?.status, 'valid');

  const drifted = planDesign(lockedTwoTier, [{
    kind: 'cut',
    patternId: 'c-south',
    draft: { industryAngle: 42 },
  }]).document;
  const driftedStage = buildConstructionStages(drifted).find((s) => s.id === 'table-facet');
  assert.equal(driftedStage?.construction?.status, 'stale');
  assert.equal(driftedStage?.construction?.reason, 'non-coplanar-horizontal');
  assert.match(driftedStage?.construction?.message ?? '', /ΔZ =/);
  assert.equal(drifted.facets.find((f) => f.patternId === 'table-facet').industryAngleDeg, 0);
});

test('multi-table ASC import, table deletion with last-layer protection, preform metadata, mesh table detection and preset compatibility', async () => {
  // Multi-table ASC imports both 0° crown tiers cleanly with MULTIPLE_TABLES_IMPORTED warning.
  const multiAsc = readAscDesign(buildNovice10Asc({ tableDistance: 0.42, extraTableDistance: 0.274800000005 }));
  const importedMulti = documentFromDesign(multiAsc.design);
  assert.ok(importedMulti.document);
  assert.ok(importedMulti.diagnostics.some((d) => d.code === 'MULTIPLE_TABLES_IMPORTED'));
  const tableFacets = importedMulti.document.facets.filter((f) => f.metadata?.operationType === 'table');
  assert.equal(tableFacets.length, 2);
  assert.equal(inspectDesign(importedMulti.document).effectiveCutPlanes, 49);

  // Table preform flag roundtrips through JSON without touching schema v3.
  const initial = createWorkbenchDocument('table-lifecycle');
  const preformed = planDesign(initial, [{
    kind: 'cut',
    patternId: 'table-facet',
    draft: { depth: 0.28, preform: true },
  }]).document;
  const reimportedPreform = importFacetingJSON(exportFacetingJSON(preformed));
  assert.equal(reimportedPreform.facets.find((f) => f.patternId === 'table-facet').metadata.preform, true);

  // Removing T1 succeeds when G1 remains, persists tableRemoved across ensureTableFacet, and blocks removing the last cut layer.
  const withoutTable = planDesign(preformed, [{ kind: 'remove', patternId: 'table-facet' }]).document;
  assert.equal(withoutTable.facets.some((f) => f.patternId === 'table-facet'), false);
  assert.equal(withoutTable.metadata?.tableRemoved, true);
  const reloadedWithoutTable = ensureTableFacet(importFacetingJSON(exportFacetingJSON(withoutTable)));
  assert.equal(reloadedWithoutTable.facets.some((f) => f.patternId === 'table-facet'), false);

  const remainingGirdleId = withoutTable.facets[0].patternId;
  assert.throws(
    () => planDesign(withoutTable, [{ kind: 'remove', patternId: remainingGirdleId }]),
    { code: 'EMPTY_SOLID' },
  );

  // Adding a new 0° table cut clears tableRemoved and restores +Z table recognition on both cube and mesh stocks.
  const restoredTable = planDesign(withoutTable, [{
    kind: 'cut',
    patternId: 'table-2',
    label: 'T2 台面',
    region: 'crown',
    draft: { industryAngle: 0, depth: 0.26, baseIndex: 0, repeat: 1, mirrorOffset: 0, patternMode: 'symmetric' },
  }]).document;
  assert.equal(Boolean(restoredTable.metadata?.tableRemoved), false);
  assert.equal(findTableFace(solveDocument(restoredTable))?.sourceOperationId, 'table-2');

  const meshDoc = createPresetStockDocument(STOCK_PRESETS.find((p) => p.id === 'letter-a'));
  const cutMesh = planDesign(meshDoc, [{
    kind: 'cut',
    patternId: 'mesh-top-table',
    label: 'T1 台面',
    region: 'crown',
    draft: { industryAngle: 0, depth: 0.3, baseIndex: 0, repeat: 1, mirrorOffset: 0, patternMode: 'symmetric' },
  }]).document;
  assert.equal(findTableFace(solveDocument(cutMesh))?.sourceOperationId, 'mesh-top-table');

  // Representative built-in preset JSONs open and validate with zero migration changes.
  const catalogRaw = await readFile(new URL('../../public/presets/catalog.json', import.meta.url), 'utf8');
  const catalog = JSON.parse(catalogRaw);
  const sampleItems = catalog.presets.slice(0, 10);
  assert.ok(sampleItems.length > 0);
  for (const entry of sampleItems) {
    const presetText = await readFile(new URL(`../../public/presets/${entry.document}`, import.meta.url), 'utf8');
    const doc = ensureTableFacet(importFacetingJSON(presetText));
    assert.equal(validateFacetingDocument(doc).valid, true, entry.id);
    assert.ok(summarizeEffectiveFacets(solveDocument(doc)).effectiveFacetIds.length > 0, entry.id);
  }
});
