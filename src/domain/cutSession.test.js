import assert from "node:assert/strict";
import test from "node:test";
import {
  CUT_SESSION_EVENT,
  CUT_SESSION_MODE,
  CUT_SESSION_TABLE,
  createCutSession,
  cutSessionReducer,
  defaultDraftForRegion,
  resolveCutSession,
} from "./cutSession.js";

const LAYER_DRAFT = Object.freeze({
  industryAngle: 41.25,
  depth: 0.5,
  baseIndex: 8,
  repeat: 8,
  mirrorOffset: 3,
  patternMode: "symmetric",
  customIndices: "02 22",
  preform: false,
});

const MEET_TARGET = Object.freeze({
  topologyKey: "v:C1.0|G1.2|G1.3",
  sourceFaceIds: ["C1.0", "G1.2", "G1.3"],
  sourceOperationIds: ["C1", "G1"],
  sourceGeometrySignature: "geometry-1",
  fallbackWorldPoint: [0.2, -0.1, 0.3],
});

const VALID_CANDIDATE = Object.freeze({
  source: "manual",
  key: MEET_TARGET.topologyKey,
  target: MEET_TARGET,
  depth: 0.625,
  classification: "valid",
  threats: [],
});

const VALID_MEET = Object.freeze({
  target: MEET_TARGET,
  status: "valid",
  requiredDepth: 0.625,
  residual: 0,
  threats: [],
});

test("defines one closed interaction contract for every CUT mode", () => {
  Object.values(CUT_SESSION_MODE).forEach((mode) => {
    const config = CUT_SESSION_TABLE[mode];
    assert.ok(config);
    if (mode !== CUT_SESSION_MODE.IDLE) {
      assert.equal(config.canCancel, true);
      assert.ok(config.exitLabel);
    }
  });
});

test("every mode defines the same capability keys", () => {
  const expected = Object.keys(CUT_SESSION_TABLE[CUT_SESSION_MODE.IDLE]).sort();
  Object.values(CUT_SESSION_MODE).forEach((mode) => {
    assert.deepEqual(Object.keys(CUT_SESSION_TABLE[mode]).sort(), expected);
  });
});

test("resolveCutSession invariants per mode", () => {
  const idle = resolveCutSession(createCutSession());
  assert.equal(idle.previewEnabled, false);
  assert.equal(idle.canCommit, false);
  assert.ok(idle.draft);
  assert.equal(idle.group, null);
  assert.deepEqual(idle.construction, { tool: "none", candidate: null, meet: null });
  assert.equal(idle.canUseMeetJump, false);
  assert.equal(idle.depthEditable, false);

  const create = resolveCutSession(createCutSession(CUT_SESSION_MODE.CREATE, { region: "crown" }));
  assert.equal(create.dirty, true);
  assert.equal(create.previewEnabled, true);
  assert.equal(create.canCommit, true);
  assert.equal(create.canUseMeetJump, true);
  assert.equal(create.depthEditable, true);

  const edit = createCutSession(CUT_SESSION_MODE.EDIT, { patternId: "P2", region: "pavilion", draft: LAYER_DRAFT });
  assert.equal(resolveCutSession(edit).canCommit, false);
  assert.equal(resolveCutSession(edit).previewEnabled, false);
  const editDirty = cutSessionReducer(edit, { type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch: { depth: 0.4 } });
  assert.equal(resolveCutSession(editDirty).canCommit, true);
  assert.equal(resolveCutSession(editDirty).previewEnabled, true);

  const group = createCutSession(CUT_SESSION_MODE.GROUP, { region: "crown" });
  assert.equal(resolveCutSession(group).canCommit, group.dirty);
  assert.equal(resolveCutSession(group).canCommit, false);
  const groupDirty = cutSessionReducer(group, { type: CUT_SESSION_EVENT.CHANGE_GROUP, patch: { rotationTeeth: 2 } });
  assert.equal(resolveCutSession(groupDirty).canCommit, groupDirty.dirty);
  assert.equal(resolveCutSession(groupDirty).canCommit, true);
});

test("every resolved mode exposes the same Meet and Jump capability keys", () => {
  const capabilityKeys = [
    "canUseMeetJump",
    "canJumpPrevious",
    "canJumpNext",
    "canPickMeetTarget",
    "canLockMeet",
    "canCancelConstructionTool",
    "depthEditable",
    "angleEditable",
    "canLockSecondMeet",
    "canClearMeetA",
    "canClearMeetB",
    "canEditEdgeRatio",
    "canMarkPreform",
    "constructionValid",
  ];
  Object.values(CUT_SESSION_MODE).forEach((mode) => {
    const view = resolveCutSession(createCutSession(mode, {
      patternId: "C1",
      region: "crown",
      draft: LAYER_DRAFT,
    }));
    capabilityKeys.forEach((key) => assert.equal(typeof view[key], "boolean", `${mode}.${key}`));
  });
});

test("Meet and Jump support symmetric and custom crown/pavilion drafts with an explicit member primary", () => {
  for (const mode of Object.values(CUT_SESSION_MODE)) {
    for (const region of ["crown", "girdle", "pavilion"]) {
      for (const patternMode of ["symmetric", "arbitrary"]) {
        let session = createCutSession(mode, {
          patternId: "C1",
          region,
          draft: { ...LAYER_DRAFT, patternMode, customIndices: "08 36" },
        });
        if (mode === CUT_SESSION_MODE.CREATE && patternMode === "arbitrary") {
          session = cutSessionReducer(session, {
            type: CUT_SESSION_EVENT.CHANGE_DRAFT,
            patch: { patternMode, customIndices: "08 36" },
          });
        }
        const view = resolveCutSession(session);
        const expected = (mode === CUT_SESSION_MODE.CREATE || mode === CUT_SESSION_MODE.EDIT)
          && (region === "crown" || region === "pavilion");
        assert.equal(view.canUseMeetJump, expected, `${mode}/${region}/${patternMode}`);
        assert.equal(view.canPickMeetTarget, expected, `${mode}/${region}/${patternMode}`);
      }
    }
  }
});

