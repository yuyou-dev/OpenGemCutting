import { t } from '../i18n/locale.js';
import { useLocale } from '../i18n/react.jsx';
import { getLocale } from '../i18n/locale.js';
import { LanguageSelector } from './LanguageSelector.jsx';
import { APP_VERSION } from "../version.js";
import { RenderBoundary } from "./RenderBoundary.jsx";
import { memo, useMemo, useState } from "react";
import { IconArrowRight, IconArrowsExchange, IconChevronDown, IconChevronUp, IconDiamond, IconDots, IconFlask, IconPlus, IconSearch, IconTrash, IconX } from "@tabler/icons-react";
import { galleryUrl } from "../application/galleryCut.js";
import { evaluateDocument } from "../domain/documentGeometry.js";
import { TechnicalSupportButton } from "./TechnicalSupport.jsx";
import { TechnicalPreview } from "./TechnicalPreview.jsx";
import "./workspace-pages.css";

const dateFormat = () => new Intl.DateTimeFormat(getLocale(), { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });

const ProjectCard = memo(function ProjectCard({ project, active, onOpen, onDelete }) {
  useLocale();
  const solid = useMemo(() => evaluateDocument(project.document), [project.document]);
  return (
    <div className={`project-card${active ? " is-current" : ""}`}>
      <button type="button" className="project-card-open" onClick={() => onOpen(project.id)} aria-label={t("打开项目 {0}", [project.document.name])}>
        <div className="project-card-drawing">
          <TechnicalPreview solid={solid} view="isometric" className="project-card-preview" label={t("{0}的轴测预览", [project.document.name])} />
          <span className="project-card-view">45° / AXON</span>
          {project.id.startsWith("starter-") && <span className="project-card-starter">{t("预制")}</span>}
          {active && <span className="project-card-current">{t("当前项目")}</span>}
        </div>
        <div className="project-card-caption">
          <strong title={project.document.name}>{project.document.name}</strong>
          <IconArrowRight size={16} stroke={1.6} aria-hidden="true" />
          <span>{t("更新于")} <time dateTime={new Date(project.updatedAt).toISOString()}>{t(dateFormat().format(new Date(project.updatedAt)))}</time></span>
        </div>
      </button>
      <button type="button" className="project-card-delete" onClick={() => onDelete(project)} aria-label={t("删除项目 {0}", [project.document.name])} title={t("删除此项目")}>
        <IconTrash size={15} stroke={1.6} aria-hidden="true" />
      </button>
    </div>
  );
});

