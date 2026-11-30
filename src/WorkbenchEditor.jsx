import { SizeMachiningDialog } from './components/SizeMachiningDialog.jsx';
import { prepareSize } from './application/sizeWeight.js';
import { DEFAULT_OBJ_WIDTH_MM, exportDocumentObj, inspectDocumentObjScale } from './domain/formats/obj.js';
import { MeetAuditDialog } from './components/MeetAuditDialog.jsx';
import { ringCutFromFacets } from "./domain/ringCut.js";
import { gridCutFromFacets, gridPrimaryIndex } from "./domain/gridCut.js";
import { compositeTool, compositeToolFromFacets, layoutLevels } from "./domain/compositeTools.js";
import { toolHood } from "./domain/compositeHood.js";
import {
  activeCompositeTool, activeToolOrder, activeToolParams, fitToolToGirdle, startToolPatch,
  toolExtentPatch, toolParamsPatch, toolPreviewHood, toolReport, toolSnapPatch,
} from "./application/compositeToolSession.js";
import "./components/composite-tools.css";
import { OperationPanel } from "./components/OperationPanel.jsx";
import { ToolLibraryDrawer } from "./components/ToolLibraryDrawer.jsx";
import "./components/layer-panel.css";
import { ViewportInfoStrip } from "./components/ViewportInfoStrip.jsx";
import { ToolInspector } from "./components/ToolInspector.jsx";
import { facetSurfaceState } from './domain/facetSurface.js';
import { facetsAfterLayerEdit, layerEditMetadata } from './domain/layerEdit.js';
import { startConcaveSession, updateConcaveSession, rebaseConcaveSession } from './application/concaveSession.js';
import { receiveConcaveUpdate } from './application/concaveEvaluation.js';
import { createConcavePreviewScheduler } from './components/concavePreviewScheduler.js';
import { resolveGroupReference } from './domain/groupReference.js';
import { getLocale } from './i18n/locale.js';
import { t } from './i18n/locale.js';
import { LanguageSelector } from './components/LanguageSelector.jsx';
import { APP_VERSION } from "./version.js";
import { preparePatternCommit, transformGroup, planDesign, prepareParameterGroupReplacement, exportParameterGroup, dissolveLayerByLevels, layerLevelCount, draftForPattern } from './application/designOperations.js';
import { useDesignController } from './components/useDesignController.js';
import { assertFileBudget, assertDocumentImportBudget } from "./domain/importBudget.js";
import { assertValidDocumentGeometry, evaluatePlanarDocument, evaluateDocument, applyConcaveCuts } from "./domain/documentGeometry.js";
import { createStockSolid } from "./domain/stockGeometry.js";
import { IndexCompatibilityPanel } from "./components/IndexCompatibilityPanel.jsx";
import { ConcavePanel } from "./components/ConcavePanel.jsx";
import { indexExportSummary } from "./domain/indexing.js";
import { physicalMeasures } from "./domain/physicalScale.js";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { IconHistory, IconHome, IconFlask } from "@tabler/icons-react";
import { TechnicalSupportButton } from "./components/TechnicalSupport.jsx";
import { Header } from "./components/Header.jsx";
import { GemViewport } from "./components/GemViewport.jsx";
import { OpticsViewSwitch } from "./components/OpticsViewSwitch.jsx";
import { ViewportModeSwitch } from "./components/ViewportModeSwitch.jsx";
import { CuttingAssistantBar, CuttingAssistantPlayer, CuttingAssistantInspector } from "./components/CuttingAssistantBar.jsx";
import { QuickOpticsPreview } from "./components/QuickOpticsPreview.jsx";
import { OpticsViewport } from "./components/OpticsViewport.jsx";
import { OpticsInspector } from "./components/OpticsInspector.jsx";
import { ConstructionPanel, MastControl } from "./components/MastControl.jsx";
import { CutComposer } from "./components/CutComposer.jsx";
import { CutStack, GroupTransformFields } from "./components/CutStack.jsx";
import { FacetLedger } from "./components/FacetLedger.jsx";
import { HistoryPanel } from "./components/HistoryPanel.jsx";
import { HelpCenterDialog } from "./components/HelpCenterDialog.jsx";
import { Modal } from "./components/Modal.jsx";
import { RecoveryDialog } from "./components/RecoveryDialog.jsx";
import { useLocalRecovery } from "./components/useLocalRecovery.js";
import { downloadBlob } from "./utils/download.js";
import { safeFileStem } from "./utils/format.js";
import {
  CUT_SESSION_EVENT,
  CUT_SESSION_MODE,
  createCutSession,
  cutSessionReducer,
  resolveCutSession,
  toolDraftPatch,
} from "./domain/cutSession.js";
import {
  FACET_REGION_LABELS,
  FACET_REGION_PREFIXES,
  canRedo,
  canUndo,
  withDocumentIndexGear,
  getCuttingReference,
  createCommandHistory,
  createReplacePatternCommand,
  createReplaceDocumentCommand,
  displayIndex,
  executeFacetingCommand,
  exportFacetingJSON,
  facetNormal,
  importFacetingJSON,
  industryAngleToBetaDeg,
  normalizeIndex,
  redoFacetingCommand,
  replacePatternFacets,
  rotateFacetsByTeeth,
  rotationalStockSupportOffset,
  primaryFacetOf,
  scaleFacetsAlongZ,
  translateFacetsAlongZ,
  undoFacetingCommand,
} from "./domain/faceting.js";
import {
  clipPolyhedronByPlanes,
  clipPolyhedronPreview,
  measurePolyhedron,
} from "./domain/geometry.js";
import {
  MEET_STATUS,
  adjacentJumpCandidateIndex,
  enumerateTopologyVertices,
  enumerateTopologyEdges,
  createEdgeMeetTarget,
  generateDualJumpCandidates,
  evaluateDraftImpact,
  classifyJumpCandidate,
  generateJumpCandidates,
  resolveDraftCommitPolicy,
  resolvePersistedMeetTarget,
  summarizeEffectiveFacets,
} from "./domain/meetJump.js";
import { DEFAULT_OPTICS_SETTINGS, createDocumentOpticsCommand, resolveOpticsSettings } from "./domain/optics.js";
import { createWorkbenchDocument, ensureTableFacet } from "./domain/document.js";
import { formatMeetTargetSource, parseCustomIndices, planeEntry, resolveDraftGeometry, solveDraftConstruction } from "./domain/cutConstruction.js";
import { buildConstructionStages } from "./domain/constructionHistory.js";
import { useCuttingPlayback } from "./components/useCuttingPlayback.js";
import { createCuttingReplay } from "./domain/cuttingAssistant.js";
import { ConstructionAssistantDialog } from "./components/ConstructionAssistantDialog.jsx";

function normalizeDepthValue(value) {
  return Math.max(0, Number(value) || 0);
}

function commandPatternId(command) {
  if (command.type === "pattern/replace") return command.payload?.patternId;
  if (command.type === "facets/add") return command.payload?.facets?.[0]?.patternId;
  return undefined;
}

function formatClock(value) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return "--:--:--";
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
}

function describeCommand(command) {
  if (command.payload?.description) return command.payload.description;
  if (command.type === "facets/add") {
    const facets = command.payload?.facets ?? [];
    return `新增 ${facets.length} 个预切割面`;
  }
  if (command.type === "pattern/replace") return "更新解析切割动作";
  if (command.type === "document/replace") return "导入并替换设计文档";
  return "更新切磨参数";
}