test("0° table layers keep zero degrees locked while exposing Meet, Jump and new 0° table creation", () => {
  const edit = createCutSession(CUT_SESSION_MODE.EDIT, {
    patternId: "table-facet",
    region: "crown",
    lockedLayer: true,
    draft: { ...LAYER_DRAFT, industryAngle: 0 },
  });
  const view = resolveCutSession(edit);
  assert.equal(view.angleEditable, false);
  assert.equal(view.canUseMeetJump, true);
  assert.equal(view.canPickMeetTarget, true);
  assert.equal(view.canMarkPreform, true);
  const changed = cutSessionReducer(edit, {
    type: CUT_SESSION_EVENT.CHANGE_DRAFT,
    patch: { industryAngle: 35, depth: 0.35 },
  });
  assert.equal(changed.draft.industryAngle, 0);
  assert.equal(changed.draft.depth, 0.35);

  const createdTable = cutSessionReducer(createCutSession(), {
    type: CUT_SESSION_EVENT.START_CREATE,
    region: "crown",
    lockedLayer: true,
    depth: 0.28,
  });
  assert.equal(createdTable.lockedLayer, true);
  assert.equal(createdTable.draft.industryAngle, 0);
  assert.equal(createdTable.draft.repeat, 1);
  assert.equal(createdTable.draft.depth, 0.28);
  assert.equal(resolveCutSession(createdTable).canUseMeetJump, true);
  assert.equal(resolveCutSession(createdTable).angleEditable, false);
});

test("every active session cancels back to idle keeping its region", () => {
  const sessions = [
    createCutSession(CUT_SESSION_MODE.CREATE, { region: "crown" }),
    createCutSession(CUT_SESSION_MODE.EDIT, { patternId: "C1", region: "crown", draft: LAYER_DRAFT }),
    createCutSession(CUT_SESSION_MODE.GROUP, { region: "pavilion" }),
  ];
  sessions.forEach((session) => {
    const cancelled = cutSessionReducer(session, { type: CUT_SESSION_EVENT.CANCEL });
    assert.equal(cancelled.mode, CUT_SESSION_MODE.IDLE);
    assert.equal(cancelled.region, session.region);
    assert.deepEqual(cancelled, createCutSession(CUT_SESSION_MODE.IDLE, {
      region: session.region,
      baseDraft: session.draft,
    }));
  });
});

test("region defaults rebuild drafts while index preferences survive", () => {
  assert.deepEqual(defaultDraftForRegion("crown"), {
    industryAngle: 32,
    depth: 0,
    baseIndex: 36,
    indexTeeth: 96,
    repeat: 8,
    mirrorOffset: 0,
    patternMode: "symmetric",
    customIndices: "02 22 26 46 50 70 74 94",
    ring: null,
    grid: null,
    composite: null,
    preform: false,
  });
  assert.equal(defaultDraftForRegion("girdle").repeat, 16);
  assert.equal(defaultDraftForRegion("pavilion").depth, 0);

  const create = createCutSession(CUT_SESSION_MODE.CREATE, { region: "crown" });
  const tuned = cutSessionReducer(create, {
    type: CUT_SESSION_EVENT.CHANGE_DRAFT,
    patch: { baseIndex: 12, customIndices: "01 02", depth: 0.9 },
  });
  const restarted = cutSessionReducer(tuned, { type: CUT_SESSION_EVENT.CHANGE_REGION, region: "girdle" });
  assert.equal(restarted.mode, CUT_SESSION_MODE.CREATE);
  assert.equal(restarted.region, "girdle");
  assert.equal(restarted.draft.industryAngle, 90);
  assert.equal(restarted.draft.depth, 0.2);
  assert.equal(restarted.draft.repeat, 16);
  assert.equal(restarted.draft.mirrorOffset, 0);
  assert.equal(restarted.draft.baseIndex, 12);
  assert.equal(restarted.draft.customIndices, "01 02");
});

test("idle region changes retarget the filter without leaving idle", () => {
  const idle = createCutSession();
  const next = cutSessionReducer(idle, { type: CUT_SESSION_EVENT.CHANGE_REGION, region: "pavilion" });
  assert.equal(next.mode, CUT_SESSION_MODE.IDLE);
  assert.equal(next.region, "pavilion");
  assert.deepEqual(next.draft, defaultDraftForRegion("pavilion", idle.draft));
});

test("selecting a layer enters a clean edit session carrying the layer draft", () => {
  const idle = createCutSession(CUT_SESSION_MODE.IDLE, { region: "crown" });
  const edit = cutSessionReducer(idle, {
    type: CUT_SESSION_EVENT.SELECT_LAYER,
    patternId: "C1",
    region: "crown",
    draft: LAYER_DRAFT,
  });
  assert.equal(edit.mode, CUT_SESSION_MODE.EDIT);
  assert.equal(edit.dirty, false);
  assert.deepEqual(edit.draft, LAYER_DRAFT);
  assert.equal(resolveCutSession(edit).previewEnabled, false);
  assert.equal(resolveCutSession(edit).activePatternId, "C1");
});

test("selecting a layer can restore a validated Meet construction", () => {
  const idle = createCutSession();
  const edit = cutSessionReducer(idle, {
    type: CUT_SESSION_EVENT.SELECT_LAYER,
    patternId: "C2",
    region: "crown",
    draft: LAYER_DRAFT,
    construction: { tool: "none", candidate: null, meet: VALID_MEET },
  });
  assert.deepEqual(edit.construction, { tool: "none", candidate: null, meet: VALID_MEET });
  assert.equal(edit.dirty, false);
  assert.equal(resolveCutSession(edit).depthEditable, false);
  assert.equal(resolveCutSession(edit).constructionValid, true);

  const bareMeet = cutSessionReducer(idle, {
    type: CUT_SESSION_EVENT.SELECT_LAYER,
    patternId: "C3",
    region: "crown",
    draft: LAYER_DRAFT,
    construction: VALID_MEET,
  });
  assert.deepEqual(bareMeet.construction.meet, VALID_MEET);
});

