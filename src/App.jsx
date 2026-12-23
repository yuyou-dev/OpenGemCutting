import { importFacetingJSON, withDocumentIndexGear } from "./domain/faceting.js";
import { t, getLocale } from './i18n/locale.js';
import { useLocale } from './i18n/react.jsx';
import { flushSync } from 'react-dom';
import { useDesignBridge } from './components/useDesignBridge.js';
import { validateTool, DESIGN_API_VERSION } from './application/designContract.js';
import { designError } from './application/designOperations.js';
import { projectDesign } from './application/projectDesign.js';
import { loadGalleryCut, takeLinkedCut } from './application/galleryCut.js';
import { createPresetLibrary, createStaticPresetProvider } from './domain/presetLibrary.js';
import { STOCK_PRESETS } from './domain/stockPresets.js';
import { RenderBoundary } from "./components/RenderBoundary.jsx";
import { preloadViewportRenderer } from "./components/viewportRenderer.js";
import { useDismissFloatingMenus } from "./components/useDismissFloatingMenus.js";
import { useCallback, useEffect, useRef, useState } from "react";
import { WorkbenchEditor } from "./WorkbenchEditor.jsx";
import { PresetLibraryDialog } from "./components/PresetLibraryDialog.jsx";
import { assertValidDocumentGeometry } from "./domain/documentGeometry.js";
import { HomePage } from "./components/HomePage.jsx";
import { LabsPage } from "./components/LabsPage.jsx";
import { FormatCenterPage } from "./components/FormatCenterPage.jsx";
import { useTechnicalSupport } from "./components/TechnicalSupport.jsx";
import { HelpCenterDialog } from "./components/HelpCenterDialog.jsx";
import { NewProjectDialog } from "./components/NewProjectDialog.jsx";
import { CrystalImportDialog } from "./components/CrystalImportDialog.jsx";
import { Modal } from "./components/Modal.jsx";
import { useProjects } from "./components/useProjects.js";
import { createWorkbenchDocument, ensureTableFacet } from "./domain/document.js";
import { exportFacetingJSON } from "./domain/faceting.js";
import { downloadBlob } from "./utils/download.js";
import { safeFileStem } from "./utils/format.js";
import { useDialogFocus } from "./components/useDialogFocus.js";
import { readLabDocument } from './application/labDocuments.js';

function ProjectStorageProgress({ opening = false }) {
  const panel = useRef(null);
  useDialogFocus(panel, () => {});
  return <div className="modal-backdrop"><section ref={panel} tabIndex={-1} className="modal-panel" role="dialog" aria-modal="true" aria-label={t(opening ? "正在打开项目…" : "正在保存项目…")}><p role="status">{t(opening ? "正在打开项目…" : "正在保存项目…")}</p></section></div>;
}