export function HomePage({ projects, activeProjectId, onOpenProject, onNewProject, onDeleteProject, onOpenLab, onOpenFormats, onResume, error, notice, onRetry, onOpenHelp }) {
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const matchingProjects = projects.filter((project) => words.every((word) => project.document.name.toLocaleLowerCase().includes(word)));
  const visibleProjects = showAll || words.length ? matchingProjects : matchingProjects.slice(0, 3);
  const activeProject = projects.find((project) => project.id === activeProjectId);
  return (
    <main className="workspace-home">
      <header className="home-topbar">
        <span className="workspace-product-mark">SUVA <span>／</span> FACET 96</span>
        <div className="home-topbar-actions">
          <span className="home-local-label">{t("此浏览器的项目")} <b>{projects.length}</b></span>
          <LanguageSelector /><TechnicalSupportButton />
          <details data-floating-menu className="workspace-page-tools">
            <summary aria-label={t("更多工具")}><IconDots size={18} stroke={1.6} /></summary>
            <div className="workspace-page-tools-menu"><button type="button" onClick={(event) => { event.currentTarget.closest("details").open = false; onOpenHelp(); }}>{t("帮助中心")}</button></div>
          </details>
        </div>
      </header>

      <section className="home-introduction" aria-labelledby="home-title">
        <img className="home-brand-logo" src={`${import.meta.env.BASE_URL}brand/logo-header.webp`} alt={t("苏哇品牌标志")} />
        <div className="home-title-line"><h1 id="home-title">{t("切磨工作台")}</h1><span>{APP_VERSION}</span></div>
        <p>{t("从一个切型，开始下一次设计。")}</p>
        <div className="home-search">
          <IconSearch size={19} stroke={1.5} aria-hidden="true" />
          <input type="search" aria-label={t("搜索项目")} placeholder={t("搜索项目名称")} value={query} onChange={(event) => setQuery(event.target.value)} />
          {query && <button type="button" aria-label={t("清除项目搜索")} onClick={() => setQuery("")}><IconX size={16} stroke={1.6} /></button>}
        </div>
      </section>

      <section className="home-projects" aria-labelledby="home-projects-title">
        <div className="home-projects-heading">
          <div className="home-projects-label"><h2 id="home-projects-title">{t("我的项目")}</h2><span>{words.length ? `${matchingProjects.length} / ${projects.length}` : projects.length}</span></div>
          <div className="home-projects-actions">
            <a className="workspace-page-button" href={galleryUrl(import.meta.env.BASE_URL)}><IconDiamond size={16} stroke={1.6} />{t("琢型图库")}</a>
            <button type="button" className="workspace-page-button" onClick={onOpenFormats}><IconArrowsExchange size={16} stroke={1.6} />{t("格式中心")}</button>
            <button type="button" className="workspace-page-button" onClick={onOpenLab}><IconFlask size={16} stroke={1.6} />{t("实验室")}</button>
            {activeProject && <button type="button" className="workspace-page-button home-resume" onClick={onResume}>{t("继续当前设计")}<IconArrowRight size={15} stroke={1.6} /></button>}
            {projects.length > 3 && !words.length && <button type="button" className="workspace-page-button home-show-all" aria-expanded={showAll} aria-controls="home-project-list" onClick={() => setShowAll((value) => !value)}>{showAll ? t("收起") : t("全部")}{showAll ? <IconChevronUp size={15} /> : <IconChevronDown size={15} />}</button>}
          </div>
        </div>
        {notice && <p className="workspace-storage-notice" role="status">{t(notice)}</p>}
        {error && <div className="workspace-page-error" role="alert"><span>{t(error)}</span><button type="button" onClick={onRetry}>{t("重试")}</button></div>}
        <div id="home-project-list" className="home-project-grid" style={{ "--project-columns": Math.max(1, Math.min(3, visibleProjects.length)) }}>
          <button type="button" className="home-create-card" onClick={onNewProject}>
            <span className="home-create-icon"><IconPlus size={26} stroke={1.6} aria-hidden="true" /></span>
            <strong>{t("新建项目")}</strong>
            <span>{t("从新的切型开始")}</span>
          </button>
            {visibleProjects.map((project) => <RenderBoundary key={project.id} fallback={<div className="project-card render-recovery"><h3>{project.document.name}</h3><p>{t("预览暂不可用，设计仍保留。")}</p><button onClick={() => onOpenProject(project.id)}>{t("打开设计")}</button></div>}><ProjectCard project={project} active={project.id === activeProjectId} onOpen={onOpenProject} onDelete={onDeleteProject} /></RenderBoundary>)}
            {matchingProjects.length === 0 && <div className="home-empty">
              <h3>{words.length ? t("没有找到匹配的项目") : t("开始你的下一个切型")}</h3>
              <p>{words.length ? t("试试其他名称，或清除搜索查看全部项目。") : t("点击左侧新建项目，开始新的设计。")}</p>
              {words.length > 0 && <button type="button" className="workspace-page-button" onClick={() => setQuery("")}>{t("清除搜索")}</button>}
            </div>}
        </div>
        <div className="home-support-note"><span>SUVA · 地质大学博士说AI · 苏哇科技</span><span>{t("遇到问题或有想法？欢迎帮助我们改进工作台。")}</span><TechnicalSupportButton section="feedback" label="反馈与技术支持" /></div>
        <p className="home-storage-note">{t("项目保存在此浏览器。重要设计请在文件菜单中导出 JSON 留存。")}</p>
      </section>
    </main>
  );
}