test("draft changes merge patches and make edit committable without changing its identity", () => {
  const clean = createCutSession(CUT_SESSION_MODE.EDIT, { patternId: "P2", region: "pavilion", draft: LAYER_DRAFT });
  assert.equal(resolveCutSession(clean).canCommit, false);
  const dirty = cutSessionReducer(clean, {
    type: CUT_SESSION_EVENT.CHANGE_DRAFT,
    patch: { industryAngle: 40.5 },
  });
  assert.equal(dirty.draft.industryAngle, 40.5);
  assert.equal(dirty.draft.depth, LAYER_DRAFT.depth);
  assert.equal(dirty.patternId, "P2");
  assert.equal(resolveCutSession(dirty).canCommit, true);
  assert.equal(resolveCutSession(dirty).activePatternId, "P2");
});

test("ordinary draft changes clear transient candidates", () => {
  const create = createCutSession(CUT_SESSION_MODE.CREATE, { region: "crown" });
  const selected = cutSessionReducer(create, {
    type: CUT_SESSION_EVENT.SELECT_MEET_CANDIDATE,
    candidate: VALID_CANDIDATE,
  });
  assert.deepEqual(selected.construction.candidate, VALID_CANDIDATE);
  const changed = cutSessionReducer(selected, {
    type: CUT_SESSION_EVENT.CHANGE_DRAFT,
    patch: { baseIndex: 24 },
  });
  assert.equal(changed.construction.candidate, null);
  assert.equal(changed.draft.baseIndex, 24);
  assert.equal(changed.draft.depth, VALID_CANDIDATE.depth);
});

test("Meet picking is explicit and cancelling the tool preserves an existing Meet", () => {
  const edit = createCutSession(CUT_SESSION_MODE.EDIT, {
    patternId: "C1",
    region: "crown",
    draft: LAYER_DRAFT,
    construction: { meet: VALID_MEET },
  });
  const picking = cutSessionReducer(edit, { type: CUT_SESSION_EVENT.START_MEET_PICK });
  assert.equal(picking.construction.tool, "pick-vertex");
  assert.deepEqual(picking.construction.meet, VALID_MEET);
  assert.equal(resolveCutSession(picking).canCancelConstructionTool, true);
  assert.equal(picking.dirty, false);

  const cancelled = cutSessionReducer(picking, { type: CUT_SESSION_EVENT.CANCEL_CONSTRUCTION_TOOL });
  assert.equal(cancelled.construction.tool, "none");
  assert.equal(cancelled.construction.candidate, null);
  assert.deepEqual(cancelled.construction.meet, VALID_MEET);
  assert.equal(cancelled.dirty, false);
});

test("choosing a second candidate preserves A until explicitly locking B", () => {
  const edit = createCutSession(CUT_SESSION_MODE.EDIT, {
    patternId: "C1",
    region: "crown",
    draft: LAYER_DRAFT,
    construction: { meet: VALID_MEET },
  });
  const picking = cutSessionReducer(edit, { type: CUT_SESSION_EVENT.START_MEET_PICK });
  assert.deepEqual(picking.construction.meet, VALID_MEET);
  const selected = cutSessionReducer(picking, {
    type: CUT_SESSION_EVENT.SELECT_MEET_CANDIDATE,
    candidate: { ...VALID_CANDIDATE, key: "second", industryAngleDeg: 37.75 },
  });
  assert.equal(selected.construction.meet, VALID_MEET);
  assert.equal(selected.construction.candidate.key, "second");
  assert.equal(selected.draft.industryAngle, 37.75);
  assert.equal(selected.construction.returnDirty, false);
  assert.deepEqual(selected.construction.returnDraft, edit.draft);
  assert.equal(resolveCutSession(selected).canLockMeet, true);
  assert.equal(resolveCutSession(selected).canLockSecondMeet, true);
});

test("selecting, locking, and clearing a Meet updates one construction substate", () => {
  const create = createCutSession(CUT_SESSION_MODE.CREATE, { region: "pavilion" });
  const picking = cutSessionReducer(create, { type: CUT_SESSION_EVENT.START_MEET_PICK });
  const selected = cutSessionReducer(picking, {
    type: CUT_SESSION_EVENT.SELECT_MEET_CANDIDATE,
    candidate: VALID_CANDIDATE,
  });
  assert.equal(selected.construction.tool, "none");
  assert.deepEqual(selected.construction.candidate, VALID_CANDIDATE);
  assert.equal(selected.draft.depth, VALID_CANDIDATE.depth);
  assert.equal(resolveCutSession(selected).canLockMeet, true);

  const locked = cutSessionReducer(selected, {
    type: CUT_SESSION_EVENT.LOCK_MEET,
    meet: VALID_MEET,
  });
  assert.deepEqual(locked.construction, { tool: "none", candidate: null, meet: VALID_MEET });
  assert.equal(resolveCutSession(locked).depthEditable, false);
  assert.equal(resolveCutSession(locked).constructionValid, true);
  assert.equal(resolveCutSession(locked).canCommit, true);

  const cleared = cutSessionReducer(locked, { type: CUT_SESSION_EVENT.CLEAR_MEET });
  assert.deepEqual(cleared.construction, { tool: "none", candidate: null, meet: null });
  assert.equal(resolveCutSession(cleared).depthEditable, true);
});

test("destructive candidates stay committable for the shared impact confirmation", () => {
  const create = createCutSession(CUT_SESSION_MODE.CREATE, { region: "crown" });
  const selected = cutSessionReducer(create, {
    type: CUT_SESSION_EVENT.SELECT_MEET_CANDIDATE,
    candidate: { ...VALID_CANDIDATE, classification: "destructive", threats: ["C1"] },
  });
  assert.equal(resolveCutSession(selected).canLockMeet, true);
  assert.equal(resolveCutSession(selected).constructionValid, true);
  assert.equal(resolveCutSession(selected).canCommit, true);

  const locked = cutSessionReducer(selected, { type: CUT_SESSION_EVENT.LOCK_MEET });
  assert.equal(locked.construction.meet.status, "destructive");
  assert.equal(resolveCutSession(locked).canCommit, true);
});