export function App() {
  useLocale();
  const { isSupportOpen } = useTechnicalSupport();
  useDismissFloatingMenus();
  const designControllerRef = useRef(null);
  const designLibrary = useRef(null);
  designLibrary.current ??= createPresetLibrary([createStaticPresetProvider({ publicBase: import.meta.env.BASE_URL })]);
  const projects = useProjects(designLibrary.current);
  const liveApp = useRef(null);
  const [openingProject, setOpeningProject] = useState(false);
  const [page, setPage] = useState("home");
  const [formatIntent, setFormatIntent] = useState(null);
  const [active, setActive] = useState(null);
  const [latestDocument, setLatestDocument] = useState(null);
  const [hasPreview, setHasPreview] = useState(false);
  const [pendingSwitch, setPendingSwitch] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [presetLibraryOpen, setPresetLibraryOpen] = useState(false);
  const presetSession = useRef(0);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [newProjectGear, setNewProjectGear] = useState(96);
  const [crystalReturnToNew, setCrystalReturnToNew] = useState(false);
  const [crystalImportOpen, setCrystalImportOpen] = useState(false);
  const [saveStatus, setSaveStatus] = useState({ state: "idle", message: "已保存的切割会自动保存到本机项目" });
  const [confirmReload, setConfirmReload] = useState(false);
  const pendingSave = useRef(null);
  const savedDocument = useRef(null);
  const baseRevision = useRef(0);
  const conflictedRef = useRef(false);
  const saveTimer = useRef(null);
  const flushQueue = useRef(Promise.resolve(true));
  const editorSeq = useRef(0);
  const saveGeneration = useRef(0);

  const doFlush = useCallback(async () => {
    const pending = pendingSave.current;
    if (!pending) return true;
    if (conflictedRef.current) return false;
    if (pending.document === savedDocument.current) {
      pendingSave.current = null;
      setSaveStatus({ state: "saved", message: "已保存到本机项目 · 不含未保存切割预览" });
      return true;
    }
    const generation = saveGeneration.current;
    const result = await projects.save(pending.id, pending.document, { expectedRevision: baseRevision.current });
    if (generation !== saveGeneration.current) return result.ok;
    if (!result.ok) {
      if (result.code === "PROJECT_CONFLICT") {
        // Stop auto-overwriting: local design stays in memory until the user resolves.
        conflictedRef.current = true;
        setSaveStatus({ state: "conflict", message: result.message });
      } else {
        setSaveStatus({ state: "error", code: result.code, message: "项目尚未保存，请重试或导出 JSON。" });
      }
      return false;
    }
    savedDocument.current = pending.document;
    baseRevision.current = result.record.revision;
    if (pendingSave.current === pending) pendingSave.current = null;
    if (!pendingSave.current) setSaveStatus({ state: "saved", savedAt: Date.now(), message: "已保存到本机项目 · 不含未保存切割预览" });
    return true;
  }, [projects.save]);

  const flush = useCallback(() => {
    window.clearTimeout(saveTimer.current);
    const run = flushQueue.current.then(async () => {
      while (pendingSave.current) if (!await doFlush()) return false;
      return true;
    });
    flushQueue.current = run.then(() => true, () => false);
    return run;
  }, [doFlush]);

  const receiveDocument = useCallback((document) => {
    setLatestDocument(document);
    if (!active || (document === savedDocument.current && !pendingSave.current)) return;
    pendingSave.current = { id: active.id, document };
    // A conflicted project holds new edits locally until the user resolves it.
    if (conflictedRef.current) return;
    setSaveStatus({ state: "saving", message: "正在保存已提交的切割…" });
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(flush, 300);
  }, [active, flush]);

  // Every page with a 3D view needs the renderer; fetch it before it is asked for.
  useEffect(() => { preloadViewportRenderer(); }, []);

  useEffect(() => {
    const onVisibility = () => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(saveTimer.current);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [flush]);

  useEffect(() => {
    if (!["saving", "error", "conflict"].includes(saveStatus.state)) return;
    const onBeforeUnload = (event) => {
      if (!pendingSave.current) return;
      void flush();
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [flush, saveStatus.state]);

  const activate = (record, startWithDraft = false) => {
    saveGeneration.current++;
    pendingSave.current = null;
    savedDocument.current = record.document;
    baseRevision.current = record.revision ?? 0;
    conflictedRef.current = false;
    setLatestDocument(record.document);
    setHasPreview(false);
    setActive({ ...record, startWithDraft, mountSeq: (editorSeq.current += 1) });
    setSaveStatus({ state: "saved", savedAt: record.updatedAt, message: "已保存到本机项目 · 不含未保存切割预览" });
    setPage("editor");
  };
  const switchProject = async (action, isCurrent = () => true) => {
    if (!await flush() || !isCurrent()) return false;
    if (liveApp.current.hasPreview) {
      setPendingSwitch({ action: () => { if (isCurrent()) action(); } });
      return false;
    }
    return action();
  };
  const createProject = () => setNewProjectOpen(true);
  const createDefaultProject = (indexTeeth = newProjectGear, start = {}) => {
    setNewProjectOpen(false);
    switchProject(async () => {
    const record = await projects.create(createWorkbenchDocument(t("未命名切型 {0}", [String(projects.records.length + 1).padStart(2, "0")]), indexTeeth, start));
    if (record) activate(record);
    });
  };
  const openPresetLibrary = () => { presetSession.current++; setNewProjectOpen(false); setPresetLibraryOpen(true); };
  const closePresetLibrary = () => { presetSession.current++; setPresetLibraryOpen(false); };
  const loadPreset = async (rawDocument) => {
    const session = presetSession.current;
    const document = ensureTableFacet(importFacetingJSON(JSON.stringify(rawDocument)));
    assertValidDocumentGeometry(document);
    if (!await flush()) throw new Error(t("原项目保存失败；当前设计保留。"));
    if (!liveApp.current.presetLibraryOpen || session !== presetSession.current) return;
    closePresetLibrary();
    const action = async () => {
      const record = await projects.create(document);
      if (record) activate(record);
    };
    if (liveApp.current.hasPreview) setPendingSwitch({ action });
    else action();
  };
  // "Open in workbench" from the cut gallery: always an independent project, never a replacement.
  const [linkedCut] = useState(takeLinkedCut);
  const [linkedCutError, setLinkedCutError] = useState('');
  const linkedCutStarted = useRef(false);
  const openLinkedCut = async () => {
    setLinkedCutError('');
    setOpeningProject(true);
    try {
      // A first visit still receives its starter projects before this one is added.
      const [document] = await Promise.all([loadGalleryCut(linkedCut, import.meta.env.BASE_URL), projects.refresh()]);
      if (!await flush()) throw new Error('原项目保存失败；当前设计保留。');
      await switchProject(async () => {
        const record = await projects.create(document);
        if (record) activate(record);
      });
    } catch (error) { setLinkedCutError(error.message); }
    finally { setOpeningProject(false); }
  };
  useEffect(() => {
    if (!linkedCut || openingProject || linkedCutStarted.current) return;
    linkedCutStarted.current = true;
    void openLinkedCut();
  }, [linkedCut, openingProject]);
  const importCrystal = (document, { isCurrent } = {}) => {
    setNewProjectOpen(false);
    setCrystalImportOpen(false);
    return switchProject(async () => {
      const record = await projects.create(document, { assertCurrent: () => {
        if (isCurrent && !isCurrent()) throw new DOMException("Import superseded", "AbortError");
      } });
      if (record && (!isCurrent || isCurrent())) activate(record);
      return Boolean(record);
    }, isCurrent);
  };
  const openProject = (id) => {
    if (id === active?.id) { setPage("editor"); return; }
    switchProject(async () => {
      setOpeningProject(true);
      try {
        const record = await projects.read(id);
        if (record) activate(record);
        else await projects.refresh();
      } catch { await projects.refresh(); }
      finally { setOpeningProject(false); }
    });
  };
  const navigate = (nextPage) => {
    flush();
    if (nextPage === "home") projects.refresh();
    setPage(nextPage);
  };
  // The format center reads the committed project and opens results as new projects.
  const openFormats = (intent = null) => {
    setFormatIntent(intent);
    navigate("formats");
  };
  const requestDeleteProject = (record) => setPendingDelete(record);
  const confirmDeleteProject = async () => {
    const record = pendingDelete;
    setPendingDelete(null);
    if (!record || !await projects.remove(record.id)) return;
    if (record.id === liveApp.current.active?.id) {
      // Keep the editor intact on failure; successful deletion invalidates late saves.
      saveGeneration.current++;
      window.clearTimeout(saveTimer.current);
      pendingSave.current = null;
      savedDocument.current = null;
      conflictedRef.current = false;
      setActive(null);
      setLatestDocument(null);
      setHasPreview(false);
      setSaveStatus({ state: "idle", message: "已保存的切割会自动保存到本机项目" });
    }
  };
  const saveAsNewProject = async (suffix = "（副本）") => {
    if (!latestDocument) return;
    const record = await projects.create({ ...latestDocument, name: `${latestDocument.name}${suffix}` });
    if (record) activate(record);
  };
  const reloadLatestVersion = async () => {
    if (!active) return;
    const generation = saveGeneration.current;
    let record;
    setOpeningProject(true);
    try { record = await projects.read(active.id); }
    catch { setSaveStatus({ state: "error", message: "项目尚未保存，请重试或导出 JSON。" }); return; }
    finally { setOpeningProject(false); }
    if (generation !== saveGeneration.current) return;
    if (!record) {
      conflictedRef.current = false;
      setSaveStatus({ state: "error", code: "PROJECT_DELETED", message: "项目已被删除，请将当前设计另存为新项目或导出 JSON。" });
      return;
    }
    activate(record);
  };
  const requestReloadLatest = () => {
    if (pendingSave.current || hasPreview) setConfirmReload(true);
    else reloadLatestVersion();
  };
  const exportCurrent = () => {
    if (!latestDocument) return;
    downloadBlob(new Blob([exportFacetingJSON(latestDocument)], { type: "application/json" }), `${safeFileStem(latestDocument.name)}.json`);
  };
  const prepareLabSource = useCallback(async (fromSource, profile = 'pattern') => {
    const before = liveApp.current;
    if (before.hasPreview) throw new Error(t('请先返回编辑，保存或放弃未保存切割，再开始实验。'));
    if (!await flush()) throw new Error(t('原项目尚未保存，请先重试保存或导出恢复数据。'));
    const now = liveApp.current;
    if (now.page !== 'lab' || now.active?.id !== before.active?.id || now.hasPreview)
      throw new Error(t('保存期间页面或项目已变化，请重新开始实验。'));
    if (!fromSource) return null;
    if (!now.active) throw new Error(t('请先选择来源设计。'));
    const source = await projects.read(now.active.id);
    if (liveApp.current.page !== "lab" || liveApp.current.active?.id !== now.active.id || liveApp.current.hasPreview)
      throw new Error(t("保存期间页面或项目已变化，请重新开始实验。"));
    if (!source || source.revision !== baseRevision.current) throw new Error(t('来源项目已有变化，请返回编辑核对最新版本。'));
    return { projectId: source.id, revision: source.revision, document: readLabDocument(source.document, { profile }).document };
  }, [flush, projects.read]);
  const projectList = projects.records.map((record) => record.id === active?.id && latestDocument
    ? { ...record, document: latestDocument } : record);
  const projectError = projects.error || (projects.unreadableCount ? `${projects.unreadableCount} 份本地设计暂时无法读取，原记录仍保留。` : "");

  liveApp.current = { active, page, hasPreview, pendingDelete, pendingSwitch, confirmReload, helpOpen, isSupportOpen, crystalImportOpen, newProjectOpen, presetLibraryOpen };
  const bridge = useDesignBridge(async (name, args, request) => {
    validateTool(name, args);
    if (name === 'preset_list') {
      const all = await designLibrary.current.list();
      const query = (args.query ?? '').toLocaleLowerCase();
      const found = all.filter(item => item.searchText.includes(query));
      const offset = args.offset ?? 0, limit = args.limit ?? 20;
      return { apiVersion: DESIGN_API_VERSION, total: found.length, offset, presets: found.slice(offset, offset + limit).map(({ id, name, designer, shape, facetCount }) => ({ id, name, designer, shape, facetCount })), stockTemplates: STOCK_PRESETS.map(({ id, name, symmetry }) => ({ id, name, symmetry })) };
    }
    if (name === 'design_read' && !active) return { apiVersion: DESIGN_API_VERSION, projectId: 'none', revision: 'home', locale: getLocale(), canWrite: false, blockedReason: t('请先创建或打开一个设计项目。') };
    if (name === 'project_create') {
      const current = liveApp.current;
      const getStamp = () => { const state = liveApp.current; return JSON.stringify([state.active?.id, state.active?.mountSeq, state.page, state.hasPreview, Boolean(state.pendingSwitch), Boolean(state.pendingDelete), state.confirmReload, state.helpOpen, state.isSupportOpen, state.crystalImportOpen, state.newProjectOpen, state.presetLibraryOpen]); };
      const stamp = getStamp();
      const initialState = designControllerRef.current?.read() ?? { projectId: 'none', revision: 'home' };
      if (args.projectId !== initialState.projectId || args.revision !== initialState.revision) throw designError('STALE_REVISION', '当前项目已变化，请重新读取。');
      if (current.page === 'lab' || current.hasPreview || current.pendingDelete || current.pendingSwitch || current.confirmReload || current.helpOpen || current.isSupportOpen || current.crystalImportOpen || current.newProjectOpen || current.presetLibraryOpen || designControllerRef.current?.read().sessionMode && designControllerRef.current.read().sessionMode !== 'idle') throw designError('WORKSPACE_BUSY', '请先在网页结束当前操作，再创建对话设计项目。');
      const revision = designControllerRef.current?.read().revision;
      const document = await projectDesign(args, designLibrary.current);
      if (stamp !== getStamp() || revision !== designControllerRef.current?.read().revision) throw designError('STALE_REVISION', '载入期间页面或项目已变化，请重试。');
      if (!await flush()) throw designError('SAVE_FAILED', '原项目保存失败；当前设计保留。');
      request.assertLive();
      if (stamp !== getStamp() || revision !== designControllerRef.current?.read().revision) throw designError('STALE_REVISION', '保存期间页面或项目已变化，请重试。');
      const record = await projects.create(document, { assertCurrent: () => {
        request.assertLive();
        if (stamp !== getStamp()) throw designError("STALE_REVISION", "保存期间页面或项目已变化，请重试。");
      } });
      if (!record) throw designError('SAVE_FAILED', '新项目未能保存。');
      flushSync(() => activate(record));
      return designControllerRef.current.read();
    }
    if (!designControllerRef.current) throw designError('NO_PROJECT', '请先创建或打开项目。');
    if (name === 'project_save') {
      designControllerRef.current.assertWrite(args);
      if (!await flush()) throw designError('SAVE_FAILED', '保存失败或冲突，请查看网页反馈。');
      return { projectId: active.id, saved: true, storageRevision: baseRevision.current, note: '保存于本浏览器和端口；跨环境归档请导出 JSON。' };
    }
    return designControllerRef.current.handle(name, args, request);
  });

  return (
    <>
      {projects.creating || openingProject ? <ProjectStorageProgress opening={openingProject} /> : null}
      {linkedCutError ? <div className="project-save-error" role="alert"><p>{t(linkedCutError)}</p><button onClick={openLinkedCut}>{t("重试")}</button><button onClick={() => setLinkedCutError('')}>{t("关闭")}</button></div> : null}
      {saveStatus.state === "saving" ? <div className="project-save-pending" role="status">{t(saveStatus.message)}</div> : null}
      {page === "editor" && projects.error && !["error", "conflict"].includes(saveStatus.state) ? <div className="project-save-error" role="alert"><p>{t(projects.error)}</p><button onClick={exportCurrent}>{t("导出 JSON")}</button><button onClick={() => navigate("home")}>{t("管理本地项目")}</button></div> : null}
      {bridge.enabled ? <div className="design-connection" role="status"><strong>{bridge.status === 'connected' ? t("对话设计已连接") : bridge.status === 'connecting' ? t("正在连接对话设计") : t("对话设计已断开")}</strong><span>{bridge.status === 'connected' ? t("AI 操作当前项目；每个方案均可撤销，手动编辑始终可用。") : t("手动设计、撤销和保存仍然可用。")}</span>{bridge.status !== 'off' ? <button onClick={bridge.disconnect}>{t("断开 AI 连接")}</button> : null}</div> : null}
      {page === "home" ? <HomePage projects={projectList} activeProjectId={active?.id} onOpenProject={openProject} onNewProject={createProject} onDeleteProject={requestDeleteProject} onOpenLab={() => navigate("lab")} onOpenFormats={() => openFormats(null)} onResume={() => setPage("editor")} error={projectError} notice={projects.notice} onRetry={projects.refresh} onOpenHelp={() => setHelpOpen(true)} /> : null}
      {active ? <RenderBoundary key={`${active.id}:${active.mountSeq ?? 0}`} hidden={page !== "editor"} onRetry={() => { setHasPreview(false); setActive(current => ({ ...current, document: latestDocument ?? current.document, startWithDraft: false, mountSeq: ++editorSeq.current })); }} onExport={exportCurrent} onHome={() => navigate("home")}><WorkbenchEditor designControllerRef={designControllerRef} projectId={active.id} initialDocument={active.document} startWithDraft={active.startWithDraft} visible={page === "editor"} interactionPaused={openingProject || projects.creating || Boolean(pendingSwitch) || confirmReload || helpOpen || isSupportOpen || crystalImportOpen || newProjectOpen || presetLibraryOpen} onDocumentChange={receiveDocument} onPreviewChange={setHasPreview} onHome={() => navigate("home")} onLab={() => navigate("lab")} onFormats={openFormats} onNewProject={createProject} onOpenDocument={importCrystal} onImportCrystal={() => { setCrystalReturnToNew(false); setCrystalImportOpen(true); }} projectStatus={saveStatus} /></RenderBoundary> : null}
      {page === "formats" ? <FormatCenterPage document={active ? latestDocument : null} hasPreview={hasPreview} intent={formatIntent} onOpenDocument={importCrystal} onHome={() => navigate("home")} onEditor={() => setPage("editor")} /> : null}
      {page === "lab" ? <LabsPage document={latestDocument} hasPreview={hasPreview} prepareSource={prepareLabSource} peekProject={projects.peek} readProject={projects.read} createProject={projects.create} onReturned={activate} onHome={() => navigate("home")} onEditor={() => setPage("editor")} /> : null}
      {page !== "lab" && saveStatus.state === "error" ? <div className="project-save-error" role="alert"><div><strong>{t("项目尚未保存")}</strong><p>{t(saveStatus.code === "PROJECT_DELETED" ? saveStatus.message : projects.error || saveStatus.message)}</p></div><button onClick={flush}>{t("重试保存")}</button>{saveStatus.code === "PROJECT_DELETED" ? <button onClick={() => saveAsNewProject()}>{t("另存为新项目")}</button> : null}<button onClick={exportCurrent}>{t("导出 JSON")}</button><button onClick={() => navigate("home")}>{t("管理本地项目")}</button></div> : null}
      {page !== "lab" && saveStatus.state === "conflict" ? <div className="project-save-error" role="alert"><div><strong>{t("该项目已在其他窗口被修改")}</strong><p>{t("自动保存已暂停，本地未保存的设计仍保留在内存中。请选择如何处理，不会自动合并或覆盖。")}</p></div><button onClick={requestReloadLatest}>{t("重新载入最新版本")}</button><button onClick={() => saveAsNewProject("（冲突副本）")}>{t("另存为新项目")}</button><button onClick={exportCurrent}>{t("导出 JSON")}</button></div> : null}
      {confirmReload ? <Modal title={t("重新载入最新保存版本")} confirmLabel={t("放弃本地修改并载入")} closeLabel={t("保留本地修改")} destructive onClose={() => setConfirmReload(false)} onConfirm={() => { setConfirmReload(false); reloadLatestVersion(); }}><p>{t("另一窗口保存的版本将替换当前编辑现场；本地未保存的切割与预览会被放弃。如需保留，可先取消并导出 JSON 或另存为新项目。")}</p></Modal> : null}
      {pendingSwitch ? <Modal title={t("切换项目前保留切割预览")} confirmLabel={t("放弃预览并继续")} closeLabel={t("保留当前预览")} destructive onClose={() => setPendingSwitch(null)} onConfirm={() => { const { action } = pendingSwitch; setPendingSwitch(null); action(); }}><p>{t("当前项目还有未保存的切割预览。切换项目会放弃这部分预览；已经保存的图层仍保留在原项目中。")}</p><p>{t("如需继续调整，可保留预览并返回当前项目。")}</p></Modal> : null}
      {pendingDelete ? <Modal title={t("删除本地项目")} confirmLabel={t("确认删除项目")} closeLabel={t("保留项目")} destructive onClose={() => setPendingDelete(null)} onConfirm={confirmDeleteProject}>
        <p>{t("将从此浏览器删除“")}{pendingDelete.document.name}{t("”，此操作不可撤销。其他窗口中打开的同一项目之后无法再保存。")}</p>
        {pendingDelete.id === active?.id
          ? <p>{t("该项目正在编辑中：删除后当前未保存的切割与预览会一并放弃。如需保留，请先取消，回到编辑器从文件菜单导出 JSON。")}</p>
          : <p>{t("如需留存，请先取消，打开项目后从文件菜单导出 JSON 备份。")}</p>}
      </Modal> : null}
      {presetLibraryOpen ? <PresetLibraryDialog library={designLibrary.current} onClose={closePresetLibrary} onLoad={loadPreset} discardingDraft={hasPreview} /> : null}
      {newProjectOpen ? <NewProjectDialog onStartPreset={openPresetLibrary} indexTeeth={newProjectGear} onIndexTeethChange={setNewProjectGear} onClose={() => setNewProjectOpen(false)} onDefault={createDefaultProject} onPreset={importCrystal} onUpload={() => { setNewProjectOpen(false); setCrystalReturnToNew(true); setCrystalImportOpen(true); }} /> : null}
      {crystalImportOpen ? <CrystalImportDialog indexTeeth={newProjectGear} onIndexTeethChange={setNewProjectGear} onBack={crystalReturnToNew ? () => { setCrystalImportOpen(false); setNewProjectOpen(true); } : undefined} onClose={() => setCrystalImportOpen(false)} onImport={document => importCrystal(withDocumentIndexGear(document, newProjectGear))} /> : null}
      {helpOpen ? <HelpCenterDialog onClose={() => setHelpOpen(false)} /> : null}
    </>
  );
}