export function WorkbenchEditor({ initialDocument, designControllerRef, projectId, startWithDraft = false, visible = true, interactionPaused = false, onDocumentChange, onPreviewChange, onHome, onLab, onFormats, onNewProject, onOpenDocument, onImportCrystal, projectStatus }) {
  const [history, setHistory] = useState(() => createCommandHistory(initialDocument));
  const [sessionState, dispatchCutSession] = useReducer(
    cutSessionReducer,
    null,
    () => createCutSession(startWithDraft ? CUT_SESSION_MODE.CREATE : CUT_SESSION_MODE.IDLE, { region: "crown", indexTeeth: initialDocument.indexGear.teeth }),
  );
  const [viewMode, setViewMode] = useState("perspective");
  const [opticsViewMode, setOpticsViewMode] = useState("perspective");
  const [renderMode, setRenderMode] = useState("solid");
  const [viewportMode, setViewportMode] = useState("edit");
  const [cuttingMethod, setCuttingMethod] = useState("planar");
  const concaveActive = cuttingMethod === "concave" && viewportMode === "edit";
  const opticsActive = viewportMode === "optics";
  const cuttingAssistantActive = viewportMode === "assistant";
  const [assistantPosition, setAssistantPosition] = useState(0);
  const [assistantFollow, setAssistantFollow] = useState(true);
  const [assistantDuration, setAssistantDuration] = useState(600);
  const [opticsInspectorOpen, setOpticsInspectorOpen] = useState(true);
  const [opticsTab, setOpticsTab] = useState("material");
  const [opticsViewSettings, setOpticsViewSettings] = useState(DEFAULT_OPTICS_SETTINGS.view);
  const [ledgerOpen, setLedgerOpen] = useState(false);
  // The information strip under the canvas is view state: its tab and collapse survive optics and assistant visits.
  const [infoTab, setInfoTab] = useState("ortho");
  const [infoCollapsed, setInfoCollapsed] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  // The tool library drawer is view chrome beside the operation panel, not a CUT session state.
  const [libraryOpen, setLibraryOpen] = useState(false);
  const closeLibrary = useCallback(() => setLibraryOpen(false), []);
  const libraryButtonRef = useRef(null);
  const [resetSignal, setResetSignal] = useState(0);
  const [hoveredPatternId, setHoveredPatternId] = useState(null);
  const [hiddenPatternIds, setHiddenPatternIds] = useState(() => new Set());
  const [modal, setModal] = useState(null);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantStageIndex, setAssistantStageIndex] = useState(0);
  const [assistantPhase, setAssistantPhase] = useState("after");
  const [toast, setToast] = useState("");
  const [reportIncludeGirdle, setReportIncludeGirdle] = useState(false);
  const [reportSurfaceFinish, setReportSurfaceFinish] = useState("polished");
  const [objCustomWidth, setObjCustomWidth] = useState("");
  const [objTriangulate, setObjTriangulate] = useState(false);
  const importRef = useRef(null);
  const importSequence = useRef(0);
  useEffect(() => () => { importSequence.current++; }, [visible]);
  const toastTimerRef = useRef(null);
  const operationSequence = useRef(0);

  const document = history.present;
  const machineStock = getCuttingReference(document);
  const [concavePreview, setConcavePreview] = useState(null);
  const [concaveSession, setConcaveSession] = useState(null);
  const [concaveError, setConcaveError] = useState("");
  const [concaveCommitting, setConcaveCommitting] = useState(false);
  const concaveCallbacks = useRef({});
  const concaveScheduler = useMemo(() => createConcavePreviewScheduler({
    createWorker: () => new Worker(new URL('./workers/concave.worker.js', import.meta.url), { type: 'module' }),
    onPreview: (...args) => concaveCallbacks.current.preview(...args),
    onCommit: (...args) => concaveCallbacks.current.commit(...args),
    onError: error => concaveCallbacks.current.error(error),
  }), []);
  useEffect(() => () => concaveScheduler.destroy(), [concaveScheduler]);
  useEffect(() => { if (concaveActive) concaveScheduler.warmup(); }, [concaveActive, concaveScheduler]);
  useEffect(() => {
    concaveScheduler.cancel(); setConcaveCommitting(false); setConcavePreview(null);
    setConcaveSession(current => rebaseConcaveSession(current, document));
  }, [document, concaveScheduler]);
  useEffect(() => {
    if (concaveSession?.base === document) {
      concaveScheduler.preview(document, concaveSession.operation);
    }
  }, [concaveSession, document, concaveScheduler]);
  const equipment = useMemo(() => indexExportSummary(document), [document]);
  const equipmentNotice = [
    equipment.selectedTeeth !== 96 ? t('本文件按 {0} 分度输出，不能直接按 96 分度读数加工。', [equipment.selectedTeeth]) : '',
    !equipment.compatibleWith96 ? t('本设计不兼容 96 整齿加工，请核对设备后再切磨。') : '',
  ].filter(Boolean).join(' ');
  const localRecovery = useLocalRecovery();
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const opticsSettings = useMemo(() => ({
    ...resolveOpticsSettings(document.metadata?.optics),
    view: opticsViewSettings,
  }), [document.metadata?.optics, opticsViewSettings]);
  const changeOpticsSettings = (settings) => {
    const normalized = resolveOpticsSettings(settings);
    setOpticsViewSettings(normalized.view);
    if (JSON.stringify([normalized.material, normalized.advanced])
      === JSON.stringify([opticsSettings.material, opticsSettings.advanced])) return;
    setHistory((current) => executeFacetingCommand(current, createDocumentOpticsCommand(normalized)));
  };
  const cutSession = resolveCutSession(sessionState);
  const cutMode = cutSession.mode;
  const hasUnsavedPreview = cutSession.previewEnabled || Boolean(cutSession.group && cutSession.dirty) || Boolean(concaveSession?.base === document);
  const activeGear = document.indexGear.teeth;
  const indexTeeth = cutSession.draft.indexTeeth ?? activeGear;
  useEffect(() => {
    // Import, undo/redo and returning from an old layer all restore the idle
    // authoring wheel from the document. Active CUTs retain their own wheel.
    if (cutMode === CUT_SESSION_MODE.IDLE && indexTeeth !== activeGear) {
      dispatchCutSession({ type: CUT_SESSION_EVENT.CHANGE_INDEX_GEAR, indexTeeth: activeGear });
    }
  }, [activeGear, cutMode, indexTeeth]);
  // The mount-time document is the same snapshot App already saved as baseline;
  // re-emitting the cloned history head would schedule a write that bumps the
  // project revision without any user edit.
  const didEmitDocument = useRef(false);
  useEffect(() => {
    if (!didEmitDocument.current) { didEmitDocument.current = true; return; }
    onDocumentChange(document);
  }, [document, onDocumentChange]);
  useEffect(() => { onPreviewChange(hasUnsavedPreview); }, [hasUnsavedPreview, onPreviewChange]);
  const region = cutSession.region;
  const {
    industryAngle,
    depth,
    baseIndex,
    repeat: repeatCount,
    mirrorOffset,
    patternMode,
    customIndices,
  } = cutSession.draft;
  const groupDeltaZ = cutSession.group?.deltaZ ?? 0;
  const groupScale = cutSession.group?.scale ?? 1;
  const groupRotationTeeth = cutSession.group?.rotationTeeth ?? 0;
  const previewEnabled = cutSession.previewEnabled;
  const editingPatternId = cutSession.activePatternId;
  const groupEditRegion = cutSession.groupRegion;
  const signedBeta = industryAngleToBetaDeg(region, industryAngle);

  const notify = useCallback((message) => {
    setToast(message);
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(""), 2600);
  }, []);
  useEffect(() => () => window.clearTimeout(toastTimerRef.current), []);

  const changeViewportMode = useCallback((nextMode) => {
    if (nextMode === viewportMode) return;
    if (nextMode === "optics") {
      setOpticsViewMode(viewMode);
      setOpticsInspectorOpen(true);
    }
    if (nextMode === "assistant") { setAssistantPosition(0); setAssistantFollow(true); }
    setViewportMode(nextMode);
    if (nextMode === "assistant") notify("已进入切割助手；CUT 会话已原样挂起。");
    else if (nextMode === "optics") notify("已进入纯光学仿真；CUT 会话已原样挂起。");
    else notify(viewportMode === "assistant"
      ? "已退出切割助手并恢复原编辑现场。"
      : "已退出光学仿真并恢复原编辑现场。");
  }, [notify, viewMode, viewportMode]);

  // Cutting assistant replay is derived from the committed document plus the
  // hidden-layer set; it stays read-only for the whole focused session.
  const cuttingReplay = useMemo(
    () => (cuttingAssistantActive
      ? createCuttingReplay(document, { hiddenPatternIds: [...hiddenPatternIds] })
      : null),
    [cuttingAssistantActive, document, hiddenPatternIds],
  );
  const replayPosition = cuttingReplay
    ? Math.max(0, Math.min(cuttingReplay.total, assistantPosition))
    : 0;
  const replayStep = cuttingReplay && replayPosition < cuttingReplay.total
    ? cuttingReplay.steps[replayPosition]
    : null;
  const playback = useCuttingPlayback({ active: cuttingAssistantActive && visible && !interactionPaused, position: replayPosition, total: cuttingReplay?.total ?? 0, follow: assistantFollow, duration: assistantDuration, onPositionChange: setAssistantPosition });
  const cameraStep = playback.phase === "hold" ? null : replayStep;
  const assistantView = useMemo(() => cuttingAssistantActive ? { stock: cuttingReplay.stock, step: cameraStep, follow: assistantFollow, duration: assistantDuration, onSettled: playback.onSettled } : null, [cuttingAssistantActive, cuttingReplay, cameraStep, assistantFollow, assistantDuration, playback.onSettled]);
  const interruptAssistantView = () => { playback.setPlaying(false); setAssistantFollow(false); };
  const assistantSolid = useMemo(
    () => (cuttingReplay ? cuttingReplay.solidAt(replayPosition) : null),
    [cuttingReplay, replayPosition],
  );
  const assistantPreviewPlanes = useMemo(
    () => (replayStep?.plane && playback.phase === "ready" ? [{ ...replayStep.plane, index: replayStep.index, primary: true }] : []),
    [replayStep, playback.phase],
  );

  const draft = useMemo(() => resolveDraftGeometry(cutSession.draft, region, machineStock), [cutSession.draft, machineStock, region]);
  const draftFacets = draft.facets;

  const stockSolid = useMemo(() => createStockSolid(document.stock), [document.stock]);
  const savedPlanarSolid = useMemo(() => evaluatePlanarDocument(document), [document.stock, document.facets]);
  const [showConcaveInPlanar, setShowConcaveInPlanar] = useState(true);

  const savedSolid = useMemo(
    () => evaluateDocument(document),
    [document.facets, document.concaveCuts, machineStock, stockSolid],
  );
  const savedEffectiveFacets = useMemo(() => summarizeEffectiveFacets(savedSolid), [savedSolid]);
  const frostedFaceIds = useMemo(() => new Set(document.facets.filter(facet => facetSurfaceState(facet) === "frosted").map(facet => facet.id)), [document.facets]);
  const savedFrostedFacetCount = useMemo(() => {
    const effective = new Set(savedEffectiveFacets.effectiveFacetIds);
    return document.facets.filter((facet) => effective.has(facet.id) && facetSurfaceState(facet) === "frosted").length;
  }, [document.facets, savedEffectiveFacets]);
  const savedEffectiveFacetIds = useMemo(
    () => new Set(savedEffectiveFacets.effectiveFacetIds),
    [savedEffectiveFacets],
  );
  // Only group transforms read the girdle reference (a full clip); skip it otherwise.
  const girdleBoundary = useMemo(() => (groupEditRegion ? resolveGroupReference(document) : null), [document.facets, machineStock, groupEditRegion]);
  const groupSafeRange = useMemo(() => ({ min: -Infinity, max: Infinity }), []);
  const groupBaseHeight = groupEditRegion === "crown" ? girdleBoundary.crownHeight
    : groupEditRegion === "pavilion" ? girdleBoundary.pavilionHeight : 0;

  const groupPreview = useMemo(() => {
    if (!groupEditRegion) return { facets: document.facets, error: "" };
    const targets = document.facets.filter((facet) => facet.region === groupEditRegion);
    if (targets.length === 0) {
      return { facets: document.facets, error: "当前分组没有可移动的图层。" };
    }
    try {
      let transformed = targets;
      const factor = Number(groupScale);
      const shift = Number(groupDeltaZ);
      const rotation = Number(groupRotationTeeth) || 0;
      if (!Number.isFinite(factor) || factor < 0.02) {
        return { facets: document.facets, error: "高度比例不能低于 2%，请把控制面拖回腰线以上。" };
      }
      if (Math.abs(factor - 1) > 1e-9) {
        if (groupBaseHeight <= 1e-6) {
          return { facets: document.facets, error: "当前分组还没有可调整的高度，请先完成一个切割层。" };
        }
        const baseZ = groupEditRegion === "crown" ? girdleBoundary.top : girdleBoundary.bottom;
        transformed = scaleFacetsAlongZ(transformed, factor, baseZ, { stock: machineStock });
      }
      if (shift) {
        transformed = translateFacetsAlongZ(transformed, shift, { stock: machineStock });
      }
      if (rotation) {
        const rotatable = transformed.filter((facet) => facet.metadata?.operationType !== "table");
        const rotatedById = new Map(
          rotateFacetsByTeeth(rotatable, rotation, { stock: machineStock, indexTeeth: activeGear }).map((facet) => [facet.id, facet]),
        );
        transformed = transformed.map((facet) => rotatedById.get(facet.id) ?? facet);
      }
      const transformedById = new Map(transformed.map((facet) => [facet.id, facet]));
      return {
        facets: document.facets.map((facet) => transformedById.get(facet.id) ?? facet),
        error: "",
      };
    } catch {
      return {
        facets: document.facets,
        error: "组合变换会让至少一个切面超出毛坯范围，请减小升降或高度比例。",
      };
    }
  }, [document.facets, document.stock, machineStock, activeGear, girdleBoundary, groupBaseHeight, groupDeltaZ, groupEditRegion, groupRotationTeeth, groupSafeRange, groupScale]);

  const visibleFacets = useMemo(() => groupPreview.facets.filter((facet) => !hiddenPatternIds.has(facet.patternId)), [groupPreview.facets, hiddenPatternIds]);
  const committedResult = useMemo(() => {
    try { return { solid: !groupEditRegion && hiddenPatternIds.size === 0
      ? savedPlanarSolid
      : (groupEditRegion ? clipPolyhedronPreview : clipPolyhedronByPlanes)(stockSolid, visibleFacets.map(planeEntry)), error: "" }; }
    catch (error) { return { solid: savedPlanarSolid, error: `当前变换无法生成封闭晶体，请调整参数。${error.message}` }; }
  }, [groupEditRegion, hiddenPatternIds, savedPlanarSolid, stockSolid, visibleFacets]);
  const committedSolid = committedResult.solid;
  // Stages read only facets, blank and cutting reference; optics or name edits keep them.
  const constructionStages = useMemo(() => buildConstructionStages(document, { hiddenPatternIds }), [document.facets, document.stock, document.cuttingReference, hiddenPatternIds]);
  const diagnosticsById = useMemo(() => Object.fromEntries(constructionStages.filter((stage) => stage.construction).map((stage) => [stage.id, stage.construction])), [constructionStages]);
  const constructionBaseSolid = editingPatternId
    ? constructionStages.find((stage) => stage.id === editingPatternId)?.beforeSolid ?? stockSolid
    : committedSolid;
  const impactBaseResult = useMemo(() => {
    if (!editingPatternId) return { solid: savedPlanarSolid, error: "" };
    try { return { solid: clipPolyhedronByPlanes(stockSolid,
      document.facets.filter(facet => facet.patternId !== editingPatternId).map(planeEntry)), error: "" }; }
    catch { return { solid: savedPlanarSolid, error: "暂时移除此层后，后续切面经过无法封闭的交点；请先调整后续图层。" }; }
  }, [document.facets, editingPatternId, savedPlanarSolid, stockSolid]);
  const impactBaseSolid = impactBaseResult.solid;
  const meetTargets = useMemo(() => enumerateTopologyVertices(constructionBaseSolid), [constructionBaseSolid]);
  const meetEdges = useMemo(() => enumerateTopologyEdges(constructionBaseSolid, { targets: meetTargets }), [constructionBaseSolid, meetTargets]);
  const meetTopology = useMemo(() => ({ vertices: meetTargets, edges: meetEdges }), [meetTargets, meetEdges]);
  const reportSolid = savedSolid;
  const reportMetrics = useMemo(() => measurePolyhedron(reportSolid), [reportSolid]);

  const constructionBlocksPreview = [cutSession.construction.meet, cutSession.construction.candidate]
    .some((entry) => [MEET_STATUS.UNREACHABLE, MEET_STATUS.STALE].includes(entry?.status));
  const draftImpact = useMemo(() => {
    if (!previewEnabled || constructionBlocksPreview || draftFacets.length === 0) return null;
    return evaluateDraftImpact({
      baseSolid: impactBaseSolid,
      preview: true,
      planes: draftFacets.map(planeEntry),
    });
  }, [constructionBlocksPreview, draftFacets, impactBaseSolid, previewEnabled]);
  const previewResult = useMemo(() => {
    if (!previewEnabled || constructionBlocksPreview || draftFacets.length === 0 || (editingPatternId && hiddenPatternIds.has(editingPatternId))) return { solid: committedSolid, error: "" };
    try {
      // Mesh impact and preview use the same scale-aware solver tolerance.
      // Reuse only an identical source/plane sequence; cube keeps its old gate.
      if (!editingPatternId && committedSolid.kind === "mesh" && committedSolid === impactBaseSolid && draftImpact) {
        return { solid: draftImpact.resultSolid, error: draftImpact.error ?? "" };
      }
      if (!editingPatternId) return { solid: clipPolyhedronPreview(committedSolid, draftFacets.map(planeEntry)), error: "" };
      const editedFacets = draftFacets.map((facet) => ({ ...facet, patternId: editingPatternId }));
      const sequence = replacePatternFacets(visibleFacets, editingPatternId, editedFacets);
      return { solid: clipPolyhedronPreview(stockSolid, sequence.map(planeEntry)), error: "" };
    } catch { return { solid: committedSolid, error: "当前切面经过无法封闭的交点，请微调角度或深度。" }; }
  }, [committedSolid, constructionBlocksPreview, draftFacets, draftImpact, editingPatternId, hiddenPatternIds, impactBaseSolid, previewEnabled, stockSolid, visibleFacets]);
  const previewSolid = previewResult.solid;

  const previewWouldEraseStock = Boolean(draftImpact?.solidErased)
    || (previewEnabled && draftFacets.length > 0 && previewSolid.vertices.length === 0);
  const currentConcavePreview = concavePreview?.base === document && cutSession.canEditParameterGroups ? concavePreview : null;
  const activeConcaveTool = concaveSession?.base === document ? concaveSession.tool : null;
  const planarDisplaySolid = concaveActive || previewWouldEraseStock ? committedSolid : previewSolid;
  const combinedResult = useMemo(() => {
    try { return { solid: planarDisplaySolid === savedPlanarSolid ? savedSolid : applyConcaveCuts(document, planarDisplaySolid), error: "" }; }
    catch (error) { return { solid: savedSolid, error: `平切与凹切组合无法保留有效实体，请调整参数。${error.message}` }; }
  }, [document, planarDisplaySolid, savedPlanarSolid, savedSolid]);
  const displaySolid = currentConcavePreview?.solid ?? (viewportMode === "edit" && !concaveActive && !showConcaveInPlanar
    ? planarDisplaySolid : combinedResult.solid);
  const metrics = useMemo(() => measurePolyhedron(displaySolid), [displaySolid]);
  const groupGizmo = useMemo(() => {
    if (!groupEditRegion) return null;
    const center = machineStock.center ?? [0, 0, 0];
    const baseZ = groupEditRegion === "crown" ? girdleBoundary.top : girdleBoundary.bottom;
    const scaleValue = Number.isFinite(Number(groupScale)) ? Number(groupScale) : 1;
    const shiftValue = Number(groupDeltaZ) || 0;
    const direction = groupEditRegion === "crown" ? 1 : -1;
    return {
      region: groupEditRegion,
      indexTeeth: activeGear,
      center: [Number(center[0]) || 0, Number(center[1]) || 0],
      baseZ,
      shiftZ: baseZ + shiftValue,
      scaleZ: baseZ + shiftValue + direction * groupBaseHeight * scaleValue,
      delta: shiftValue,
      scale: scaleValue,
      rotationTeeth: Number(groupRotationTeeth) || 0,
      baseHeight: groupBaseHeight,
      minScale: 0.02,
      radius: Math.max(Number(machineStock.size) * 0.62, 0.8),
      axisLength: Math.max(Number(machineStock.size) * 0.34, 0.45),
      minDelta: groupSafeRange.min,
      maxDelta: groupSafeRange.max,
    };
  }, [activeGear, document.stock, machineStock, girdleBoundary, groupBaseHeight, groupDeltaZ, groupEditRegion, groupRotationTeeth, groupSafeRange, groupScale]);
  const constructionMeet = cutSession.construction.meet;
  const constructionDiagnostic = constructionBlocksPreview
    ? (cutSession.construction.candidate?.message || constructionMeet?.message || "Meet 来源失效或目标不可达；请调整自由参数或解除约束。") : "";
  const draftCommitPolicy = draftImpact ? resolveDraftCommitPolicy(draftImpact, { allowNoOp: Boolean(editingPatternId) }) : "allow";
  const impactValidationMessage = previewWouldEraseStock
    ? "当前深度会移除全部材料，请减小切入深度。"
    : draftCommitPolicy === "block" && draftImpact?.noOp
      ? "当前切面尚未形成任何有效面；可继续 Jump 或选择顶点，但不能作为空切保存。"
      : draftCommitPolicy === "block"
        ? "当前参数无法生成有效实体；请检查切割参数。"
        : "";
  const impactWarningMessage = ["warn", "confirm"].includes(draftCommitPolicy)
    ? `当前切割将覆盖 ${draftImpact.removedFaceCount} 个已有有效面；覆盖工序仍保留在历史中，可撤销恢复。`
    : "";
  const validationMessage = draft.error || previewResult.error || combinedResult.error || draftImpact?.error || impactBaseResult.error || committedResult.error || constructionDiagnostic || impactValidationMessage;
  const primaryDraftFacet = useMemo(() => {
    if (!draft.facets.length) return null;
    // A grid's or composite tool's index is its rotation; its primary is the steepest facet nearest that tooth.
    const rotatesAsTool = cutSession.draft.grid || cutSession.draft.composite;
    const activeIndex = normalizeIndex(rotatesAsTool ? gridPrimaryIndex(draft.facets, baseIndex, indexTeeth) : baseIndex, indexTeeth);
    return draft.facets.find((facet) => normalizeIndex(facet.index, facet.indexTeeth ?? 96) === activeIndex) ?? null;
  }, [baseIndex, indexTeeth, draft.facets, patternMode, cutSession.draft.grid, cutSession.draft.composite]);
  // The active multi-facet tool (ring, grid or composite) and its hood over the stone.
  const committedRadius = useMemo(() => Math.max(0, ...committedSolid.vertices.map((vertex) => Math.hypot(vertex.x, vertex.y))) || null, [committedSolid]);
  const activeTool = cutSession.active ? activeCompositeTool(cutSession.draft) : null;
  const draftHood = useMemo(() => {
    if (!activeTool || !cutSession.showCutPlane || constructionBlocksPreview || region === "girdle" || !draft.facets.length) return null;
    return toolHood({ facets: draft.facets, reference: machineStock, region, stoneRadius: committedRadius });
  }, [activeTool, cutSession.showCutPlane, constructionBlocksPreview, region, draft.facets, machineStock, committedRadius]);
  const operations = useMemo(() => {
    const groups = new Map();
    document.facets.forEach((facet) => {
      if (!groups.has(facet.patternId)) groups.set(facet.patternId, []);
      groups.get(facet.patternId).push(facet);
    });
    const regionCounts = { crown: 0, girdle: 0, pavilion: 0 };
    return [...groups.entries()].map(([id, facets]) => {
      const first = facets[0];
      const table = first.metadata?.operationType === "table";
      const locked = Boolean(table || first.metadata?.fixedAngle);
      const ring = ringCutFromFacets(facets), grid = gridCutFromFacets(facets, machineStock), composite = compositeToolFromFacets(facets, machineStock);
      const levels = layerLevelCount(facets);
      const effectiveFacets = facets.filter((facet) => savedEffectiveFacetIds.has(facet.id));
      if (!table) regionCounts[first.region] += 1;
      return {
        id,
        label: first.label || `${FACET_REGION_PREFIXES[first.region]}${regionCounts[first.region]} ${FACET_REGION_LABELS[first.region]}`,
        region: first.region,
        table,
        indexTeeth: first.indexTeeth ?? 96,
        industryAngleDeg: first.industryAngleDeg,
        signedBeta: first.betaDeg,
        // A layer's depth is its primary facet's; arc rings hold other depths too.
        depth: primaryFacetOf(facets).depth,
        depthLevels: new Set(facets.map((facet) => facet.depth.toFixed(6))).size,
        indices: facets.map((facet) => facet.index),
        effectiveIndices: effectiveFacets.map((facet) => facet.index),
        effectiveCount: effectiveFacets.length,
        recordedCount: facets.length,
        baseIndex: first.metadata?.primaryIndex ?? first.metadata?.construction?.primaryIndex ?? first.baseIndex,
        preform: Boolean(first.metadata?.preform),
        repeat: first.repeat,
        mirror: first.mirror,
        patternMode: first.metadata?.patternMode || (first.repeat === 1 && facets.length > 1 ? "arbitrary" : "symmetric"),
        ring,
        grid,
        composite,
        toolLabel: compositeTool(first.metadata?.composite?.tool)?.label ?? "",
        levels,
        // Several angle/depth levels that no tool describes: editable only after dissolving.
        lockedLevels: levels > 1 && !ring && !grid && !composite,
        facets,
        locked,
        visible: !hiddenPatternIds.has(id),
        status: hiddenPatternIds.has(id)
          ? "显示隐藏"
          : effectiveFacets.length === 0
            ? "已被后续切面覆盖"
            : effectiveFacets.length < facets.length
              ? `${effectiveFacets.length}/${facets.length} 个最终有效面`
              : "参与解析",
      };
    });
  }, [document.facets, hiddenPatternIds, savedEffectiveFacetIds]);
  const editingOperation = operations.find((operation) => operation.id === editingPatternId) ?? null;
  const isFixedHorizontalDraft = Boolean(cutSession.lockedLayer || cutSession.draft?.fixedAngle);
  const blockedByEarlierTable = useMemo(() => {
    if (!cutSession.lockedLayer || !draftImpact?.noOp) return false;
    const stopAt = editingPatternId ? operations.findIndex((item) => item.id === editingPatternId) : operations.length;
    const preceding = stopAt >= 0 ? operations.slice(0, stopAt) : operations;
    return preceding.some((item) => item.visible && item.region === "crown"
      && Math.abs(item.industryAngleDeg) <= 1e-9 && item.depth >= depth - 1e-8);
  }, [cutSession.lockedLayer, depth, draftImpact?.noOp, editingPatternId, operations]);
  const effectiveImpactValidationMessage = blockedByEarlierTable
    ? "当前 0° 台面未切入实体（前序已有更深或等高的台面）；如需抬高台面，请先将前序旧台面拖后、隐藏或删除，或继续加深／用 Meet 对点覆盖旧台面。"
    : impactValidationMessage;
  const effectiveValidationMessage = draft.error || previewResult.error || combinedResult.error || draftImpact?.error || impactBaseResult.error || committedResult.error || constructionDiagnostic || effectiveImpactValidationMessage;
  const sourceLabelForTarget = useCallback((target) => (
    formatMeetTargetSource(target, document.facets, operations, t("毛坯"))
  ), [document.facets, operations]);

  const primaryFacetForDraft = useCallback((draftState) => {
    const resolved = resolveDraftGeometry(draftState, region, machineStock);
    if (resolved.error || resolved.facets.length === 0) return { facet: null, resolved };
    const wanted = normalizeIndex(draftState.baseIndex, draftState.indexTeeth ?? 96);
    return {
      facet: resolved.facets.find((facet) => normalizeIndex(facet.index, facet.indexTeeth ?? 96) === wanted) ?? null,
      resolved,
    };
  }, [document.stock, machineStock, region]);

  const jumpCandidates = useMemo(() => {
    if (!visible || interactionPaused || !cutSession.canUseMeetJump || cutSession.construction.meet?.secondTarget) return [];
    if (cutSession.construction.meet) {
      if ([MEET_STATUS.STALE, MEET_STATUS.UNREACHABLE].includes(cutSession.construction.meet.status)) return [];
      const source = resolvePersistedMeetTarget(cutSession.construction.meet.target, constructionBaseSolid);
      if (source.status !== MEET_STATUS.VALID) return [];
      return generateDualJumpCandidates({
        baseSolid: constructionBaseSolid, targetA: source.target, baseIndex, indexTeeth,
        region, stock: machineStock, fixedAngle: isFixedHorizontalDraft, targets: meetTargets,
      });
    }
    const jumpDraft = {
      indexTeeth,
      industryAngle,
      depth: 0,
      baseIndex,
      repeat: repeatCount,
      mirrorOffset,
      patternMode,
      customIndices,
    };
    const { facet } = primaryFacetForDraft(jumpDraft);
    if (!facet) return [];
    return generateJumpCandidates({
      baseSolid: constructionBaseSolid,
      normal: facet.plane.normal,
      stock: machineStock,
      targets: meetTargets,
    });
  }, [baseIndex, indexTeeth, constructionBaseSolid, customIndices, cutSession.canUseMeetJump, cutSession.construction.meet, document.stock, machineStock, industryAngle, interactionPaused, isFixedHorizontalDraft, meetTargets, mirrorOffset, patternMode, primaryFacetForDraft, region, repeatCount, visible]);

  const evaluateJumpCandidate = useCallback((candidate) => {
    const jumpDraft = { indexTeeth, industryAngle: candidate.industryAngleDeg ?? industryAngle, baseIndex, repeat: repeatCount, mirrorOffset, patternMode, customIndices, depth: 0 };
    const { facet } = primaryFacetForDraft(jumpDraft);
    return classifyJumpCandidate({
      candidate,
      preview: true,
      baseSolid: impactBaseSolid,
      normal: facet.plane.normal,
      stock: machineStock,
      planesForDepth: (depth) => resolveDraftGeometry({ ...jumpDraft, depth }, region, machineStock).facets.map(planeEntry),
    });
  }, [baseIndex, indexTeeth, impactBaseSolid, customIndices, document.stock, machineStock, industryAngle, mirrorOffset, patternMode, primaryFacetForDraft, region, repeatCount]);

  const jumpSession = resolveCutSession(sessionState, { jumpCandidates });

  const nextJumpTarget = useMemo(() => {
    const index = adjacentJumpCandidateIndex({
      candidates: jumpCandidates,
      currentDepth: Number(cutSession.draft.depth),
      currentAngle: cutSession.construction.meet ? cutSession.draft.industryAngle : undefined,
      currentKey: cutSession.construction.candidate?.key,
    });
    return jumpCandidates[index] ?? null;
  }, [cutSession.construction.candidate?.key, cutSession.construction.meet, cutSession.draft.depth, cutSession.draft.industryAngle, jumpCandidates]);

  const nextJumpCandidate = useMemo(() => {
    if (!nextJumpTarget) return null;
    const candidate = evaluateJumpCandidate(nextJumpTarget);
    return {
      ...candidate,
      position: `${jumpCandidates.indexOf(nextJumpTarget) + 1}/${jumpCandidates.length}`,
      sourceLabel: sourceLabelForTarget(candidate.target),
    };
  }, [evaluateJumpCandidate, jumpCandidates, nextJumpTarget, sourceLabelForTarget]);

  const candidateFromTarget = useCallback((target, source = "manual") => {
    const meet = cutSession.construction.meet
      ? { ...cutSession.construction.meet, secondTarget: target }
      : { target };
    const result = solveDraftConstruction({
      draft: cutSession.draft, region, stock: machineStock, meet,
      baseSolid: constructionBaseSolid, topology: meetTopology, fixedAngle: isFixedHorizontalDraft,
    });
    const valid = result.meet.status === MEET_STATUS.VALID;
    const resolved = valid ? resolveDraftGeometry(result.draft, region, machineStock) : null;
    const impact = resolved ? evaluateDraftImpact({ baseSolid: impactBaseSolid, planes: resolved.facets.map(planeEntry) }) : null;
    return {
      source, key: target.topologyKey, target,
      depth: valid ? result.draft.depth : null,
      industryAngleDeg: cutSession.construction.meet && valid ? result.draft.industryAngle : undefined,
      requiredDepth: result.meet.requiredDepth, residual: result.meet.residual,
      status: valid ? impact.status : result.meet.status,
      message: impact?.error ?? result.meet.message, reason: impact?.reason ?? result.meet.reason,
      classification: impact?.classification ?? "contact-only", threats: impact?.threats ?? [],
      sourceLabel: sourceLabelForTarget(target),
    };
  }, [constructionBaseSolid, impactBaseSolid, cutSession.construction.meet, cutSession.draft, document.stock, isFixedHorizontalDraft, machineStock, meetTopology, region, sourceLabelForTarget]);

  const changeDraftWithConstruction = useCallback((rawPatch) => {
    // Ring and grid parameters own the generated indices before Meet sees the draft.
    const patch = toolDraftPatch(cutSession.construction.returnDraft ?? cutSession.draft, rawPatch);
    if (Object.keys(patch).every((key) => key === "preform")) {
      dispatchCutSession({ type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch });
      return;
    }
    const lockedMeet = cutSession.construction.meet;
    const nextDraft = { ...(cutSession.construction.returnDraft ?? cutSession.draft), ...patch };
    if (lockedMeet && nextDraft.patternMode === "arbitrary" && !parseCustomIndices(nextDraft.customIndices, nextDraft.indexTeeth ?? 96).indices.includes(normalizeIndex(nextDraft.baseIndex, nextDraft.indexTeeth ?? 96))) {
      notify("主切面必须保留在自定义索引集合中；请先解除 Meet 或保留该索引。");
      return;
    }
    if (!lockedMeet) {
      dispatchCutSession({ type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch });
      return;
    }
    if (!cutSession.depthEditable) nextDraft.depth = (cutSession.construction.returnDraft ?? cutSession.draft).depth;
    if (!cutSession.angleEditable) nextDraft.industryAngle = (cutSession.construction.returnDraft ?? cutSession.draft).industryAngle;
    const result = solveDraftConstruction({
      draft: nextDraft, region, stock: machineStock, meet: lockedMeet,
      baseSolid: constructionBaseSolid, topology: meetTopology, fixedAngle: isFixedHorizontalDraft,
    });
    dispatchCutSession({ type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch: result.draft, constructionResult: { meet: result.meet, returnDraft: null, tool: "none" } });
  }, [constructionBaseSolid, cutSession, document.stock, isFixedHorizontalDraft, machineStock, meetTopology, notify, region]);
  const previewPlanes = cutSession.showCutPlane
    && !draftHood
    && !constructionBlocksPreview
    && !(editingPatternId && hiddenPatternIds.has(editingPatternId))
    ? draft.facets.map((facet) => ({ ...facet.plane, index: facet.index, primary: facet === primaryDraftFacet }))
    : [];

  const draftEffectiveIds = useMemo(
    () => new Set(draftImpact?.resultSolid.faces.map((face) => face.facetId ?? face.id) ?? []),
    [draftImpact],
  );

  // The active tool's report and machining groups for the inspector and the information strip.
  const toolParams = useMemo(() => (activeTool ? activeToolParams(cutSession.draft) : null), [activeTool, cutSession.draft]);
  const activeToolReport = useMemo(() => (activeTool
    ? toolReport(cutSession.draft, { document, region, facets: draft.facets, impactSolid: draftImpact?.resultSolid ?? null })
    : null), [activeTool, cutSession.draft, document, region, draft.facets, draftImpact]);
  const toolLevels = useMemo(() => {
    if (!activeTool || !draft.facets.length) return [];
    // An unchanged edit has no preview: its final facets are the saved layer's, matched by setting.
    const settingKey = (facet) => `${normalizeIndex(facet.index, facet.indexTeeth ?? 96).toFixed(4)}|${facet.industryAngleDeg.toFixed(4)}|${facet.depth.toFixed(4)}`;
    const savedKeys = !previewEnabled && editingOperation
      ? new Set(editingOperation.facets.filter((facet) => savedEffectiveFacetIds.has(facet.id)).map(settingKey)) : null;
    const effective = (facet) => (previewEnabled ? draftEffectiveIds.has(facet.id) : savedKeys ? savedKeys.has(settingKey(facet)) : true);
    return layoutLevels(draft.facets).map((level, order) => {
      const indices = draft.facets
        .filter((facet) => `${facet.industryAngleDeg.toFixed(6)}|${facet.depth.toFixed(6)}` === level.key)
        .map((facet) => ({ index: normalizeIndex(facet.index, facet.indexTeeth ?? 96), effective: effective(facet) }))
        .sort((left, right) => left.index - right.index);
      return {
        key: level.key, order, letter: order < 26 ? String.fromCharCode(65 + order) : String(order + 1),
        angle: level.industryAngleDeg, depth: level.depth, indices, effective: indices.filter((item) => item.effective).length,
      };
    });
  }, [activeTool, draft.facets, previewEnabled, editingOperation, savedEffectiveFacetIds, draftEffectiveIds]);
  const toolMissingIds = useMemo(() => (activeTool && previewEnabled && draftImpact
    ? new Set(draft.facets.filter((facet) => !draftEffectiveIds.has(facet.id)).map((facet) => facet.id)) : null),
  [activeTool, previewEnabled, draftImpact, draft.facets, draftEffectiveIds]);
  const activeEffectiveIndices = useMemo(() => previewEnabled
    ? draftFacets.filter((facet) => draftEffectiveIds.has(facet.id)).map((facet) => facet.index)
    : editingOperation?.effectiveIndices ?? [],
  [draftFacets, draftEffectiveIds, editingOperation?.effectiveIndices, previewEnabled]);

  const instructionGroups = useMemo(() => {
    const rows = operations.map((operation) => {
      const isActive = operation.id === editingPatternId;
      const livePreview = isActive && draftFacets.length > 0;
      return {
        id: operation.id,
        prefix: operation.label.split(/\s+/)[0],
        region: operation.region,
        indexTeeth: livePreview ? indexTeeth : operation.indexTeeth,
        angle: livePreview ? industryAngle : operation.industryAngleDeg,
        indices: livePreview ? activeEffectiveIndices : operation.effectiveIndices,
        active: isActive,
        locked: operation.locked,
        hidden: !operation.visible,
      };
    });

    if (!editingPatternId && !groupEditRegion && previewEnabled && draftFacets.length > 0) {
      const isTableDraft = Boolean(cutSession.lockedLayer);
      const number = isTableDraft
        ? operations.filter((operation) => operation.table).length + 1
        : operations.filter((operation) => operation.region === region && !operation.table).length + 1;
      rows.push({
        id: "draft-instruction",
        indexTeeth,
        prefix: isTableDraft ? `T${number}` : `${FACET_REGION_PREFIXES[region]}${number}`,
        region,
        angle: industryAngle,
        indices: activeEffectiveIndices,
        active: true,
        locked: isTableDraft,
        hidden: false,
      });
    }

    // A grid tool is one layer with several machining settings: one row per angle and depth.
    const gridLevels = (facets, effective) => {
      const levels = new Map();
      for (const facet of facets) {
        const key = `${facet.industryAngleDeg.toFixed(6)}|${facet.depth.toFixed(6)}`;
        if (!levels.has(key)) levels.set(key, { angle: facet.industryAngleDeg, indices: [] });
        if (effective(facet)) levels.get(key).indices.push(facet.index);
      }
      return [...levels.values()];
    };
    const expanded = rows.flatMap((row) => {
      const operation = operations.find((item) => item.id === row.id);
      const multiLevelDraft = cutSession.draft.grid || cutSession.draft.composite || cutSession.draft.ring?.kind === "arc";
      const live = row.active && previewEnabled && multiLevelDraft && draftFacets.length > 0;
      if (!live && !(operation?.levels > 1)) return [row];
      const levels = live
        ? gridLevels(draftFacets, (facet) => draftEffectiveIds.has(facet.id))
        : gridLevels(operation.facets, (facet) => savedEffectiveFacetIds.has(facet.id));
      return levels.map((level, order) => ({ ...row, id: `${row.id}#${order}`, prefix: `${row.prefix}·${String.fromCharCode(65 + order)}`, angle: level.angle, indices: level.indices }));
    });
    const effectiveRows = expanded.filter((row) => row.indices.length > 0);
    return {
      pavilion: effectiveRows
        .filter((row) => row.region === "pavilion"),
      girdle: effectiveRows
        .filter((row) => row.region === "girdle"),
      crown: effectiveRows
        .filter((row) => row.region === "crown")
        .sort((left, right) => Number(left.locked) - Number(right.locked)),
    };
  }, [indexTeeth, activeEffectiveIndices, draftFacets, draftEffectiveIds, savedEffectiveFacetIds, cutSession.draft.grid, cutSession.draft.composite, cutSession.draft.ring, cutSession.lockedLayer, editingPatternId, groupEditRegion, industryAngle, operations, previewEnabled, region]);

  const historyEntries = useMemo(() => history.commands.slice(0, history.cursor).map((command) => {
    const createdAt = command.payload?.facets?.[0]?.metadata?.createdAt;
    return {
      id: command.id,
      patternId: commandPatternId(command),
      time: formatClock(createdAt),
      description: describeCommand(command),
    };
  }), [history.commands, history.cursor]);

  const makeOperationIdentity = useCallback((targetRegion, { table = false } = {}) => {
    operationSequence.current += 1;
    if (table) {
      const number = operations.filter((item) => item.table).length + 1;
      return {
        patternId: `table-cut-${Date.now()}-${operationSequence.current}`,
        label: `T${number} 台面`,
      };
    }
    const number = operations.filter((item) => item.region === targetRegion && !item.table).length + 1;
    return {
      patternId: `cut-${Date.now()}-${operationSequence.current}`,
      label: `${FACET_REGION_PREFIXES[targetRegion]}${number} ${FACET_REGION_LABELS[targetRegion]}`,
    };
  }, [operations]);

  const applyDraft = () => {
    if (!cutSession.canCommit || effectiveValidationMessage || draft.facets.length === 0) return;
    const current = operations.find((operation) => operation.id === editingPatternId);

    const baseFacets = current
      ? document.facets.filter((facet) => facet.patternId !== current.id)
      : document.facets;
    let impact;
    try {
      const baseSolid = clipPolyhedronByPlanes(stockSolid, baseFacets.map(planeEntry));
      impact = evaluateDraftImpact({ baseSolid, planes: draft.facets.map(planeEntry) });
    } catch (error) { notify(`无法保存当前切割：${error.message}`); return; }
    if (impact.error) { notify(impact.error); return; }
    const policy = resolveDraftCommitPolicy(impact, { allowNoOp: Boolean(current) });
    if (policy === "block") {
      notify(impact.solidErased
        ? "已拒绝保存：当前参数会移除全部材料，请减小切入深度。"
        : impact.noOp
          ? (blockedByEarlierTable ? effectiveImpactValidationMessage : "已拒绝空切：当前切面没有形成任何有效面。")
          : "已拒绝保存：当前参数无法生成有效实体。");
      return;
    }

    const isTableCut = Boolean(current?.table || cutSession.lockedLayer);
    const { patternId, label } = current
      ? { patternId: current.id, label: current.label }
      : makeOperationIdentity(region, { table: isTableCut });
    const lockedMeet = cutSession.construction.meet;
    const metadata = layerEditMetadata({
      previous: current?.facets[0]?.metadata, patternMode, indexTeeth, facets: draft.facets,
      table: isTableCut, fixedAngle: isFixedHorizontalDraft,
      baseIndex: cutSession.draft.grid || cutSession.draft.composite ? gridPrimaryIndex(draft.facets, baseIndex, indexTeeth) : baseIndex,
      preform: cutSession.canMarkPreform ? Boolean(cutSession.draft.preform) : undefined,
      ring: cutSession.draft.ring,
      grid: cutSession.draft.grid ? { grid: cutSession.draft.grid, edgeAngle: industryAngle, depth, rotation: baseIndex } : null,
      composite: cutSession.draft.composite ? { composite: cutSession.draft.composite, angle: industryAngle, depth, rotation: baseIndex } : null,
      meet: lockedMeet && [MEET_STATUS.VALID, MEET_STATUS.DESTRUCTIVE].includes(lockedMeet.status) ? lockedMeet : null,
    });

    try {
      const facets = facetsAfterLayerEdit(draft.facets, current?.facets ?? [], { patternId, label, metadata });
      if (document.stock.kind === "mesh") {
        const sequence = current ? replacePatternFacets(document.facets, current.id, facets) : [...document.facets, ...facets];
        clipPolyhedronByPlanes(stockSolid, sequence.map(planeEntry));
      }
      const { command } = preparePatternCommit(document, facets, current?.id ?? null);
      setHistory((currentHistory) => executeFacetingCommand(currentHistory, command));
      dispatchCutSession({ type: CUT_SESSION_EVENT.COMMIT_SUCCESS });
      const successMessage = current
        ? `已更新“${label}”并退出编辑，${draft.facets.length} 个面已重新解析。`
        : `已加入“${label}”并退出编辑；再次选择该层可继续调整。`;
      notify(impact.removedFaceCount > 0
        ? `${successMessage} 最终实体同步移除 ${impact.removedFaceCount} 个被覆盖面。`
        : successMessage);
    } catch (error) {
      notify(error.message);
    }
  };

  const startNewCut = () => {
    if (!cutSession.showNewButton) return;
    dispatchCutSession({ type: CUT_SESSION_EVENT.START_CREATE, region, indexTeeth: activeGear });
    // Ordinary cutting is ready immediately; special tools are an explicit choice.
    setLibraryOpen(false);
    notify("已开始普通切：调整角度、深度与分度；需要特殊刀具时打开刀具库。");
  };

  const startNewTableCut = () => {
    if (!cutSession.showNewButton) return;
    const halfHeight = machineStock.envelope?.halfHeight ?? machineStock.size / 2;
    const crownTop = committedSolid.vertices.length
      ? Math.max(...committedSolid.vertices.map((vertex) => vertex.z))
      : (machineStock.center?.[2] ?? 0) + halfHeight;
    const support = rotationalStockSupportOffset(machineStock, { x: 0, y: 0, z: 1 });
    const maxSafeDepth = Math.max(0.1, halfHeight * 1.8);
    const initialDepth = normalizeDepthValue(Math.min(maxSafeDepth, Math.max(0.05, support - crownTop + 0.05)));
    dispatchCutSession({
      type: CUT_SESSION_EVENT.START_CREATE,
      region: "crown",
      indexTeeth: activeGear,
      lockedLayer: true,
      depth: initialDepth,
    });
    setLibraryOpen(false);
    notify("已开始新建 0° 台面：可直接用 J 键跳点、选择冠部交点锁定 Meet，或调整深度覆盖前序台面。");
  };

  const cancelCutSession = useCallback(() => {
    if (!cutSession.canCancel) return;
    const discarded = cutMode === CUT_SESSION_MODE.CREATE || cutSession.dirty;
    dispatchCutSession({ type: CUT_SESSION_EVENT.CANCEL });
    notify(cutMode === CUT_SESSION_MODE.GROUP
      ? "已取消整体变换。"
      : discarded
        ? "已放弃未保存预览并返回浏览状态。"
        : "已退出图层编辑。");
  }, [cutMode, cutSession.canCancel, cutSession.dirty, notify]);

  useEffect(() => {
    if (!visible || interactionPaused || !cutSession.canCancel || modal || viewportMode !== "edit" || concaveActive || ledgerOpen || recoveryOpen || assistantOpen) return undefined;
    const handleEscape = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (cutSession.canCancelConstructionTool) {
        dispatchCutSession({ type: CUT_SESSION_EVENT.CANCEL_CONSTRUCTION_TOOL });
        notify("已退出当前构造步骤；已锁约束保持不变。");
      } else {
        cancelCutSession();
      }
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [visible, interactionPaused, cancelCutSession, cutSession.canCancel, cutSession.canCancelConstructionTool, ledgerOpen, modal, notify, viewportMode, concaveActive, recoveryOpen, assistantOpen]);

  useEffect(() => {
    if (!visible || interactionPaused || !opticsActive || modal) return undefined;
    const handleOpticsEscape = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setViewportMode("edit");
      notify("已退出光学仿真并恢复原编辑现场。");
    };
    window.addEventListener("keydown", handleOpticsEscape);
    return () => window.removeEventListener("keydown", handleOpticsEscape);
  }, [visible, interactionPaused, modal, notify, opticsActive]);

  useEffect(() => {
    if (!visible || interactionPaused || !cuttingAssistantActive || modal) return undefined;
    const handleAssistantEscape = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setViewportMode("edit");
      notify("已退出切割助手并恢复原编辑现场。");
    };
    window.addEventListener("keydown", handleAssistantEscape);
    return () => window.removeEventListener("keydown", handleAssistantEscape);
  }, [visible, interactionPaused, modal, notify, cuttingAssistantActive]);

  const selectCut = (id) => {
    if (["rough-cube", "rough-mesh"].includes(id)) return;
    if (!cutSession.canPickLayer) return;
    const operation = operations.find((item) => item.id === id);
    if (!operation) return;
    if (operation.lockedLevels) {
      // Rebuilding it as one angle and depth would move planes; dissolving keeps every one.
      if (cutSession.canMutateStack) setModal(`dissolve-levels:${id}`);
      notify(`“${operation.label}”含 ${operation.levels} 组角度与深度，已不再对应刀具参数；打散后可逐层编辑。`);
      return;
    }
    const first = operation.facets[0];
    const persisted = first.metadata?.construction;
    let construction = null;
    if (persisted) {
      const diagnostic = diagnosticsById[id];
      construction = { meet: {
        target: persisted.target, ...(persisted.secondTarget ? { secondTarget: persisted.secondTarget } : {}),
        status: diagnostic?.status ?? MEET_STATUS.STALE,
        requiredDepth: operation.depth, residual: 0, threats: [],
        sourceLabel: sourceLabelForTarget(persisted.target),
        secondSourceLabel: persisted.secondTarget ? sourceLabelForTarget(persisted.secondTarget) : "",
        message: diagnostic?.message ?? "Meet 来源已失效。",
      } };
    }
    dispatchCutSession({
      type: CUT_SESSION_EVENT.SELECT_LAYER,
      patternId: id,
      region: first.region,
      draft: draftForPattern(operation.facets, machineStock),
      construction,
      lockedLayer: operation.locked,
    });
  };

  const validateMeshSequence = (facets, hidden = hiddenPatternIds, sourceDocument = document) => {
    if (sourceDocument.stock.kind !== "mesh" && !sourceDocument.concaveCuts?.some(cut => cut.enabled)) return true;
    const source = sourceDocument === document ? stockSolid : createStockSolid(sourceDocument.stock);
    try {
      clipPolyhedronByPlanes(source, facets.map(planeEntry));
      if (hidden.size) clipPolyhedronByPlanes(source, facets.filter(f => !hidden.has(f.patternId)).map(planeEntry));
      return true;
    } catch { notify("此次调整会使后续切面经过无法封闭的交点；请先微调关联层的角度或深度。"); return false; }
  };

  const removeCut = (id) => {
    if (!cutSession.canMutateStack) return;
    const operation = operations.find((item) => item.id === id);
    if (!operation) return;
    if (!validateMeshSequence(document.facets.filter(f => f.patternId !== id))) return;
    let nextDocument;
    try { nextDocument = planDesign(document, [{ kind: 'remove', patternId: id }]).document; }
    catch (error) { notify(error.message); return; }
    const command = createReplaceDocumentCommand(nextDocument, { description: `删除 ${operation.label}` });
    setHistory((currentHistory) => executeFacetingCommand(currentHistory, command));
    setHiddenPatternIds((current) => {
      const next = new Set(current);
      next.delete(id);
      return next;
    });
    notify(`已从解析序列移除“${operation.label}”，可使用撤销恢复。`);
  };

  const dissolveGrid = (id) => {
    setModal(null);
    if (!cutSession.canMutateStack) return;
    const operation = operations.find((item) => item.id === id);
    if (!operation?.grid) return;
    let result;
    try { result = planDesign(document, [{ kind: 'dissolve-grid', patternId: id }]); }
    catch (error) { notify(error.message); return; }
    const layers = result.changes?.[0]?.layers ?? 1;
    setHistory((currentHistory) => executeFacetingCommand(currentHistory, createReplaceDocumentCommand(result.document, { description: `打散 ${operation.label}` })));
    if (hiddenPatternIds.has(id) && layers > 1) {
      const added = new Set(result.document.facets.map((facet) => facet.patternId).filter((patternId) => patternId.startsWith(`${id}-`) && !document.facets.some((facet) => facet.patternId === patternId)));
      setHiddenPatternIds((current) => new Set([...current, ...added]));
    }
    notify(`已打散“${operation.label}”：${operation.facets.length} 个切面按角度与深度拆为 ${layers} 个普通层，可撤销。`);
  };

  // Composite tools and untooled multi-level layers split into one ordinary layer per angle and depth.
  const dissolveLevels = (id) => {
    setModal(null);
    if (!cutSession.canMutateStack) return;
    const operation = operations.find((item) => item.id === id);
    if (!operation) return;
    let result;
    try { result = dissolveLayerByLevels(document, id); }
    catch (error) { notify(error.message); return; }
    setHistory((currentHistory) => executeFacetingCommand(currentHistory, createReplaceDocumentCommand(result.document, { description: `打散 ${operation.label}` })));
    if (hiddenPatternIds.has(id) && result.layers > 1) {
      const added = new Set(result.document.facets.map((facet) => facet.patternId).filter((patternId) => patternId.startsWith(`${id}-`) && !document.facets.some((facet) => facet.patternId === patternId)));
      setHiddenPatternIds((current) => new Set([...current, ...added]));
    }
    notify(`已打散“${operation.label}”：${operation.facets.length} 个切面按角度与深度拆为 ${result.layers} 个普通层，可撤销。`);
  };

  // Dissolving keeps every facet, angle and depth; a fan stays one layer, an arc becomes one layer per depth level.
  const dissolveRing = (id) => {
    setModal(null);
    if (!cutSession.canMutateStack) return;
    const operation = operations.find((item) => item.id === id);
    if (!operation?.ring) return;
    let result;
    try { result = planDesign(document, [{ kind: 'dissolve-ring', patternId: id }]); }
    catch (error) { notify(error.message); return; }
    const layers = result.changes?.[0]?.layers ?? 1;
    setHistory((currentHistory) => executeFacetingCommand(currentHistory, createReplaceDocumentCommand(result.document, { description: `打散 ${operation.label}` })));
    if (hiddenPatternIds.has(id) && layers > 1) {
      const added = new Set(result.document.facets.map((facet) => facet.patternId).filter((patternId) => patternId.startsWith(`${id}-`) && !document.facets.some((facet) => facet.patternId === patternId)));
      setHiddenPatternIds((current) => new Set([...current, ...added]));
    }
    notify(layers > 1
      ? `已打散“${operation.label}”：${operation.facets.length} 个切面按深度拆为 ${layers} 个普通层，可撤销。`
      : `已打散“${operation.label}”：${operation.facets.length} 个切面保留为普通层，可撤销。`);
  };

  const renameCut = (id, label) => {
    if (!cutSession.canMutateStack) return;
    const operation = operations.find((item) => item.id === id);
    if (!operation) return;
    const facets = operation.facets.map((facet) => ({ ...facet, label }));
    const command = createReplacePatternCommand(id, facets);
    setHistory((currentHistory) => executeFacetingCommand(currentHistory, command));
    notify(`已重命名为“${label}”。`);
  };

  const reorderCut = (fromIndex, toIndex) => {
    if (!cutSession.canMutateStack) return;
    const ordered = [...operations];
    const [moved] = ordered.splice(fromIndex, 1);
    if (!moved) return;
    ordered.splice(toIndex, 0, moved);
    const positionById = new Map(ordered.map((item, position) => [item.id, position]));
    const facets = [...document.facets].sort(
      (a, b) => (positionById.get(a.patternId) ?? 0) - (positionById.get(b.patternId) ?? 0),
    );
    if (!validateMeshSequence(facets)) return;
    const command = createReplaceDocumentCommand({ ...document, facets }, { description: `重排 ${moved.label}` });
    setHistory((currentHistory) => executeFacetingCommand(currentHistory, command));
    notify(`已调整布尔顺序：“${moved.label}”移至第 ${toIndex + 1} 位。`);
  };

  const changeRegion = (nextRegion) => {
    if (nextRegion === region && !cutSession.lockedLayer) return;
    if (!cutSession.canChangeRegion) return;
    // Region switching is a new-action gesture: a selected layer stays
    // untouched and the draft restarts with the new region's defaults.
    dispatchCutSession({ type: CUT_SESSION_EVENT.CHANGE_REGION, region: nextRegion, indexTeeth: activeGear });
    if (!activeTool) return;
    // WHERE changes, HOW stays: the new draft keeps the tool and its symmetry when the tool fits that region.
    if (!activeTool.regions.includes(nextRegion)) {
      notify(`${activeTool.label}不能用于${FACET_REGION_LABELS[nextRegion]}，已改为普通切。`);
      return;
    }
    const symmetry = Object.fromEntries(activeTool.params
      .filter((param) => param.group === "symmetry" && toolParams?.[param.key] !== undefined)
      .map((param) => [param.key, toolParams[param.key]]));
    try {
      dispatchCutSession({ type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch: startToolPatch(activeTool.id, { document, solid: committedSolid, region: nextRegion, indexTeeth: activeGear, presetParams: symmetry }) });
    } catch (error) { notify(error.message); }
  };

  // Horizontal 0° table cuts and multi-level tool layers keep their kind; only dissolving turns multi-level layers into ordinary layers.
  const toolPickerLock = (cutSession.lockedLayer || editingOperation?.locked)
    ? t("0° 台面切刀保持单面水平法向，不能切换为复合刀具。")
    : editingOperation?.levels > 1
      ? t("“{0}”含 {1} 组角度与深度，只能作为这把刀调整；要逐层编辑或改成普通切，先放弃编辑，再在右侧图层中悬停该层点“打散”。", [editingOperation.label, editingOperation.levels])
      : "";
  // A saved tool layer keeps its tool while edited (canSwitchTool); it may still become an ordinary layer.
  const toolSwitchLock = !toolPickerLock && editingOperation && !cutSession.canSwitchTool
    ? t("编辑“{0}”时只能调整这把刀或改选普通切；换另一把刀请新建一层。", [editingOperation.label])
    : "";

  const pickTool = (toolId) => {
    if (!cutSession.controlsEnabled || toolPickerLock || toolSwitchLock || activeTool?.id === toolId) return;
    let patch;
    // An edited layer is replaced, so the tool bites into the stone without it.
    try { patch = startToolPatch(toolId, { document, solid: editingPatternId ? impactBaseSolid : committedSolid, region, indexTeeth: activeGear }); }
    catch (error) { notify(error.message); return; }
    if (cutSession.canCancelConstructionTool) dispatchCutSession({ type: CUT_SESSION_EVENT.CANCEL_CONSTRUCTION_TOOL });
    if (cutSession.construction.meet) {
      // A tool is solved as a whole; a locked Meet of the ordinary cut does not carry over.
      dispatchCutSession({ type: CUT_SESSION_EVENT.CLEAR_MEET, slot: "all" });
      dispatchCutSession({ type: CUT_SESSION_EVENT.CHANGE_DRAFT, patch });
      notify("复合刀具按整体求解，已解除原有 Meet 约束。");
      return;
    }
    changeDraftWithConstruction(patch);
  };

  const pickNormal = () => {
    if (!cutSession.controlsEnabled || toolPickerLock || !activeTool) return;
    const operation = editingOperation, first = operation?.facets[0];
    // An edited layer returns to its saved facets as an ordinary cut; a tool layer keeps them as a custom index list.
    changeDraftWithConstruction(operation ? {
      industryAngle: first.industryAngleDeg, depth: operation.depth, baseIndex: operation.baseIndex ?? first.index,
      repeat: first.repeat || operation.indices.length, mirrorOffset: first.mirror || 0,
      customIndices: operation.indices.map((index) => displayIndex(index, operation.indexTeeth)).join(" "),
      patternMode: operation.ring || operation.grid || operation.composite ? "arbitrary" : operation.patternMode,
      ring: null, grid: null, composite: null,
    } : { patternMode: "symmetric", ring: null, grid: null, composite: null });
  };

  const placeTool = (placement) => {
    if (!cutSession.controlsEnabled) return;
    if ("depth" in placement && !cutSession.depthEditable) return;
    if ("industryAngle" in placement && !cutSession.angleEditable) return;
    changeDraftWithConstruction(placement);
  };

  const fitTool = () => {
    if (!cutSession.controlsEnabled) return;
    const best = fitToolToGirdle({ document, draft: cutSession.draft, region, patternId: editingPatternId });
    if (!best?.touches) { notify("刀具在当前大小 ±20% 内都切不到宝石，请先加大深度。"); return; }
    changeDraftWithConstruction(toolExtentPatch(cutSession.draft, best.extent));
    notify(best.clean
      ? `已贴合腰线：${best.extent}，外圈刀面避开腰线棱角，不留短棱。`
      : `±20% 内找不到不留短棱的位置，已取短棱最长的 ${best.extent}；可改变对称数或深度。`);
  };

  const startGroupEdit = (targetRegion) => {
    if (targetRegion === "girdle" || !cutSession.canStartGroup) return;
    dispatchCutSession({ type: CUT_SESSION_EVENT.START_GROUP, region: targetRegion });
  };

  const changeGroupDelta = (value) => {
    dispatchCutSession({ type: CUT_SESSION_EVENT.CHANGE_GROUP, patch: { deltaZ: value } });
  };

  const changeGroupScale = (value) => {
    dispatchCutSession({ type: CUT_SESSION_EVENT.CHANGE_GROUP, patch: { scale: value } });
  };

  const changeGroupRotation = (value) => {
    const normalized = normalizeIndex(Number(value) || 0, activeGear);
    const teeth = normalized > activeGear / 2 ? normalized - activeGear : normalized;
    dispatchCutSession({ type: CUT_SESSION_EVENT.CHANGE_GROUP, patch: { rotationTeeth: teeth } });
  };

  const applyGroupEdit = () => {
    const shift = Number(groupDeltaZ);
    const scale = Number(groupScale);
    const rotation = Number(groupRotationTeeth) || 0;
    if (!groupEditRegion || !cutSession.canCommit || groupPreview.error || committedResult.error || combinedResult.error) return;

    let nextDocument;
    try { nextDocument = transformGroup(document, groupEditRegion, { deltaZ: shift, scale, rotationTeeth: rotation, indexTeeth: activeGear }); }
    catch (error) { notify(error.message); return; }
    const groupLabel = groupEditRegion === "crown" ? "冠部与台面" : "亭部";
    const description = `${groupLabel}整体变换 · ΔZ ${shift >= 0 ? "+" : ""}${shift.toFixed(3)} · H ${(scale * 100).toFixed(1)}% · R ${rotation >= 0 ? "+" : ""}${rotation}T`;
    const command = createReplaceDocumentCommand(nextDocument, { description });
    setHistory((currentHistory) => executeFacetingCommand(currentHistory, command));
    dispatchCutSession({ type: CUT_SESSION_EVENT.COMMIT_SUCCESS });
    notify(`已应用${groupLabel}整体变换；可一步撤销。`);
  };

  const handleFacePick = (operationId) => {
    if (!cutSession.canPickLayer) return;
    selectCut(operationId);
  };

  const handleJump = useCallback((direction) => {
    if (!(direction < 0 ? jumpSession.canJumpPrevious : jumpSession.canJumpNext)) return;
    const nextIndex = adjacentJumpCandidateIndex({
      candidates: jumpCandidates,
      currentDepth: Number(cutSession.draft.depth),
      currentAngle: cutSession.construction.meet ? cutSession.draft.industryAngle : undefined,
      currentKey: cutSession.construction.candidate?.key,
      direction,
    });
    const raw = nextIndex === nextJumpCandidate?.index
      ? nextJumpCandidate
      : evaluateJumpCandidate(jumpCandidates[nextIndex]);
    const candidate = {
      ...raw,
      status: raw.status ?? (raw.classification === "destructive" ? MEET_STATUS.DESTRUCTIVE : MEET_STATUS.VALID),
      requiredDepth: raw.depth,
      residual: 0,
      position: `${nextIndex + 1}/${jumpCandidates.length}`,
      sourceLabel: sourceLabelForTarget(raw.target),
    };
    dispatchCutSession({ type: CUT_SESSION_EVENT.SELECT_MEET_CANDIDATE, candidate });
  }, [cutSession.canUseMeetJump, cutSession.construction.candidate?.key, cutSession.construction.meet, cutSession.draft.depth, evaluateJumpCandidate, jumpCandidates, jumpSession.canJumpPrevious, jumpSession.canJumpNext, nextJumpCandidate, notify, sourceLabelForTarget]);

  const handleVertexPick = useCallback((target) => {
    if (!["pick-vertex", "pick-edge"].includes(cutSession.construction.tool)) return;
    const edge = target.kind === "edge" ? target : null;
    const selected = edge ? createEdgeMeetTarget(edge, 0.5) : target;
    const candidate = candidateFromTarget(selected);
    if (candidate) dispatchCutSession({ type: CUT_SESSION_EVENT.SELECT_MEET_CANDIDATE, candidate: { ...candidate, ...(edge ? { edge, ratio: 0.5 } : {}) } });
  }, [candidateFromTarget, cutSession.construction.tool]);
  const changeEdgeRatio = (ratio) => {
    const edge = cutSession.construction.candidate?.edge;
    if (!cutSession.canEditEdgeRatio || !edge || !Number.isFinite(ratio) || ratio < 0 || ratio > 1) return;
    const candidate = candidateFromTarget(createEdgeMeetTarget(edge, ratio));
    dispatchCutSession({ type: CUT_SESSION_EVENT.CHANGE_EDGE_RATIO, candidate: { ...candidate, edge, ratio } });
  };
  const startMeetPick = useCallback(({ kind = "vertex" } = {}) => dispatchCutSession({ type: CUT_SESSION_EVENT.START_MEET_PICK, tool: kind === "edge" ? "pick-edge" : "pick-vertex" }), []);
  const lockMeet = useCallback(() => {
    const candidate = cutSession.construction.candidate;
    if (!candidate || !cutSession.canLockMeet) return;
    const prior = cutSession.construction.meet;
    dispatchCutSession({ type: CUT_SESSION_EVENT.LOCK_MEET, meet: {
      ...(prior ? { ...prior, secondTarget: candidate.target, secondSourceLabel: candidate.sourceLabel } : { target: candidate.target, sourceLabel: candidate.sourceLabel }),
      status: candidate.classification === "destructive" ? MEET_STATUS.DESTRUCTIVE : candidate.status,
      requiredDepth: candidate.requiredDepth ?? candidate.depth, residual: candidate.residual ?? 0,
      threats: candidate.threats ?? [], message: candidate.message ?? "",
    } });
  }, [cutSession.canLockMeet, cutSession.construction]);
  const clearMeet = (slot = "all") => {
    const current = cutSession.construction.meet;
    const remaining = slot === "A" ? current?.secondTarget : slot === "B" ? current?.target : null;
    const draftState = cutSession.construction.returnDraft ?? cutSession.draft;
    const result = remaining ? solveDraftConstruction({ draft: draftState, region, stock: machineStock, meet: { target: remaining }, baseSolid: constructionBaseSolid, topology: meetTopology, fixedAngle: isFixedHorizontalDraft }) : null;
    dispatchCutSession({ type: CUT_SESSION_EVENT.CLEAR_MEET, slot, ...(result ? { meet: { ...result.meet, sourceLabel: sourceLabelForTarget(remaining) }, patch: result.draft } : {}) });
  };
  useEffect(() => {
    if (!visible || interactionPaused || !cutSession.canUseMeetJump || modal || viewportMode !== "edit" || concaveActive || ledgerOpen || recoveryOpen || assistantOpen) return undefined;
    const handleJumpKey = (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (!["j", "m", "b", "v"].includes(key)) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      event.preventDefault();
      if (key === "j") handleJump(event.shiftKey ? -1 : 1);
      else if (key === "m" && !cutSession.construction.meet) lockMeet();
      else if (key === "b" && cutSession.canLockSecondMeet) lockMeet();
      else if (key === "v") {
        if (["pick-vertex", "pick-edge"].includes(cutSession.construction.tool)) dispatchCutSession({ type: CUT_SESSION_EVENT.CANCEL_CONSTRUCTION_TOOL });
        else startMeetPick();
      }
    };
    window.addEventListener("keydown", handleJumpKey);
    return () => window.removeEventListener("keydown", handleJumpKey);
  }, [visible, interactionPaused, cutSession, handleJump, ledgerOpen, lockMeet, modal, viewportMode, concaveActive, recoveryOpen, assistantOpen, startMeetPick]);

  const handleDepthDrag = (rawDepth) => {
    if (!cutSession.depthEditable) return;
    changeDraftWithConstruction({ depth: normalizeDepthValue(rawDepth) });
  };

  const handleAngleDrag = (rawAngle) => {
    if (!cutSession.angleEditable) return;
    changeDraftWithConstruction({ industryAngle: Math.min(90, Math.max(0, rawAngle)) });
  };

  const cutGizmo = useMemo(() => {
    if (!primaryDraftFacet) return null;
    const normal = primaryDraftFacet.plane.normal;
    const offset = primaryDraftFacet.plane.offset;
    const primaryIndex = normalizeIndex(primaryDraftFacet.index, indexTeeth);
    const radial = facetNormal(primaryIndex, 0, indexTeeth);
    const indexRadius = machineStock.size * 1.08;
    const ringLocked = Boolean(cutSession.lockedLayer || editingOperation?.locked);
    return {
      center: [normal.x * offset, normal.y * offset, normal.z * offset],
      normal: [normal.x, normal.y, normal.z],
      radial: [radial.x, radial.y, 0],
      baseIndex: primaryIndex,
      region,
      industryAngle,
      angleLocked: !cutSession.angleEditable,
      depthLocked: !cutSession.depthEditable,
      arcRadius: indexRadius,
      bearingCenter: [0, 0, 0],
      bearingRadius: indexRadius,
      value: depth,
      ...(activeTool && activeTool.engine !== "ring" && region !== "girdle" ? {
        spindle: {
          apex: draftHood?.apex ?? [0, 0, (machineStock.center?.[2] ?? 0) + (region === "pavilion" ? -1 : 1) * ((machineStock.envelope?.halfHeight ?? machineStock.size / 2) - depth)],
          sign: region === "pavilion" ? -1 : 1,
          length: machineStock.size * 0.42,
          label: activeTool.depth.label,
        },
      } : {}),
      indexRing: activeTool ? {
        indexTeeth,
        center: [0, 0, 0],
        outerRadius: indexRadius,
        innerRadius: machineStock.size * 0.82,
        baseIndex,
        repeat: activeToolOrder(cutSession.draft) ?? 1,
        mirror: 0,
        hideMirror: true,
        locked: ringLocked,
      } : patternMode === "symmetric" ? {
        indexTeeth,
        center: [0, 0, 0],
        outerRadius: indexRadius,
        innerRadius: machineStock.size * 0.82,
        baseIndex,
        repeat: repeatCount,
        mirror: mirrorOffset,
        locked: ringLocked,
      } : null,
    };
  }, [indexTeeth, baseIndex, cutSession.angleEditable, cutSession.depthEditable, cutSession.lockedLayer, depth, machineStock, editingOperation?.locked, industryAngle, mirrorOffset, patternMode, primaryDraftFacet, region, repeatCount, activeTool, draftHood, cutSession.draft]);

  const depthControlMax = Math.max(machineStock.size * 1.5, depth * 1.25, 1);

  const physicalWriteReason = !cutSession.canSetPhysicalMetadata || concaveSession
    ? "请先保存或放弃当前切割，再采用尺寸。"
    : opticsActive || cuttingAssistantActive ? "请退出光学或切割助手，再采用尺寸。"
      : interactionPaused || !visible ? "当前工作区不可写入。"
        : ['conflict', 'error'].includes(projectStatus.state) ? "请先处理项目保存失败或冲突。" : "";
  const applyPhysical = (prepare, input) => {
    if (physicalWriteReason) throw new Error(physicalWriteReason);
    const base = document, result = prepare(base, input);
    setHistory(current => current.present === base ? executeFacetingCommand(current, result.command) : current);
    notify("尺寸已保存，可撤销。");
  };
  const showMachiningFacet = facetId => {
    const at = cuttingReplay?.steps.findIndex(step => step.facetId === facetId) ?? -1;
    if (at < 0) { notify("该面暂时隐藏，请恢复显示后在助手中查看。"); return; }
    playback.setPlaying(false); setAssistantPosition(at); setModal(null);
  };

  const replaceParameterGroup = (parameterGroup) => {
    if (!cutSession.canEditParameterGroups) return false;
    try {
      const { command } = prepareParameterGroupReplacement(document, parameterGroup);
      setHistory(current => executeFacetingCommand(current, command));
      setHiddenPatternIds(new Set());
      notify(parameterGroup.group === "concave" ? "凹切已更新，可撤销。" : "参数组已应用；可使用撤销恢复。");
      return true;
    } catch (error) { notify(error.message); return false; }
  };

  const cancelConcaveSession = () => {
    concaveScheduler.cancel(); setConcaveCommitting(false); setConcavePreview(null);
    setConcaveSession(null); setConcaveError("");
  };
  const acceptConcaveResult = (base, result, commit) => {
    if (base !== document || concaveSession?.base !== base || !cutSession.canEditParameterGroups || interactionPaused) return;
    const prepared = receiveConcaveUpdate(base, result);
    if (commit) {
      cancelConcaveSession();
      setHistory(current => current.present === base ? executeFacetingCommand(current, prepared.command) : current);
    } else setConcavePreview({ base, ...prepared });
  };
  concaveCallbacks.current = {
    preview: (base, result) => acceptConcaveResult(base, result, false),
    commit: (base, result) => acceptConcaveResult(base, result, true),
    error: message => { setConcaveCommitting(false); setConcaveError(message); },
  };
  const canEditConcave = cutSession.canEditParameterGroups && !interactionPaused && !modal && hiddenPatternIds.size === 0 && !concaveCommitting;
  const beginConcave = operation => {
    if (!canEditConcave || concaveSession) return false;
    try {
      setConcaveSession(startConcaveSession(document, operation)); setConcaveError("");
      return true;
    } catch (error) { notify(error.message); return false; }
  };
  const changeConcaveTool = patch => {
    if (!canEditConcave || !concaveSession) return;
    try { setConcaveSession(updateConcaveSession(concaveSession, patch)); setConcaveError(""); }
    catch (error) { setConcaveError(error.message); }
  };
  const commitConcaveSession = () => {
    if (!canEditConcave || !concaveSession?.dirty || concaveSession.base !== document || concaveError) return;
    setConcaveCommitting(true);
    concaveScheduler.finish(document, concaveSession.operation);
  };

  const changeIndexGear = teeth => {
    if (!cutSession.canEditParameterGroups) return;
    // Convert each index while keeping the existing cutting planes unchanged.
    let next;
    try { next = withDocumentIndexGear(document, teeth); }
    catch (error) { notify(`${t("分度盘未切换，原设计保持不变：")}${error.errors?.[0]?.message ?? error.message}`); return; }
    setHistory(current => executeFacetingCommand(current, createReplaceDocumentCommand(next, { description: `设计分度盘 · ${teeth} 齿` })));
    dispatchCutSession({ type: CUT_SESSION_EVENT.CHANGE_INDEX_GEAR, indexTeeth: teeth });
    notify("分度盘已切换；已有切面方向保持不变。");
  };

  const resetDocument = name => {
    const facets = document.stock.kind === "mesh" ? [] : createWorkbenchDocument(name, activeGear).facets;
    replaceParameterGroup({ kind: 'facet-parameter-group', schemaVersion: 1, group: 'planar', facets });
  };

  const renameProject = (name) => {
    const nextName = name.trim();
    if (!nextName || nextName === document.name) return;
    const command = createReplaceDocumentCommand(
      { ...document, name: nextName },
      { description: `重命名切型 · ${nextName}` },
    );
    setHistory((currentHistory) => executeFacetingCommand(currentHistory, command));
    notify(`切型已重命名为“${nextName}”。`);
  };

  const exportDocument = () => {
    const json = exportFacetingJSON(document);
    const blob = new Blob([json], { type: "application/json" });
    downloadBlob(blob, `${safeFileStem(document.name)}.json`);
    notify(equipmentNotice || `已导出 ${document.facets.length} 个面的完整 JSON 参数。`);
  };

  const exportObjMesh = () => {
    const trimmed = objCustomWidth.trim();
    if (trimmed) {
      const parsedWidth = Number(trimmed);
      if (!Number.isFinite(parsedWidth) || parsedWidth <= 0) {
        notify("请输入大于零的毫米宽度。");
        return;
      }
    }
    try {
      const exported = exportDocumentObj(document, {
        solid: reportSolid,
        triangulate: objTriangulate,
        ...(trimmed ? { targetWidthMm: Number(trimmed) } : {}),
      });
      const fileName = `${safeFileStem(document.name)}.obj`;
      downloadBlob(new Blob([exported.text], { type: "model/obj;charset=utf-8" }), fileName);
      setModal(null);
      notify(t("已导出 {0}（{1} × {2} × {3} mm）。", [
        fileName,
        exported.dimensionsMm.length.toFixed(2),
        exported.dimensionsMm.width.toFixed(2),
        exported.dimensionsMm.height.toFixed(2),
      ]));
    } catch (error) {
      notify(t("OBJ 导出失败：{0}", [error.message]));
    }
  };

  const exportPdfReport = async () => {
    setModal(null);
    notify("正在生成切磨数据报告…");
    try {
      // pdf-lib and the embedded fonts load only when a report is requested.
      const { downloadFacetReport } = await import("./report/pdfReport.js");
      await downloadFacetReport({ locale: getLocale(),
        document,
        solid: reportSolid,
        metrics: reportMetrics,
        includeGirdle: reportIncludeGirdle,
        surfaceFinish: savedFrostedFacetCount ? reportSurfaceFinish : "polished",
        hiddenPatternIds: [...hiddenPatternIds],
      });
      const summary = t(reportIncludeGirdle
        ? `PDF 报告已生成：${savedEffectiveFacets.effectiveFacetIds.length} 个最终有效面，含腰部逐面表。`
        : `PDF 报告已生成：腰部逐面表按默认规则省略，几何视图中仍可见。`);
      notify(savedFrostedFacetCount && reportSurfaceFinish === "annotated"
        ? `${summary}${t("已标注 {0} 个磨砂面。", [savedFrostedFacetCount])}` : summary);
    } catch (error) {
      notify(`PDF 导出失败：${error.message}`);
    }
  };

  const applyImportedDocument = (imported, options) => {
    try {
      assertValidDocumentGeometry(imported);
    } catch (error) {
      notify(`导入失败：${error.message}`);
      return false;
    }
    return onOpenDocument(imported, options);
  };

  const importDocument = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const sequence = ++importSequence.current;
    const isCurrent = () => sequence === importSequence.current;
    let imported;
    try {
      assertFileBudget(file);
      const text = await file.text();
      if (!isCurrent()) return;
      assertDocumentImportBudget(JSON.parse(text));
      imported = ensureTableFacet(importFacetingJSON(text));
      assertValidDocumentGeometry(imported);
    } catch (error) {
      if (!isCurrent()) return;
      const detail = error.errors?.[0];
      notify(detail ? `导入失败：${detail.path} ${detail.message}` : `导入失败：${error.message}`);
      return;
    }
    // App creates a separate project and owns the pending-preview switch guard.
    if (!await applyImportedDocument(imported, { isCurrent })) return;
    notify(indexExportSummary(imported).notice || `已导入“${imported.name}”，共 ${imported.facets.length} 个面。`);
  };

  const toggleVisibility = (id) => {
    if (!cutSession.canMutateStack) return;
    if (["rough-cube", "rough-mesh"].includes(id)) return;
    const operation = operations.find((item) => item.id === id);
    if (!operation) return;
    const next = new Set(hiddenPatternIds);
    if (next.has(id)) next.delete(id); else next.add(id);
    if (!validateMeshSequence(document.facets, next)) return;
    setHiddenPatternIds(next);
  };

  const inspectHistoryEntry = (commandId) => {
    if (!cutSession.canEditParameterGroups) return;
    const target = history.commands.findIndex(command => command.id === commandId) + 1;
    if (target < 1) return;
    let next = history;
    while (next.cursor > target) next = undoFacetingCommand(next);
    while (next.cursor < target) next = redoFacetingCommand(next);
    if (!validateMeshSequence(next.present.facets, new Set(), next.present)) return;
    setHistory(next);
    setHiddenPatternIds(new Set());
    notify("已回到所选步骤；可重做后续操作。");
  };

  useDesignController({
    controllerRef: designControllerRef, projectId, document, history, setHistory,
    sessionState, dispatchCutSession, hiddenPatternIds, setHiddenPatternIds,
    blocked: !visible ? '请返回切型编辑页面。' : interactionPaused || modal || ledgerOpen || recoveryOpen || assistantOpen ? '请先结束当前弹窗操作。' : viewportMode !== 'edit' ? '请先退出光学或切割助手。' : concaveSession ? '请先确认或取消当前凹切。' : '',
    projectStatus, notify,
  });

  const compatibilityFacets = useMemo(() => {
    if (groupEditRegion) return groupPreview.facets;
    if (!previewEnabled) return document.facets;
    return editingPatternId ? replacePatternFacets(document.facets, editingPatternId, draftFacets) : [...document.facets, ...draftFacets];
  }, [document.facets, draftFacets, editingPatternId, groupEditRegion, groupPreview.facets, previewEnabled]);
  const visibleEffectiveCount = useMemo(() => summarizeEffectiveFacets(displaySolid).effectiveFacetIds.length, [displaySolid]);
  // With a physical scale the status line also reads in millimetres; without one it stays in model units.
  const physical = useMemo(() => physicalMeasures(document, { vertices: displaySolid.vertices, volume: metrics.volume }), [document, displaySolid, metrics.volume]);
  const composerStatus = t("有效刻面 {0} · {1} {2} · 体积 {3}", [visibleEffectiveCount, t(document.stock.kind === "mesh" ? "原石面片" : "毛坯面"), displaySolid.faces.filter(face => face.region === "rough").length, metrics.volume.toFixed(3)])
    + (physical ? t(" · {0} × {1} × {2} mm · {3} mm³", [physical.size.x.toFixed(2), physical.size.y.toFixed(2), physical.size.z.toFixed(2), physical.volume.toFixed(2)]) : "");
  const composerValidationMessage = groupEditRegion
    ? `正在整体变换${groupEditRegion === "crown" ? "冠部与台面" : "亭部"}；请先应用或取消。`
    : cutSession.active ? effectiveValidationMessage : "";
  // Three zones: the operation panel starts, adjusts and finishes a cut; the layer panel lists the stack.
  const inspectorOpen = cutMode === CUT_SESSION_MODE.CREATE || cutMode === CUT_SESSION_MODE.EDIT;
  const planarPanels = viewportMode === "edit" && !concaveActive;
  useEffect(() => { if (!planarPanels) setLibraryOpen(false); }, [planarPanels]);
  // Saving, cancelling or undoing the session closes a drawer opened for it; idle browsing opens it anew.
  useEffect(() => { if (!inspectorOpen) setLibraryOpen(false); }, [inspectorOpen]);
  const toolName = t(activeTool?.label ?? (cutSession.lockedLayer ? "0° 水平台面" : "普通切"));
  const groupRegionLabel = groupEditRegion === "crown" ? t("冠部与台面") : t("亭部");
  const panelTitle = cutMode === CUT_SESSION_MODE.EDIT ? `${t("编辑")} ${editingOperation?.label ?? ""}`
    : cutMode === CUT_SESSION_MODE.CREATE ? (cutSession.lockedLayer ? t("新建 0° 台面") : t("新建{0}", [t(FACET_REGION_LABELS[region])]))
      : cutMode === CUT_SESSION_MODE.GROUP ? t("整体变换中") : t("切割");
  const panelSubtitle = cutMode === CUT_SESSION_MODE.GROUP ? `${groupRegionLabel} · ${t("升降 · 比例 · 分度旋转")}`
    : inspectorOpen ? toolName
      : t("{0} · 已保存 {1} 层", [t(FACET_REGION_LABELS[region]), operations.filter((operation) => operation.region === region).length]);
  // The tool card shows the live hood over the stone, or the tool's default top view while it has none (girdle, Meet-blocked).
  const toolCardHood = useMemo(() => (activeTool
    ? draftHood ?? toolPreviewHood(activeTool.id, { region, indexTeeth, params: toolParams })
    : null), [activeTool, draftHood, region, indexTeeth, toolParams]);
  const pendingRow = cutMode === CUT_SESSION_MODE.CREATE ? {
    label: cutSession.lockedLayer
      ? `T${operations.filter((operation) => operation.table).length + 1} ${t("台面")}`
      : `${FACET_REGION_PREFIXES[region]}${operations.filter((operation) => operation.region === region && !operation.table).length + 1} ${t(FACET_REGION_LABELS[region])}`,
    table: Boolean(cutSession.lockedLayer),
    tag: !activeTool ? "" : activeTool.engine === "ring" || activeTool.engine === "grid" ? t(activeTool.label) : t("复合·{0}", [t(activeTool.label)]),
    detail: `${Number(industryAngle).toFixed(2)}° · ${activeTool && activeTool.engine !== "ring" ? `${t("顶点")} ` : ""}D ${Number(depth).toFixed(3)} · ${t("{0} 齿", [indexTeeth])}`,
    count: activeEffectiveIndices.length === draft.facets.length ? `${draft.facets.length}F` : `${activeEffectiveIndices.length}/${draft.facets.length}F`,
  } : null;

  return (
    <main className={`app-shell workspace-editor${opticsActive ? " is-optics-active" : ""}`} hidden={!visible} aria-hidden={!visible} inert={!visible || interactionPaused}>
      <div className="workbench-topbar">
        <button className="workbench-brand" onClick={onHome} aria-label={t("切磨工作台 · 返回项目主页")}>
          <img src={`${import.meta.env.BASE_URL}brand/logo-header.webp`} alt="" />
          <span><strong>{t("切磨工作台")} <em>{APP_VERSION}</em></strong><small>SUVA · FACET 96</small></span>
        </button>
        <div className="workbench-links">
          <nav className="workbench-navigation" aria-label={t("工作台页面")}>
            <button onClick={onHome}><IconHome size={15} stroke={1.6} /><span>{t("项目主页")}</span></button>
            <button onClick={onLab}><IconFlask size={15} stroke={1.6} /><span>{t("实验室")}</span></button>
          </nav>
          <LanguageSelector /><TechnicalSupportButton />
        </div>
          {cuttingAssistantActive && cuttingReplay ? (
            <CuttingAssistantBar onSize={() => setModal("size-weight")} onMachining={() => setModal("machining")} name={document.name} onExit={() => changeViewportMode("edit")} />
          ) : (
          <Header
            projectName={document.name}
            onProjectNameChange={renameProject}
            facetCount={operations.reduce((sum, item) => sum + item.effectiveCount, 0)}
            onNew={onNewProject}
            onImport={() => importRef.current?.click()}
            onImportCrystal={onImportCrystal}
            onImportOther={() => onFormats?.("file")}
            onExport={() => hasUnsavedPreview || equipment.notice ? setModal("json-export") : exportDocument()}
            hasPhysicalStock={document.stock.kind === "mesh"}
            onExportGroup={group => downloadBlob(new Blob([JSON.stringify(exportParameterGroup(document, group), null, 2)], { type: 'application/json' }), `${safeFileStem(document.name)}-${group}.json`)}
            backupStatus={projectStatus}
            onOpenRecovery={() => {
              localRecovery.refresh();
              setRecoveryOpen(true);
            }}
            onExportOther={() => onFormats?.("project")}
            onExportObj={() => {
              setObjCustomWidth("");
              setModal("obj");
            }}
            onExportPdf={() => setModal("pdf")}
            onUndo={() => {
              const next = undoFacetingCommand(history);
              if (validateMeshSequence(next.present.facets, hiddenPatternIds, next.present)) setHistory(next);
            }}
            onRedo={() => {
              const next = redoFacetingCommand(history);
              if (validateMeshSequence(next.present.facets, hiddenPatternIds, next.present)) setHistory(next);
            }}
            canUndo={cutMode === CUT_SESSION_MODE.IDLE && canUndo(history)}
            canRedo={cutMode === CUT_SESSION_MODE.IDLE && canRedo(history)}
            onOpenHistory={() => setHistoryOpen((value) => !value)}
            onOpenLedger={() => setLedgerOpen(true)}
            onOpenSettings={() => setModal("settings")}
            onOpenHelp={() => setModal("help")}
            onOpenAssistant={() => setAssistantOpen(true)}
            onOpenMeetAudit={() => setModal("meet-audit")}
            onOpenSize={() => setModal("size-weight")}
            onOpenMachining={() => setModal("machining")}
            viewMode={opticsActive ? opticsViewMode : viewMode}
            onViewMode={opticsActive ? setOpticsViewMode : setViewMode}
            displayMode={renderMode}
            onDisplayMode={setRenderMode}
            opticsActive={opticsActive}
            opticsInspectorOpen={opticsInspectorOpen}
            onEnterOptics={() => changeViewportMode("optics")}
            onOpenOpticsInspector={() => setOpticsInspectorOpen(true)}
            onExitOptics={() => changeViewportMode("edit")}
          />
          )}
      </div>
      <section className={`editor-workspace is-cut-column is-three-zone${opticsActive ? " is-optics-focus" : ""}${cuttingAssistantActive ? " is-assistant-focus" : ""}${concaveActive ? " is-concave-focus" : ""}`}>
        {planarPanels ? (
          <OperationPanel
            mode={cutMode}
            region={region}
            canChangeRegion={cutSession.canChangeRegion}
            onRegionChange={changeRegion}
            title={panelTitle}
            subtitle={panelSubtitle}
            tool={inspectorOpen ? activeTool : null}
            toolHood={toolCardHood}
            tableSession={Boolean(cutSession.lockedLayer)}
            libraryOpen={libraryOpen}
            onOpenLibrary={() => setLibraryOpen((value) => !value)}
            libraryButtonRef={libraryButtonRef}
            lockNote={inspectorOpen ? toolPickerLock || toolSwitchLock : ""}
            showNew={cutSession.showNewButton}
            onNew={startNewCut}
            onNewTable={startNewTableCut}
            canCancel={cutSession.canCancel}
            onCancel={cancelCutSession}
            canCommit={cutSession.canCommit}
            commitDisabledReason={composerValidationMessage || (cutMode === CUT_SESSION_MODE.EDIT && !cutSession.canCommit ? "参数未修改" : "")}
            onCommit={() => applyDraft()}
            effectiveCount={activeEffectiveIndices.length}
            generatedCount={draft.facets.length}
            dirty={cutSession.dirty}
            validationMessage={inspectorOpen ? composerValidationMessage : ""}
            warningMessage={impactWarningMessage}
            groupError={groupPreview.error || committedResult.error || combinedResult.error}
            canApplyGroup={cutSession.canCommit}
            onApplyGroup={applyGroupEdit}
            groupExitLabel={cutSession.exitLabel ?? "取消变换"}
          >
            {cutMode === CUT_SESSION_MODE.GROUP ? (
              <section className="operation-group cut-stack-group is-transform" aria-label={t("{0}整体变换", [groupRegionLabel])}>
                <p>{t("拖画布上的控制面，或在下方输入升降、高度比例与整齿旋转；三项联动预览，应用后一步撤销。")}</p>
                <GroupTransformFields
                  region={groupEditRegion} indexTeeth={activeGear} deltaZ={groupDeltaZ} scale={groupScale} rotationTeeth={groupRotationTeeth} baseHeight={groupBaseHeight}
                  onDeltaChange={changeGroupDelta} onScaleChange={changeGroupScale} onRotationChange={changeGroupRotation}
                />
              </section>
            ) : null}
            {inspectorOpen ? (activeTool ? (
              <ToolInspector
                tool={activeTool}
                params={toolParams}
                draft={cutSession.draft}
                region={region}
                indexTeeth={indexTeeth}
                report={activeToolReport}
                disabled={!cutSession.controlsEnabled}
                depthMax={depthControlMax}
                onParams={(patch) => changeDraftWithConstruction(toolParamsPatch(cutSession.draft, patch))}
                onPlacement={placeTool}
                onExtent={(extent) => changeDraftWithConstruction(toolExtentPatch(cutSession.draft, extent))}
                onSnap={(snap) => changeDraftWithConstruction(toolSnapPatch(cutSession.draft, snap))}
                onFit={fitTool}
                onPreset={(params) => changeDraftWithConstruction(toolParamsPatch(cutSession.draft, params))}
                angleLocked={!cutSession.angleEditable}
                depthLocked={!cutSession.depthEditable}
                placementExtra={activeTool.engine === "ring" ? (
                  // A ring is located by its primary facet: the same Meet / Jump as an ordinary cut.
                  <ConstructionPanel
                    construction={cutSession.construction}
                    nextJumpCandidate={nextJumpCandidate}
                    canUseMeetJump={cutSession.canUseMeetJump}
                    canJumpPrevious={jumpSession.canJumpPrevious}
                    canJumpNext={jumpSession.canJumpNext}
                    canPickMeetTarget={cutSession.canPickMeetTarget}
                    canLockMeet={cutSession.canLockMeet}
                    canCancelConstructionTool={cutSession.canCancelConstructionTool}
                    onJump={handleJump}
                    onStartMeetPick={startMeetPick}
                    onCancelConstructionTool={() => dispatchCutSession({ type: CUT_SESSION_EVENT.CANCEL_CONSTRUCTION_TOOL })}
                    onLockMeet={lockMeet}
                    onClearMeet={() => clearMeet("all")}
                    canLockSecondMeet={cutSession.canLockSecondMeet}
                    canRemoveMeetA={cutSession.canClearMeetA}
                    canRemoveMeetB={cutSession.canClearMeetB}
                    canClearMeet={cutSession.canClearMeetA}
                    canEditEdgeRatio={cutSession.canEditEdgeRatio}
                    onLockSecondMeet={lockMeet}
                    onRemoveMeet={clearMeet}
                    onEdgeRatioChange={changeEdgeRatio}
                    onFinishEdgeEdit={() => dispatchCutSession({ type: CUT_SESSION_EVENT.FINISH_EDGE_EDIT })}
                  />
                ) : null}
              />
            ) : (
              <section className="control-section" aria-label={t("普通切参数")}>
                <MastControl
                  region={region}
                  industryAngle={industryAngle}
                  signedBeta={signedBeta}
                  depth={depth}
                  disabled={!cutSession.controlsEnabled}
                  onAngleChange={(value) => {
                    changeDraftWithConstruction({ industryAngle: value });
                  }}
                  onDepthChange={(value) => {
                    if (cutSession.depthEditable) changeDraftWithConstruction({ depth: normalizeDepthValue(value) });
                  }}
                  depthMax={depthControlMax}
                  angleLocked={!cutSession.angleEditable}
                  depthEditable={cutSession.depthEditable}
                  construction={cutSession.construction}
                  nextJumpCandidate={nextJumpCandidate}
                  canUseMeetJump={cutSession.canUseMeetJump}
                  canJumpPrevious={jumpSession.canJumpPrevious}
                  canJumpNext={jumpSession.canJumpNext}
                  canPickMeetTarget={cutSession.canPickMeetTarget}
                  canLockMeet={cutSession.canLockMeet}
                  canCancelConstructionTool={cutSession.canCancelConstructionTool}
                  onJump={handleJump}
                  onStartMeetPick={startMeetPick}
                  onCancelConstructionTool={() => dispatchCutSession({ type: CUT_SESSION_EVENT.CANCEL_CONSTRUCTION_TOOL })}
                  onLockMeet={lockMeet}
                  onClearMeet={() => clearMeet("all")}
                  canLockSecondMeet={cutSession.canLockSecondMeet}
                  canRemoveMeetA={cutSession.canClearMeetA}
                  canRemoveMeetB={cutSession.canClearMeetB}
                  canClearMeet={cutSession.canClearMeetA}
                  canEditEdgeRatio={cutSession.canEditEdgeRatio}
                  onLockSecondMeet={lockMeet}
                  onRemoveMeet={clearMeet}
                  onEdgeRatioChange={changeEdgeRatio}
                  onFinishEdgeEdit={() => dispatchCutSession({ type: CUT_SESSION_EVENT.FINISH_EDGE_EDIT })}
                />
                <CutComposer
                  indexTeeth={indexTeeth}
                  patternMode={patternMode}
                  onPatternModeChange={(value) => {
                    changeDraftWithConstruction({ patternMode: value });
                  }}
                  baseIndex={baseIndex}
                  onBaseIndexChange={(value) => {
                    changeDraftWithConstruction({ baseIndex: normalizeIndex(value, indexTeeth) });
                  }}
                  repeatCount={repeatCount}
                  onRepeatChange={(value) => {
                    changeDraftWithConstruction({ repeat: value });
                  }}
                  mirrorOffset={mirrorOffset}
                  onMirrorChange={(value) => {
                    changeDraftWithConstruction({ mirrorOffset: Math.min(indexTeeth / 2, Math.max(0, value)) });
                  }}
                  customIndices={customIndices}
                  onCustomIndicesChange={(value) => {
                    changeDraftWithConstruction({ customIndices: value });
                  }}
                  generatedCount={draft.facets.length}
                  mode={cutMode}
                  controlsEnabled={cutSession.controlsEnabled}
                  previewEnabled={previewEnabled}
                  lockedPattern={Boolean(cutSession.lockedLayer || editingOperation?.locked)}
                  primaryIndices={parseCustomIndices(customIndices, indexTeeth).indices}
                  primaryIndexEditable={cutSession.controlsEnabled && !cutSession.lockedLayer && !editingOperation?.locked}
                  preform={Boolean(cutSession.draft.preform)}
                  canEditPreform={cutSession.canMarkPreform}
                  onPreformChange={(preform) => changeDraftWithConstruction({ preform })}
                />
              </section>
            )) : null}
          </OperationPanel>
        ) : null}
        <div className="viewport-column">
          <div className="viewport-stage">


          {assistantOpen ? <ConstructionAssistantDialog
            stages={constructionStages.map((stage) => ({ ...stage, label: operations.find((operation) => operation.id === stage.id)?.label ?? stage.id }))}
            currentStageIndex={Math.min(assistantStageIndex, Math.max(0, constructionStages.length - 1))}
            onStageChange={setAssistantStageIndex}
            phase={assistantPhase}
            onPhaseChange={setAssistantPhase}
            onClose={() => setAssistantOpen(false)}
            renderStage={(stage, phase) => <GemViewport polyhedron={phase === "before" ? stage.beforeSolid : stage.afterSolid} viewMode="perspective" renderMode="solid" pickingEnabled={false} />}
          /> : null}


          {!cutSession.active && viewportMode === "edit" && constructionStages.some((stage) => stage.construction?.status === "stale") ? (
            <button type="button" className="construction-stale-notice" onClick={() => {
              setAssistantStageIndex(constructionStages.findIndex((stage) => stage.construction?.status === "stale"));
              setAssistantOpen(true);
            }}>{t("Meet 来源失效 ·")} {t(constructionStages.filter((stage) => stage.construction?.status === "stale").length)} {t("层 · 检查施工顺序")}</button>
          ) : null}
          <GemViewport
            frostedFaceIds={frostedFaceIds}
            indexTeeth={cuttingAssistantActive ? (replayStep?.indexTeeth ?? activeGear) : indexTeeth}
            polyhedron={cuttingAssistantActive && assistantSolid ? assistantSolid : displaySolid}
            concaveTool={cuttingAssistantActive ? (playback.phase === "ready" ? replayStep?.tool : null) : concaveActive && cutSession.canEditParameterGroups && activeConcaveTool?.enabled ? activeConcaveTool : null}
            concaveCenter={machineStock.center}
            meetPolyhedron={cuttingAssistantActive ? null : constructionBaseSolid}
            previewPlanes={cuttingAssistantActive ? assistantPreviewPlanes : concaveActive ? [] : previewPlanes}
            assistantView={assistantView}
            onCameraInteraction={cuttingAssistantActive ? interruptAssistantView : undefined}
            selectedIndex={cuttingAssistantActive ? (replayStep?.index ?? 0) : baseIndex}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            renderMode={renderMode}
            suspended={!visible || interactionPaused || opticsActive || assistantOpen || modal === "meet-audit"}
            resetSignal={resetSignal}
            highlightOperationId={cuttingAssistantActive || concaveActive ? null : hoveredPatternId}
            activeOperationId={cuttingAssistantActive || concaveActive ? null : cutSession.activePatternId}
            previewOperationId={cuttingAssistantActive || concaveActive ? null : (cutMode === "create" ? `draft-${patternMode}` : null)}
            pickingEnabled={!cuttingAssistantActive && !concaveActive}
            cutGizmo={!cuttingAssistantActive && !concaveActive && cutSession.showGizmo && !constructionBlocksPreview ? cutGizmo : null}
            groupGizmo={cuttingAssistantActive || concaveActive ? null : groupGizmo}
            toolHood={cuttingAssistantActive || concaveActive ? null : draftHood}
            onFacePick={handleFacePick}
            meetTargets={cuttingAssistantActive || concaveActive ? [] : (cutSession.construction.tool === "pick-edge" ? meetEdges : meetTargets)}
            meetPickEnabled={["pick-vertex", "pick-edge"].includes(cutSession.construction.tool) && visible && !cuttingAssistantActive && !concaveActive && !opticsActive && !assistantOpen && modal !== "meet-audit"}
            constructionMarkers={cuttingAssistantActive || concaveActive ? [] : [
              ...(cutSession.construction.meet ? [{ point: cutSession.construction.meet.target.fallbackWorldPoint, status: cutSession.construction.meet.status, locked: true, slot: "A" }] : []),
              ...(cutSession.construction.meet?.secondTarget ? [{ point: cutSession.construction.meet.secondTarget.fallbackWorldPoint, status: cutSession.construction.meet.status, locked: true, slot: "B" }] : []),
              ...(cutSession.construction.candidate ? [{ point: cutSession.construction.candidate.target.fallbackWorldPoint, status: cutSession.construction.candidate.status, locked: false, slot: cutSession.construction.meet ? "B" : "A" }] : []),
            ]}
            nextJumpMarker={!cuttingAssistantActive && !concaveActive && nextJumpCandidate
              ? { point: nextJumpCandidate.target?.fallbackWorldPoint, position: nextJumpCandidate.position }
              : null}
            onVertexPick={handleVertexPick}
            onDepthDrag={handleDepthDrag}
            onAngleDrag={handleAngleDrag}
            onIndexDrag={(value) => {
              if (cutSession.lockedLayer || editingOperation?.locked) return;
              changeDraftWithConstruction({ baseIndex: normalizeIndex(value, indexTeeth) });
            }}
            onMirrorDrag={(value) => {
              if (cutSession.lockedLayer || editingOperation?.locked) return;
              changeDraftWithConstruction({ mirrorOffset: Math.min(indexTeeth / 2, Math.max(0, value)) });
            }}
            onGroupDeltaDrag={(value) => changeGroupDelta(value.toFixed(6))}
            onGroupScaleDrag={(value) => changeGroupScale(Number(value.toFixed(6)))}
            onGroupRotationDrag={changeGroupRotation}
          />

          {opticsActive ? (
            <OpticsViewport
                  facets={document.facets}
              polyhedron={displaySolid}
              settings={opticsSettings}
              viewMode={opticsViewMode}
              onViewModeChange={setOpticsViewMode}
              inspectorOpen={opticsInspectorOpen}
            />
          ) : null}

          {opticsActive ? (
            <OpticsViewSwitch viewMode={opticsViewMode} onViewMode={setOpticsViewMode} inspectorOpen={opticsInspectorOpen} />
          ) : null}

          <ViewportModeSwitch mode={viewportMode} onModeChange={changeViewportMode} />

          {cuttingAssistantActive && cuttingReplay ? (
            <>
            <CuttingAssistantInspector replay={cuttingReplay} position={replayPosition} solid={assistantSolid} follow={assistantFollow} onFollow={setAssistantFollow} duration={assistantDuration} onDuration={setAssistantDuration} />
            <CuttingAssistantPlayer
              replay={cuttingReplay}
              position={replayPosition}
              onPositionChange={setAssistantPosition}
              phase={playback.phase} playing={playback.playing} onPlaying={playback.setPlaying} speed={playback.speed} onSpeed={playback.setSpeed}
            />
            </>
          ) : null}

          {opticsActive && opticsInspectorOpen ? (
            <OpticsInspector
              settings={opticsSettings}
              tab={opticsTab}
              onTabChange={setOpticsTab}
              onChange={changeOpticsSettings}
              onClose={() => setOpticsInspectorOpen(false)}
            />
          ) : null}

          {viewportMode === "edit" && historyOpen ? (
            <aside className="floating-inspector" aria-label={t("历史记录检查器")}>
              <div className="inspector-title">
                <span><IconHistory size={17} stroke={1.7} />{t("历史记录 HISTORY")}</span>
                <button type="button" onClick={() => setHistoryOpen(false)} aria-label={t("关闭历史记录")}>×</button>
              </div>
              <HistoryPanel
                stockKind={document.stock.kind}
                entries={historyEntries}
                onInspect={inspectHistoryEntry}
                onClear={() => setModal("clear")}
                canInteract={!cutSession.active}
              />
            </aside>
          ) : null}
          </div>
          {viewportMode === "edit" ? (
            <ViewportInfoStrip
              onOpenSize={() => setModal("size-weight")}
              onOpenMachining={() => setModal("machining")}
              tab={infoTab}
              onTabChange={setInfoTab}
              collapsed={infoCollapsed}
              onToggleCollapsed={() => setInfoCollapsed((value) => !value)}
              status={composerStatus}
              solid={displaySolid}
              activeOperationId={concaveActive ? null : cutSession.activePatternId}
              previewOperationId={!concaveActive && cutMode === "create" ? `draft-${patternMode}` : null}
              highlightOperationId={concaveActive ? null : hoveredPatternId}
              frostedFaceIds={frostedFaceIds}
              instructionGroups={instructionGroups}
              toolActive={Boolean(activeTool)}
              sessionActive={inspectorOpen}
              region={region}
              indexTeeth={indexTeeth}
              tool={activeTool}
              hood={draftHood}
              ring={activeTool && !draftHood ? cutSession.draft.ring : null}
              report={activeToolReport}
              levels={toolLevels}
              missingIds={toolMissingIds}
            />
          ) : null}
        </div>
        {viewportMode === "edit" ? <aside className="workbench-right-sidebar cut-column layer-panel" aria-label={t("图层栏：切割方式、分度与图层")}>
          <div className="cut-column-header">
            <div className="cutting-method-switch" role="group" aria-label={t("切割方式")}>
              {[["planar", "平切"], ["concave", "凹切"]].map(([method, label]) => <button key={method} type="button" aria-pressed={cuttingMethod === method} disabled={Boolean(concaveSession) && method !== cuttingMethod} title={concaveSession && method !== cuttingMethod ? t("请先确认或取消当前凹切。") : undefined} onClick={() => setCuttingMethod(method)}>{t(label)}</button>)}
            </div>
            <IndexCompatibilityPanel compact document={document} facets={compatibilityFacets} error={draft.error || previewResult.error} canChangeGear={cutSession.canEditParameterGroups && !concaveSession} onGearChange={changeIndexGear} />
          </div>
          {!concaveActive && document.concaveCuts?.some(cut => cut.enabled) && <button type="button" className="concave-visibility-toggle" aria-pressed={showConcaveInPlanar} onClick={() => setShowConcaveInPlanar(value => !value)}>
            {t(showConcaveInPlanar ? "凹切已显示 · 点击隐藏" : "凹切已隐藏 · 点击显示")}<small>{t("仅影响平切视图")}</small>
          </button>}
          {concaveActive ? <ConcavePanel
            document={document} session={concaveSession} error={concaveError} isCommitting={concaveCommitting}
            canEdit={canEditConcave}
            blockedReason={!cutSession.canEditParameterGroups ? "平切草稿已保留。保存或取消平切后，可修改凹切。" : hiddenPatternIds.size ? "请先显示全部平切图层，再修改凹切。" : "请先结束当前弹窗操作。"}
            onReturnPlanar={!cutSession.canEditParameterGroups ? () => setCuttingMethod("planar") : null}
            onStart={beginConcave} onChange={changeConcaveTool} onReplace={replaceParameterGroup} onCancel={cancelConcaveSession} onCommit={commitConcaveSession}
          /> : <CutStack
            operations={operations}
            selectedId={editingPatternId}
            hoveredId={hoveredPatternId}
            onSelect={selectCut}
            onHover={setHoveredPatternId}
            pendingRow={pendingRow}
            canSelectLayers={cutSession.canPickLayer}
            canMutateStack={cutSession.canMutateStack}
            canChangeRegion={cutSession.canChangeRegion}
            canStartGroup={cutSession.canStartGroup}
            onToggleVisibility={toggleVisibility}
            onRemove={removeCut}
            onDissolveRing={(id) => cutSession.canMutateStack && setModal(`dissolve-ring:${id}`)}
            onDissolveGrid={(id) => cutSession.canMutateStack && setModal(`dissolve-grid:${id}`)}
            onDissolveLevels={(id) => cutSession.canMutateStack && setModal(`dissolve-levels:${id}`)}
            onRename={renameCut}
            onReorder={reorderCut}
            diagnosticsById={diagnosticsById}
            activeRegion={region}
            onRegionChange={changeRegion}
            groupEditRegion={groupEditRegion}
            onStartGroupEdit={startGroupEdit}
            sessionMode={cutMode}
          />}
          <QuickOpticsPreview polyhedron={displaySolid} facets={document.facets} settings={opticsSettings} active={visible && !interactionPaused} onExpand={() => changeViewportMode("optics")} />
        </aside> : null}
        {planarPanels ? (
          <ToolLibraryDrawer
            open={libraryOpen}
            onClose={closeLibrary}
            region={region}
            indexTeeth={indexTeeth}
            activeToolId={inspectorOpen ? activeTool?.id ?? null : ""}
            onPickTool={pickTool}
            onPickNormal={pickNormal}
            browse={!inspectorOpen}
            disabled={!inspectorOpen || !cutSession.controlsEnabled || Boolean(toolPickerLock)}
            toolsDisabled={Boolean(toolSwitchLock)}
            note={inspectorOpen ? toolPickerLock || toolSwitchLock : ""}
          />
        ) : null}
      </section>

      {viewportMode === "edit" && ledgerOpen ? (
        <div className="ledger-overlay" role="presentation" onMouseDown={() => setLedgerOpen(false)}>
          <section
            className="ledger-floating-panel"
            role="dialog"
            aria-modal="true"
            aria-label={t("刻面表浮层")}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <FacetLedger
              operations={operations}
              stockKind={document.stock.kind}
              selectedId={editingPatternId ?? (document.stock.kind === "mesh" ? "rough-mesh" : "rough-cube")}
              hoveredId={hoveredPatternId}
              onSelect={selectCut}
              onHover={setHoveredPatternId}
              onToggleVisibility={toggleVisibility}
              canSelectLayers={cutSession.canPickLayer}
              canMutateStack={cutSession.canMutateStack}
              onClose={() => setLedgerOpen(false)}
            />
          </section>
        </div>
      ) : null}

      <input ref={importRef} type="file" accept="application/json,.json" className="sr-only" onChange={importDocument} />
      {toast ? <div className="toast" role="status" aria-live="polite">{t(toast)}</div> : null}

      {recoveryOpen ? (
        <RecoveryDialog
          records={localRecovery.records}
          unreadableCount={localRecovery.unreadableCount}
          error={localRecovery.error}
          discardingDraft={hasUnsavedPreview}
          onClose={() => setRecoveryOpen(false)}
          onRefresh={localRecovery.refresh}
          onRemove={localRecovery.remove}
          onRestore={async (record) => {
            setRecoveryOpen(false);
            if (!await applyImportedDocument(ensureTableFacet(record.document))) return;
            setResetSignal((value) => value + 1);
            notify("已恢复文档与材质；未保存草稿、相机和旧撤销历史不包含在备份中。");
          }}
        />
      ) : null}

      {typeof modal === "string" && modal.startsWith("dissolve-ring:") ? (() => {
        const operation = operations.find((item) => `dissolve-ring:${item.id}` === modal);
        return operation?.ring ? (
          operation.ring.kind === "arc" ? (
            <Modal eyebrow="ARC CUT" title={t("打散弧切“{0}”", [operation.label])} confirmLabel={t("按深度拆为 {0} 层", [operation.depthLevels])} onClose={() => setModal(null)} onConfirm={() => dissolveRing(operation.id)}>
              <p>{t("{0} 个切面、行业角与各自深度都保留不变，按深度级拆成 {1} 个普通层；之后每层可单独调整深度与 Meet／Jump，但不能再修改对称数、分段和凸度。可以撤销。", [operation.facets.length, operation.depthLevels])}</p>
            </Modal>
          ) : (
            <Modal eyebrow="RING CUT" title={t("打散环切“{0}”", [operation.label])} confirmLabel={t("打散为普通层")} onClose={() => setModal(null)} onConfirm={() => dissolveRing(operation.id)}>
              <p>{t("{0} 个切面、行业角与深度都保留不变；之后不能再修改对称数、细分和间距，只能逐个编辑分度。可以撤销。", [operation.facets.length])}</p>
            </Modal>
          )
        ) : null;
      })() : null}
      {typeof modal === "string" && modal.startsWith("dissolve-grid:") ? (() => {
        const operation = operations.find((item) => `dissolve-grid:${item.id}` === modal);
        const levels = operation?.grid ? new Set(operation.facets.map((facet) => `${facet.industryAngleDeg.toFixed(6)}|${facet.depth.toFixed(6)}`)).size : 0;
        return operation?.grid ? (
          <Modal eyebrow="GRID CUT" title={t("打散网格切“{0}”", [operation.label])} confirmLabel={t("按角度与深度拆为 {0} 层", [levels])} onClose={() => setModal(null)} onConfirm={() => dissolveGrid(operation.id)}>
            <p>{t("{0} 个切面的分度、行业角与深度都保留不变，按角度与深度拆成 {1} 个普通层；之后每层可单独调整与 Meet／Jump，但不能再整体修改网格。可以撤销。", [operation.facets.length, levels])}</p>
          </Modal>
        ) : null;
      })() : null}
      {typeof modal === "string" && modal.startsWith("dissolve-levels:") ? (() => {
        const operation = operations.find((item) => `dissolve-levels:${item.id}` === modal);
        return operation ? (
          <Modal eyebrow={operation.composite ? "COMPOSITE TOOL" : "LEVELS"} title={t("打散“{0}”", [operation.label])} confirmLabel={t("按角度与深度拆为 {0} 层", [operation.levels])} onClose={() => setModal(null)} onConfirm={() => dissolveLevels(operation.id)}>
            <p>{t("{0} 个切面的分度、行业角与深度都保留不变，按角度与深度拆成 {1} 个普通层；之后每层可单独调整与 Meet／Jump，但不能再作为整把刀调整。可以撤销。", [operation.facets.length, operation.levels])}</p>
          </Modal>
        ) : null;
      })() : null}
      {modal === "json-export" ? (
        <Modal eyebrow="JSON · EXPORT" title={t("导出已提交的 JSON")} confirmLabel={t("导出已提交文档")} onClose={() => setModal(null)} onConfirm={() => { setModal(null); exportDocument(); }}>
          <p>{t("分度盘")}：{equipment.selectedTeeth} · {t("兼容分度盘")}：{equipment.supportedTeeth.join(" / ") || t("无")}</p>
          {equipment.notice && <p className="export-equipment-notice">{equipmentNotice}</p>}
          {hasUnsavedPreview && <p>{t("当前还有未保存的预览，本次导出只包含已保存的参数。")}</p>}
          <p>{t("JSON 保留已提交的完整 CUT STACK（含被覆盖工序）、Meet 快照和光学材质。需要导出当前预览时，请先取消此窗口并保存切割。")}</p>
        </Modal>
      ) : null}

      {modal === "obj" ? (() => {
        const baseScale = inspectDocumentObjScale(document, reportSolid);
        const defaultWidthText = baseScale.hasSavedScale
          ? Number(baseScale.dimensionsMm.width.toFixed(4)).toString()
          : String(DEFAULT_OBJ_WIDTH_MM);
        const widthInput = objCustomWidth === "" ? defaultWidthText : objCustomWidth;
        const parsedWidth = Number(widthInput);
        const validWidth = widthInput.trim() !== "" && Number.isFinite(parsedWidth) && parsedWidth > 0;
        const previewScale = validWidth
          ? (objCustomWidth === "" ? baseScale : inspectDocumentObjScale(document, reportSolid, { targetWidthMm: parsedWidth }))
          : null;
        const scaleNote = baseScale.scaleSource === "rough-stock"
          ? "当前使用原石标定的真实毫米比例；修改上方宽度仅作用于本次导出，不会改动原石标定。"
          : baseScale.scaleSource === "adopted-size"
            ? "当前使用“尺寸与重量”已采用的毫米比例；修改上方宽度仅作用于本次导出，不会改动原设计。"
            : "当前设计尚未保存物理尺寸，默认按 10 mm 成品宽度换算毫米坐标；也可在“更多工具 › 尺寸与重量”中保存固定尺寸。";
        return (
          <Modal eyebrow="OBJ · 3D MESH" title={t("导出 OBJ 三维模型")} confirmLabel={t("导出 .obj")} onClose={() => setModal(null)} onConfirm={exportObjMesh}>
            <p>{t("按毫米（mm）输出已提交的最终三维实体（含平切有效面与凹切结果），保留逐面硬边外向法线并按台面、冠部、腰部、亭部、凹切分组，可直接导入 Rhino、MatrixGold、JewelCAD、Blender 排石建模。")}</p>
            <label className="size-field">
              {t("成品宽度 W (mm)")}
              <span>
                <input
                  aria-label={t("成品宽度 W (mm)")}
                  type="number"
                  min="0"
                  step="any"
                  value={widthInput}
                  onChange={(event) => setObjCustomWidth(event.target.value)}
                />{" "}mm
              </span>
            </label>
            {previewScale ? (
              <p>{t("导出尺寸：{0} × {1} × {2} mm（长 L × 宽 W × 高 H）", [
                previewScale.dimensionsMm.length.toFixed(3),
                previewScale.dimensionsMm.width.toFixed(3),
                previewScale.dimensionsMm.height.toFixed(3),
              ])}</p>
            ) : (
              <p role="alert">{t("请输入大于零的毫米宽度。")}</p>
            )}
            <p>{t(scaleNote)}</p>
            {hasUnsavedPreview ? <p>{t("当前还有未保存的预览，本次导出只包含已保存的设计。")}</p> : null}
            <p>{t("OBJ 仅保存三维几何网格与毫米尺寸，不包含分度盘、切磨工序、Meet 约束与光学材质；完整设计存档请同时导出 JSON。")}</p>
            <label className="modal-check">
              <input
                type="checkbox"
                checked={objTriangulate}
                onChange={(event) => setObjTriangulate(event.target.checked)}
              />
              <span>{t("输出三角化网格（兼容仅支持三角面的旧版建模或切片软件）")}</span>
            </label>
          </Modal>
        );
      })() : null}

      {modal === "pdf" ? (
        <Modal eyebrow="PDF · REPORT" title={t("导出 PDF 技术报告")} confirmLabel={t("生成报告")} onClose={() => setModal(null)} onConfirm={exportPdfReport}>
          <p>{t("分度盘")}：{equipment.selectedTeeth} · {t("兼容分度盘")}：{equipment.supportedTeeth.join(" / ") || t("无")}</p>
          {equipment.notice && <p className="export-equipment-notice">{equipmentNotice}</p>}
          <p>{t("本次报告只包含已提交文档的")} {savedEffectiveFacets.effectiveFacetIds.length} {t("个最终有效刻面；")}{hasUnsavedPreview ? t("当前未保存 CUT / 整体变换预览不包含在内。") : t("不包含毛坯面。")}</p>
          <p>{t("报告包含封面五视图（含台面宽 T 标注）与分区逐面参数表。腰部是辅助面，逐面表默认不导出。")}</p>
          <label className="modal-check">
            <input
              type="checkbox"
              checked={reportIncludeGirdle}
              onChange={(event) => setReportIncludeGirdle(event.target.checked)}
            />
            <span>{t("包含腰部逐面参数表（")}{t(operations.filter((item) => item.region === "girdle").reduce((sum, item) => sum + item.effectiveCount, 0))} {t("面）")}</span>
          </label>
          {savedFrostedFacetCount > 0 && (
            <fieldset className="modal-choice">
              <legend>{t("表面处理")}</legend>
              <p>{t("设计中有 {0} 个最终有效面标注为磨砂。", [savedFrostedFacetCount])}</p>
              {[
                ["polished", "按全抛光导出（默认）", "逐面表不区分表面，适合常规全抛光加工。"],
                ["annotated", "标注磨砂面", "视图以灰色标出磨砂面，逐面表增加“表面”列并注明粗糙度。"],
              ].map(([value, label, hint]) => (
                <label key={value} className="modal-check">
                  <input type="radio" name="report-surface-finish" value={value} checked={reportSurfaceFinish === value} onChange={() => setReportSurfaceFinish(value)} />
                  <span><strong>{t(label)}</strong><small>{t(hint)}</small></span>
                </label>
              ))}
            </fieldset>
          )}
        </Modal>
      ) : null}

      {modal === "clear" ? (
        <Modal title={t("清除用户切割")} confirmLabel={document.stock.kind === "mesh" ? "恢复初始晶体" : "恢复默认预形"} destructive onClose={() => setModal(null)} onConfirm={() => {
          resetDocument(document.name);
          setModal(null);
          notify(document.stock.kind === "mesh" ? "已清除平切，原始晶体与凹切参数保留，可撤销。" : "已恢复默认平切预形，底胚与凹切参数保持原值，可撤销。");
        }}>
          <p>{document.stock.kind === "mesh" ? t("清除全部平切层，保留原始晶体与凹切参数；此操作可撤销。") : t("将平切参数恢复为固定台面 T1 与当前设备盘对应的默认腰部 G1；底胚、凹切与撤销历史保留。")}</p>
        </Modal>
      ) : null}

      {modal === "settings" ? (
        <Modal title={t("系统设置")} onClose={() => setModal(null)}>
          <ul>
            <li>{document.stock.kind === "mesh" ? t("初始晶体：导入多面体，最长边归一为 2.000，中心位于机台原点") : t("毛坯：中心立方体，边长 2.000")}</li>
            <li>{t("设计分度盘：{0} 齿，每齿 {1}°；96 作为兼容基准。", [activeGear, (360 / activeGear).toFixed(6)])}</li>
            <li>{t("切割保留平面内侧的材料，凹部与孔洞保持真实形状")}</li>
            <li>{t("几何轴：+Z 指向冠部；几何 β 冠部为正、腰部为 0、亭部为负")}</li>
          </ul>
        </Modal>
      ) : null}

      {modal === "size-weight" || modal === "machining" ? <SizeMachiningDialog initialView={modal} document={document} canApply={!physicalWriteReason} blockedReason={physicalWriteReason} onApply={input => { applyPhysical(prepareSize, input); setModal(null); }} onClose={() => setModal(null)} onSelectFacet={cuttingAssistantActive ? showMachiningFacet : undefined} /> : null}
      {modal === "meet-audit" ? <MeetAuditDialog document={document} onClose={() => setModal(null)} /> : null}

      {modal === "help" ? (
        <HelpCenterDialog onClose={() => setModal(null)} />
      ) : null}
    </main>
  );
}