test("unreachable candidates preserve the last valid depth and cannot be locked", () => {
  const create = createCutSession(CUT_SESSION_MODE.CREATE, { region: "crown" });
  const selected = cutSessionReducer(create, {
    type: CUT_SESSION_EVENT.SELECT_MEET_CANDIDATE,
    candidate: { ...VALID_CANDIDATE, depth: -0.25, status: "unreachable" },
  });
  assert.equal(selected.draft.depth, create.draft.depth);
  assert.equal(resolveCutSession(selected).constructionValid, false);
  assert.equal(resolveCutSession(selected).canLockMeet, false);
  assert.equal(resolveCutSession(selected).canCommit, false);
});

test("locked Meet draft changes atomically merge solver depth and result", () => {
  const edit = createCutSession(CUT_SESSION_MODE.EDIT, {
    patternId: "C1",
    region: "crown",
    draft: LAYER_DRAFT,
    construction: { meet: VALID_MEET, candidate: VALID_CANDIDATE },
  });
  const recomputedMeet = { ...VALID_MEET, requiredDepth: 0.64, residual: 1e-10 };
  const changed = cutSessionReducer(edit, {
    type: CUT_SESSION_EVENT.CHANGE_DRAFT,
    patch: { industryAngle: 40.8, depth: 0.64 },
    constructionResult: { meet: recomputedMeet },
  });
  assert.equal(changed.draft.industryAngle, 40.8);
  assert.equal(changed.draft.depth, 0.64);
  assert.equal(changed.construction.candidate, null);
  assert.deepEqual(changed.construction.meet, recomputedMeet);
  assert.equal(resolveCutSession(changed).constructionValid, true);
  assert.equal(resolveCutSession(changed).canCommit, true);
});

test("locked Meet changes without a solver result become stale", () => {
  const edit = createCutSession(CUT_SESSION_MODE.EDIT, {
    patternId: "C1",
    region: "crown",
    draft: LAYER_DRAFT,
    construction: { meet: VALID_MEET },
  });
  const changed = cutSessionReducer(edit, {
    type: CUT_SESSION_EVENT.CHANGE_DRAFT,
    patch: { baseIndex: 9 },
  });
  assert.equal(changed.construction.meet.status, "stale");
  assert.equal(resolveCutSession(changed).constructionValid, false);
  assert.equal(resolveCutSession(changed).canCommit, false);
  assert.equal(resolveCutSession(changed).depthEditable, false);
});

test("unreachable and stale Meet statuses block draft commits", () => {
  for (const status of ["unreachable", "stale"]) {
    const create = createCutSession(CUT_SESSION_MODE.CREATE, {
      region: "crown",
      construction: { meet: { ...VALID_MEET, status } },
    });
    const view = resolveCutSession(create);
    assert.equal(view.constructionValid, false, status);
    assert.equal(view.canCommit, false, status);
  }
});

test("girdle sessions force the industry angle back to 90 degrees on any patch", () => {
  const edit = createCutSession(CUT_SESSION_MODE.EDIT, {
    patternId: "G1",
    region: "girdle",
    draft: { ...LAYER_DRAFT, industryAngle: 90 },
  });
  const edited = cutSessionReducer(edit, {
    type: CUT_SESSION_EVENT.CHANGE_DRAFT,
    patch: { industryAngle: 88.5 },
  });
  assert.equal(edited.draft.industryAngle, 90);
  assert.equal(edited.dirty, true);

  const create = createCutSession(CUT_SESSION_MODE.CREATE, { region: "girdle" });
  const created = cutSessionReducer(create, {
    type: CUT_SESSION_EVENT.CHANGE_DRAFT,
    patch: { industryAngle: 45 },
  });
  assert.equal(created.draft.industryAngle, 90);

  const combined = cutSessionReducer(edit, {
    type: CUT_SESSION_EVENT.CHANGE_DRAFT,
    patch: { industryAngle: 30, depth: 0.3 },
  });
  assert.equal(combined.draft.industryAngle, 90);
  assert.equal(combined.draft.depth, 0.3);
});

test("group changes merge patches and derive the dirty flag from group values", () => {
  const clean = createCutSession(CUT_SESSION_MODE.GROUP, { region: "crown" });
  assert.equal(resolveCutSession(clean).active, true);
  assert.equal(resolveCutSession(clean).canCommit, false);
  assert.deepEqual(clean.group, { deltaZ: 0, scale: 1, rotationTeeth: 0 });

  const moved = cutSessionReducer(clean, { type: CUT_SESSION_EVENT.CHANGE_GROUP, patch: { deltaZ: 0.1 } });
  assert.equal(moved.dirty, true);
  assert.equal(resolveCutSession(moved).canCommit, true);
  assert.equal(resolveCutSession(moved).groupRegion, "crown");

  const scaled = cutSessionReducer(clean, { type: CUT_SESSION_EVENT.CHANGE_GROUP, patch: { scale: 1 + 1e-8 } });
  assert.equal(scaled.dirty, true);
  const negligible = cutSessionReducer(clean, { type: CUT_SESSION_EVENT.CHANGE_GROUP, patch: { scale: 1 + 1e-10 } });
  assert.equal(negligible.dirty, false);

  const reset = cutSessionReducer(moved, { type: CUT_SESSION_EVENT.CHANGE_GROUP, patch: { deltaZ: 0 } });
  assert.equal(reset.dirty, false);
  assert.equal(resolveCutSession(reset).canCommit, false);
});

test("document and commit events choose explicit terminal states", () => {
  const edit = createCutSession(CUT_SESSION_MODE.EDIT, { patternId: "C1", region: "crown", draft: LAYER_DRAFT });
  assert.equal(cutSessionReducer(edit, { type: CUT_SESSION_EVENT.COMMIT_SUCCESS }).mode, CUT_SESSION_MODE.IDLE);
  assert.equal(cutSessionReducer(edit, { type: CUT_SESSION_EVENT.DOCUMENT_IMPORT }).mode, CUT_SESSION_MODE.IDLE);
  const created = cutSessionReducer(edit, { type: CUT_SESSION_EVENT.DOCUMENT_CREATE, region: "crown" });
  assert.equal(created.mode, CUT_SESSION_MODE.CREATE);
  assert.equal(created.draft.baseIndex, 36);
  assert.equal(created.draft.customIndices, LAYER_DRAFT.customIndices);
});

test("only idle mode can select layers, mutate the stack, or start a group", () => {
  Object.values(CUT_SESSION_MODE).forEach((mode) => {
    const view = resolveCutSession(createCutSession(mode, { patternId: "C1", region: "crown" }));
    const idle = mode === CUT_SESSION_MODE.IDLE;
    assert.equal(view.canPickLayer, idle);
    assert.equal(view.canMutateStack, idle);
    assert.equal(view.canStartGroup, idle);
  });
});

test("the reducer rejects cross-mode layer and group entry events", () => {
  const create = createCutSession(CUT_SESSION_MODE.CREATE, { region: "crown" });
  const group = createCutSession(CUT_SESSION_MODE.GROUP, { region: "pavilion" });
  assert.equal(cutSessionReducer(create, { type: CUT_SESSION_EVENT.SELECT_LAYER, patternId: "C1" }), create);
  assert.equal(cutSessionReducer(create, { type: CUT_SESSION_EVENT.START_GROUP, region: "crown" }), create);
  assert.equal(cutSessionReducer(group, { type: CUT_SESSION_EVENT.CHANGE_REGION, region: "crown" }), group);
});

test("Jump capabilities respect candidate boundaries and locked Meet", () => {
  let session = createCutSession(CUT_SESSION_MODE.CREATE, { region: "crown" });
  const jumpCandidates = [
    { ...VALID_CANDIDATE, key: "first", depth: 0.2 },
    { ...VALID_CANDIDATE, key: "last", depth: 0.4 },
  ];
  let capabilities = resolveCutSession(session, { jumpCandidates });
  assert.equal(capabilities.canJumpPrevious, false);
  assert.equal(capabilities.canJumpNext, true);
  session = cutSessionReducer(session, { type: CUT_SESSION_EVENT.SELECT_MEET_CANDIDATE, candidate: jumpCandidates[1] });
  capabilities = resolveCutSession(session, { jumpCandidates });
  assert.equal(capabilities.canJumpPrevious, true);
  assert.equal(capabilities.canJumpNext, false);
  session = cutSessionReducer(session, { type: CUT_SESSION_EVENT.LOCK_MEET });
  capabilities = resolveCutSession(session, { jumpCandidates });
  assert.equal(capabilities.canJumpPrevious, false);
  assert.equal(capabilities.canJumpNext, false);
  session = cutSessionReducer(session, { type: CUT_SESSION_EVENT.CLEAR_MEET });
  assert.equal(resolveCutSession(session, { jumpCandidates }).canJumpPrevious, true);
  assert.equal(resolveCutSession(session).canJumpNext, false);
  assert.equal(resolveCutSession(createCutSession(), { jumpCandidates }).canJumpNext, false);
});

const SECOND_TARGET = { ...MEET_TARGET, topologyKey: "second", fallbackWorldPoint: [0.3, 0.2, 0.1] };
const SECOND_CANDIDATE = {
  ...VALID_CANDIDATE, key: "second", target: SECOND_TARGET,
  industryAngleDeg: 37.123456, depth: 0.6123456,
};

function singleMeetSession() {
  return createCutSession(CUT_SESSION_MODE.EDIT, {
    region: "crown", patternId: "C1", draft: LAYER_DRAFT, construction: { meet: VALID_MEET },
  });
}

function doubleMeetSession() {
  return cutSessionReducer(cutSessionReducer(singleMeetSession(), {
    type: CUT_SESSION_EVENT.SELECT_MEET_CANDIDATE, candidate: SECOND_CANDIDATE,
  }), { type: CUT_SESSION_EVENT.LOCK_MEET });
}

test("B preview navigation preserves the first A snapshot and Escape restores draft and clean edit status", () => {
  const original = singleMeetSession();
  let session = cutSessionReducer(original, {
    type: CUT_SESSION_EVENT.SELECT_MEET_CANDIDATE, candidate: SECOND_CANDIDATE,
  });
  session = cutSessionReducer(session, {
    type: CUT_SESSION_EVENT.SELECT_MEET_CANDIDATE,
    candidate: { ...SECOND_CANDIDATE, key: "third", industryAngleDeg: 44.25, depth: 0.55 },
  });
  assert.equal(session.draft.industryAngle, 44.25);
  assert.equal(session.draft.depth, 0.55);
  assert.deepEqual(session.construction.returnDraft, original.draft);
  assert.equal(session.construction.returnDirty, false);
  const picker = cutSessionReducer(session, { type: CUT_SESSION_EVENT.START_MEET_PICK, tool: "pick-edge" });
  assert.equal(picker.construction.tool, "pick-edge");
  const firstEscape = cutSessionReducer(picker, { type: CUT_SESSION_EVENT.CANCEL_CONSTRUCTION_TOOL });
  assert.equal(firstEscape.construction.tool, "none");
  assert.equal(firstEscape.construction.candidate.key, "third");
  assert.equal(resolveCutSession(firstEscape).canCancelConstructionTool, true);
  const secondEscape = cutSessionReducer(firstEscape, { type: CUT_SESSION_EVENT.CANCEL_CONSTRUCTION_TOOL });
  assert.deepEqual(secondEscape, original);
  assert.equal(resolveCutSession(secondEscape).canCancelConstructionTool, false);
});

test("locked double Meet controls angle and depth while the solver may atomically update both", () => {
  const session = doubleMeetSession();
  const capabilities = resolveCutSession(session);
  assert.equal(capabilities.depthEditable, false);
  assert.equal(capabilities.angleEditable, false);
  assert.equal(capabilities.canPickMeetTarget, false);
  assert.equal(capabilities.canClearMeetA, true);
  assert.equal(capabilities.canClearMeetB, true);
  assert.deepEqual(session.construction.meet.target, MEET_TARGET);
  assert.deepEqual(session.construction.meet.secondTarget, SECOND_TARGET);
  assert.equal(session.construction.returnDraft, undefined);
  assert.equal(cutSessionReducer(session, {
    type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch: { industryAngle: 60, depth: 1 },
  }), session);
  const updatedMeet = { ...session.construction.meet, requiredDepth: 0.7 };
  const updated = cutSessionReducer(session, {
    type: CUT_SESSION_EVENT.CHANGE_DRAFT,
    patch: { baseIndex: 9, industryAngle: 39.99, depth: 0.7 },
    constructionResult: { meet: updatedMeet },
  });
  assert.equal(updated.draft.baseIndex, 9);
  assert.equal(updated.draft.industryAngle, 39.99);
  assert.equal(updated.draft.depth, 0.7);
  assert.deepEqual(updated.construction.meet, updatedMeet);
});

test("single Meet rejects raw depth but permits angle changes and marks an omitted solver result stale", () => {
  const session = singleMeetSession();
  assert.equal(resolveCutSession(session).angleEditable, true);
  assert.equal(cutSessionReducer(session, {
    type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch: { depth: 1 },
  }), session);
  const next = cutSessionReducer(session, {
    type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch: { industryAngle: 35, depth: 1 },
  });
  assert.equal(next.draft.industryAngle, 35);
  assert.equal(next.draft.depth, session.draft.depth);
  assert.equal(next.construction.meet.status, "stale");
});

test("unsolved double constraints preserve locked parameters and recover through a new atomic result", () => {
  const session = doubleMeetSession();
  const invalidMeet = { ...session.construction.meet, status: "unreachable", reason: "angle-out-of-range" };
  const invalid = cutSessionReducer(session, {
    type: CUT_SESSION_EVENT.CHANGE_DRAFT,
    patch: { baseIndex: 90, industryAngle: 140, depth: -1 },
    constructionResult: { meet: invalidMeet },
  });
  assert.equal(invalid.draft.baseIndex, 90);
  assert.equal(invalid.draft.industryAngle, session.draft.industryAngle);
  assert.equal(invalid.draft.depth, session.draft.depth);
  assert.deepEqual(invalid.construction.meet.secondTarget, SECOND_TARGET);
  assert.equal(resolveCutSession(invalid).canCommit, false);
  const recovered = cutSessionReducer(invalid, {
    type: CUT_SESSION_EVENT.CHANGE_DRAFT,
    patch: { baseIndex: 8, industryAngle: 37.5, depth: 0.61 },
    constructionResult: { meet: { ...invalidMeet, status: "valid", reason: null } },
  });
  assert.equal(recovered.draft.industryAngle, 37.5);
  assert.equal(recovered.draft.depth, 0.61);
  assert.equal(resolveCutSession(recovered).canCommit, true);
});

test("clear B keeps A, clear A promotes B, clear all frees both parameters and applies remaining solver result", () => {
  const session = doubleMeetSession();
  const keepA = cutSessionReducer(session, { type: CUT_SESSION_EVENT.CLEAR_MEET, slot: "B" });
  assert.deepEqual(keepA.construction.meet.target, MEET_TARGET);
  assert.equal(keepA.construction.meet.secondTarget, undefined);
  assert.equal(resolveCutSession(keepA).angleEditable, true);
  assert.equal(resolveCutSession(keepA).depthEditable, false);
  const promoted = cutSessionReducer(session, {
    type: CUT_SESSION_EVENT.CLEAR_MEET, slot: "A",
    meet: { ...VALID_MEET, target: SECOND_TARGET, requiredDepth: 0.7 }, patch: { depth: 0.7 },
  });
  assert.equal(promoted.construction.meet.target, SECOND_TARGET);
  assert.equal(promoted.draft.depth, 0.7);
  const cleared = cutSessionReducer(session, { type: CUT_SESSION_EVENT.CLEAR_MEET, slot: "all" });
  assert.equal(cleared.construction.meet, null);
  assert.equal(resolveCutSession(cleared).depthEditable, true);
  assert.equal(resolveCutSession(cleared).angleEditable, true);
  const preview = cutSessionReducer(singleMeetSession(), {
    type: CUT_SESSION_EVENT.SELECT_MEET_CANDIDATE, candidate: SECOND_CANDIDATE,
  });
  const previewCleared = cutSessionReducer(preview, { type: CUT_SESSION_EVENT.CLEAR_MEET, slot: "all" });
  assert.deepEqual(previewCleared.draft, LAYER_DRAFT);
});

test("edge ratio editing retains endpoint controls and Escape closes editor before undoing B preview", () => {
  const edgeCandidate = {
    ...SECOND_CANDIDATE,
    edge: { topologyKey: "edge:test" }, ratio: 0.5,
    target: { ...SECOND_TARGET, kind: "edge-point", ratio: 0.5 },
  };
  const selected = cutSessionReducer(singleMeetSession(), {
    type: CUT_SESSION_EVENT.SELECT_MEET_CANDIDATE, candidate: edgeCandidate,
  });
  assert.equal(selected.construction.tool, "edit-edge");
  assert.equal(resolveCutSession(selected).canEditEdgeRatio, true);
  const endpoint = cutSessionReducer(selected, {
    type: CUT_SESSION_EVENT.CHANGE_EDGE_RATIO,
    candidate: { ...edgeCandidate, target: SECOND_TARGET, ratio: 1, depth: 0.8 },
  });
  assert.equal(endpoint.draft.depth, 0.8);
  assert.equal(resolveCutSession(endpoint).canEditEdgeRatio, true);
  const finished = cutSessionReducer(endpoint, { type: CUT_SESSION_EVENT.FINISH_EDGE_EDIT });
  assert.equal(finished.construction.tool, "none");
  assert.equal(finished.construction.candidate.ratio, 1);
  const cancelled = cutSessionReducer(finished, { type: CUT_SESSION_EVENT.CANCEL_CONSTRUCTION_TOOL });
  assert.deepEqual(cancelled, singleMeetSession());
  assert.equal(cutSessionReducer(cancelled, {
    type: CUT_SESSION_EVENT.CHANGE_EDGE_RATIO, candidate: edgeCandidate,
  }), cancelled);
});

test("custom Meet requires a selected member and rejects deleting the locked primary atomically", () => {
  let session = cutSessionReducer(singleMeetSession(), {
    type: CUT_SESSION_EVENT.CHANGE_DRAFT,
    patch: { patternMode: "arbitrary", customIndices: "08 22 96" },
    constructionResult: { meet: VALID_MEET },
  });
  assert.equal(resolveCutSession(session).canUseMeetJump, true);
  assert.equal(cutSessionReducer(session, {
    type: CUT_SESSION_EVENT.CHANGE_DRAFT,
    patch: { customIndices: "22 96" }, constructionResult: { meet: VALID_MEET },
  }), session);
  const invalidPrimary = createCutSession(CUT_SESSION_MODE.EDIT, {
    region: "crown", patternId: "C1", draft: { ...LAYER_DRAFT, patternMode: "arbitrary" },
  });
  assert.equal(resolveCutSession(invalidPrimary).canUseMeetJump, false);
  session = cutSessionReducer(session, {
    type: CUT_SESSION_EVENT.CHANGE_DRAFT,
    patch: { baseIndex: 0 }, constructionResult: { meet: VALID_MEET },
  });
  assert.equal(session.draft.baseIndex, 0);
  assert.equal(resolveCutSession(session).canUseMeetJump, true);
});

test("single A navigates angle-sorted Jump B candidates while locked double Meet stops all Jump", () => {
  const candidates = [
    { ...SECOND_CANDIDATE, key: "first", industryAngleDeg: 20 },
    { ...SECOND_CANDIDATE, key: "last", industryAngleDeg: 60 },
  ];
  const single = resolveCutSession(singleMeetSession(), { jumpCandidates: candidates });
  assert.equal(single.canJumpPrevious, true);
  assert.equal(single.canJumpNext, true);
  const double = resolveCutSession(doubleMeetSession(), { jumpCandidates: candidates });
  assert.equal(double.canJumpPrevious, false);
  assert.equal(double.canJumpNext, false);
  assert.equal(double.canLockSecondMeet, false);
});

test("preform is ordinary crown/pavilion metadata only and resets on new actions", () => {
  const marked = cutSessionReducer(singleMeetSession(), {
    type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch: { preform: true },
  });
  assert.equal(marked.draft.preform, true);
  assert.equal(marked.construction.meet.status, "valid");
  const preview = cutSessionReducer(singleMeetSession(), {
    type: CUT_SESSION_EVENT.SELECT_MEET_CANDIDATE, candidate: SECOND_CANDIDATE,
  });
  const markedPreview = cutSessionReducer(preview, {
    type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch: { preform: true },
  });
  assert.deepEqual(markedPreview.construction.candidate, SECOND_CANDIDATE);
  const cancelledPreview = cutSessionReducer(markedPreview, { type: CUT_SESSION_EVENT.CANCEL_CONSTRUCTION_TOOL });
  assert.equal(cancelledPreview.draft.preform, true);
  assert.equal(cancelledPreview.draft.industryAngle, LAYER_DRAFT.industryAngle);
  assert.equal(cancelledPreview.dirty, true);
  assert.equal(cutSessionReducer(marked, {
    type: CUT_SESSION_EVENT.CHANGE_REGION, region: "pavilion",
  }).draft.preform, false);
  const girdleOnly = createCutSession(CUT_SESSION_MODE.EDIT, {
    region: "girdle", patternId: "structural", draft: { ...LAYER_DRAFT, preform: true },
  });
  assert.equal(girdleOnly.draft.preform, false);
  assert.equal(resolveCutSession(girdleOnly).canMarkPreform, false);
  assert.equal(cutSessionReducer(girdleOnly, {
    type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch: { preform: true },
  }), girdleOnly);

  const tablePreform = createCutSession(CUT_SESSION_MODE.EDIT, {
    region: "crown", lockedLayer: true, patternId: "table-facet", draft: { ...LAYER_DRAFT, industryAngle: 0, preform: true },
  });
  assert.equal(tablePreform.draft.preform, true);
  assert.equal(resolveCutSession(tablePreform).canMarkPreform, true);
});


test("invalid A cannot start a misleading second-point pick before repair", () => {
  for (const status of ["stale", "unreachable"]) {
    const session = createCutSession(CUT_SESSION_MODE.EDIT, {
      patternId: "C1", region: "crown", draft: LAYER_DRAFT,
      construction: { meet: { ...VALID_MEET, status } },
    });
    assert.equal(resolveCutSession(session).canPickMeetTarget, false);
    assert.equal(resolveCutSession(session).canClearMeetA, true);
    assert.equal(cutSessionReducer(session, { type: CUT_SESSION_EVENT.START_MEET_PICK }), session);
  }
});

test("changing authoring wheel is idle-only and preserves preferred azimuth", () => {
  const idle = createCutSession();
  const switched = cutSessionReducer(idle, { type: CUT_SESSION_EVENT.CHANGE_INDEX_GEAR, indexTeeth: 120 });
  assert.equal(switched.draft.indexTeeth, 120);
  assert.equal(switched.draft.baseIndex, idle.draft.baseIndex * 120 / 96);
  assert.equal(resolveCutSession(switched).canEditParameterGroups, true);
  for (const mode of [CUT_SESSION_MODE.CREATE, CUT_SESSION_MODE.EDIT, CUT_SESSION_MODE.GROUP]) {
    const active = createCutSession(mode);
    assert.equal(resolveCutSession(active).canEditParameterGroups, false);
    assert.equal(cutSessionReducer(active, { type: CUT_SESSION_EVENT.CHANGE_INDEX_GEAR, indexTeeth: 120 }), active);
  }
});

test("new cut adopts document wheel after editing an older wheel without changing saved draft", () => {
  const old = createCutSession(CUT_SESSION_MODE.EDIT, { draft: { ...defaultDraftForRegion("crown"), indexTeeth: 77, baseIndex: 7 } });
  const idle = cutSessionReducer(old, { type: CUT_SESSION_EVENT.CANCEL });
  const next = cutSessionReducer(idle, { type: CUT_SESSION_EVENT.START_CREATE, region: "crown", indexTeeth: 120 });
  assert.equal(next.draft.indexTeeth, 120);
  assert.ok(Math.abs(next.draft.baseIndex / 120 - 7 / 77) < 1e-10);
  assert.equal(old.draft.indexTeeth, 77);
  assert.equal(old.draft.baseIndex, 7);
  const patched = cutSessionReducer(next, { type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch: { indexTeeth: 96 } });
  assert.equal(patched, next);
});

test("initial authoring gear converts complete default index preferences including custom list", () => {
  for (const mode of [CUT_SESSION_MODE.CREATE, CUT_SESSION_MODE.IDLE]) {
    for (const payload of [{ indexTeeth: 32 }, { baseDraft: { indexTeeth: 32 } }]) {
      const session = createCutSession(mode, { region: "crown", ...payload });
      assert.equal(session.draft.indexTeeth, 32);
      assert.equal(session.draft.baseIndex, 12);
      assert.ok(session.draft.customIndices.split(" ").map(Number).every(index => index >= 0 && index <= 32));
    }
  }
  const custom = createCutSession(CUT_SESSION_MODE.EDIT, { region: "crown", draft: {
    ...defaultDraftForRegion("crown"), patternMode: "arbitrary", indexTeeth: 120, baseIndex: 0, customIndices: "0 24 48",
  } });
  assert.equal(resolveCutSession(custom).canUseMeetJump, true);
  assert.equal(resolveCutSession(createCutSession(CUT_SESSION_MODE.EDIT, { region: "crown", draft: {
    ...custom.draft, customIndices: "",
  } })).canUseMeetJump, false);
});

test("ring cut drafts generate their indices, rotate as a whole and leave the ring on a mode change", () => {
  const create = createCutSession(CUT_SESSION_MODE.CREATE, { region: "crown" });
  const ring = cutSessionReducer(create, { type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch: { ring: { symmetry: 3, subdivisions: 3, spacingDeg: 15, rotation: 0 } } });
  assert.equal(ring.draft.patternMode, "arbitrary");
  assert.equal(ring.draft.customIndices, "4 28 32 36 60 64 68 92 96");
  assert.equal(ring.draft.baseIndex, 0);
  const turned = cutSessionReducer(ring, { type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch: { baseIndex: 2 } });
  assert.equal(turned.draft.ring.rotation, 2);
  assert.equal(turned.draft.customIndices, "2 6 30 34 38 62 66 70 94");
  const angled = cutSessionReducer(turned, { type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch: { industryAngle: 40 } });
  assert.equal(angled.draft.customIndices, turned.draft.customIndices, "angle and depth keep the ring indices");
  const plain = cutSessionReducer(angled, { type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch: { patternMode: "arbitrary" } });
  assert.equal(plain.draft.ring, null);
  assert.equal(plain.draft.customIndices, turned.draft.customIndices, "leaving the ring keeps its facets as custom indices");
});

test("only a new cut may switch tools; editing a saved tool layer keeps its tool", () => {
  const brilliant = { composite: { tool: "brilliant", params: { symmetry: 8 }, extent: 1, snap: "tooth" }, patternMode: "composite", industryAngle: 34.5, depth: 0.1, baseIndex: 0 };
  const step = { composite: { tool: "step", params: { symmetry: 8, layers: 3 }, extent: 1, snap: "tooth" }, patternMode: "composite" };
  assert.equal(resolveCutSession(createCutSession()).canSwitchTool, false);
  assert.equal(resolveCutSession(createCutSession(CUT_SESSION_MODE.GROUP, { region: "crown" })).canSwitchTool, false);
  const create = cutSessionReducer(createCutSession(CUT_SESSION_MODE.CREATE, { region: "crown" }), { type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch: brilliant });
  assert.equal(resolveCutSession(create).canSwitchTool, true);
  assert.equal(cutSessionReducer(create, { type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch: step }).draft.composite.tool, "step");
  const ring = cutSessionReducer(create, { type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch: { ring: { symmetry: 3, subdivisions: 3, spacingDeg: 15, rotation: 0 } } });
  assert.equal(ring.draft.composite, null, "a new cut swaps a composite tool for a ring");

  const edit = createCutSession(CUT_SESSION_MODE.EDIT, { patternId: "C2", region: "crown", draft: { ...LAYER_DRAFT, ...create.draft } });
  assert.equal(resolveCutSession(edit).canSwitchTool, false);
  assert.equal(cutSessionReducer(edit, { type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch: step }), edit, "another tool is refused");
  assert.equal(cutSessionReducer(edit, { type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch: { ring: { symmetry: 3, subdivisions: 1, spacingDeg: 15, rotation: 0 } } }), edit);
  const reshaped = cutSessionReducer(edit, { type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch: { composite: { ...edit.draft.composite, params: { symmetry: 12 } } } });
  assert.equal(reshaped.draft.composite.params.symmetry, 12, "the same tool's shape stays editable");
  assert.equal(reshaped.dirty, true);

  const ordinary = createCutSession(CUT_SESSION_MODE.EDIT, { patternId: "C3", region: "crown", draft: LAYER_DRAFT });
  assert.equal(resolveCutSession(ordinary).canSwitchTool, true, "an ordinary layer may be recut with a tool");
  const converted = cutSessionReducer(ordinary, { type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch: brilliant });
  assert.equal(cutSessionReducer(converted, { type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch: step }).draft.composite.tool, "step", "and may still try another tool");
  const table = createCutSession(CUT_SESSION_MODE.EDIT, { patternId: "T1", region: "crown", lockedLayer: true, draft: LAYER_DRAFT });
  assert.equal(resolveCutSession(table).canSwitchTool, false);
  assert.equal(cutSessionReducer(table, { type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch: brilliant }), table, "the fixed table never becomes a tool");
});
