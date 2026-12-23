import { lazy, Suspense, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { IconArrowLeft, IconArrowRight, IconLink, IconSearch, IconX } from "@tabler/icons-react";
import { GALLERY_DEFAULTS, GALLERY_VIEWS, galleryUrl, readCutFilms, readGallerySearch, readProportions, topDrawingPlacement, workbenchCutUrl } from "../application/cutGallery.js";
import { countPresetFilters, filterPresetCatalog, PRESET_FACET_RANGES, PRESET_RATIO_RANGES, presetDesignerKey } from "../domain/presetLibrary.js";
import { MATERIAL_BASIS_LABELS } from "../domain/presetMaterial.js";
import { t } from "../i18n/locale.js";
import { useLocale } from "../i18n/react.jsx";
import { LanguageSelector } from "./LanguageSelector.jsx";
import { RIGHTS_LABELS, VIEW_LABELS } from "./presetLabels.js";
import { TechnicalSupportButton } from "./TechnicalSupport.jsx";

const CutLiveView = lazy(() => import("./CutLiveView.jsx").then((module) => ({ default: module.CutLiveView })));
const CutWireView = lazy(() => import("./CutWireView.jsx").then((module) => ({ default: module.CutWireView })));
const PAGE_SIZE = 60;
const BASE = import.meta.env.BASE_URL;
const VIEW_NAMES = { compare: "成品与线框", finished: "成品", ...VIEW_LABELS };
const calmMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Plain clicks stay on the page; modified clicks keep the browser's own new-tab behaviour. */
function GalleryLink({ state, onNavigate, children, ...props }) {
  return <a {...props} href={galleryUrl(BASE, state)} onClick={(event) => {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onNavigate(state);
  }}>{children}</a>;
}

function useGalleryState() {
  const [state, setState] = useState(() => readGallerySearch(window.location.search));
  useEffect(() => {
    const restore = () => setState(readGallerySearch(window.location.search));
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  const navigate = (next, { replace = false } = {}) => {
    window.history[replace ? "replaceState" : "pushState"](null, "", galleryUrl(BASE, next));
    setState(next);
  };
  return [state, navigate];
}

/** The top drawing, turned and sized like the finished picture so the facets line up by eye. */
function TopDrawing({ preset }) {
  const { rotate, scale } = topDrawingPlacement(preset);
  return <img className="cut-line-drawing" src={preset.previews.top} loading="lazy" alt={`${preset.name} ${t(VIEW_LABELS.top)}`} style={{ transform: `rotate(${rotate}deg) scale(${scale.toFixed(3)})` }} />;
}

function CutCard({ preset, film, state, onNavigate }) {
  const [playing, setPlaying] = useState(false);
  const { view } = state, compare = view === "compare", finished = (compare || view === "finished") && film;
  // Hover plays with a mouse only; a phone never downloads clips from the list.
  const play = (event) => { if (finished && event.pointerType === "mouse" && !calmMotion()) setPlaying(true); };
  return (
    <GalleryLink className="cut-card" state={{ ...state, cut: preset.id }} onNavigate={onNavigate}>
      <span className={`cut-card-pictures${compare ? " is-compared" : ""}`} onPointerEnter={play} onPointerLeave={() => setPlaying(false)}>
        {finished || compare ? <span className={`cut-card-picture${finished ? " is-finished" : ""}`}>
          <img src={finished ? film.poster : preset.previews.isometric} loading="lazy" alt={`${preset.name} ${t(finished ? VIEW_NAMES.finished : VIEW_LABELS.isometric)}`} />
          {finished && playing && film.video ? <video src={film.video} autoPlay muted loop playsInline aria-hidden="true" /> : null}
        </span> : null}
        {finished && !compare ? null : <span className="cut-card-picture">
          {view === "isometric" ? <img src={preset.previews.isometric} loading="lazy" alt={`${preset.name} ${t(VIEW_LABELS.isometric)}`} /> : <TopDrawing preset={preset} />}
        </span>}
      </span>
      <strong title={preset.name}>{preset.name}</strong>
      <small>{t(preset.shape)} · {t("{0} 面", [preset.facetCount])} · L/W {preset.lengthToWidth.toFixed(2)}</small>
    </GalleryLink>
  );
}

const STAGE_LAYOUTS = [["compare", "并排对照"], ["overlay", "线框叠加"], ["finished", "只看成品"]];

/** The finished stone, the author's clip or the same stage rendered live, with
 * its facet edges turning in step so it is clear which cut is shown. */
function CutStage({ preset, film, library, optimized, suggestion }) {
  const [live, setLive] = useState(!film?.video);
  const [layout, setLayout] = useState("compare");
  const [filmFailed, setFilmFailed] = useState(false);
  const [design, setDesign] = useState(null);
  const [failed, setFailed] = useState(false);
  const [unreadable, setUnreadable] = useState(false);
  // What the line drawing follows: the playing clip, or the live view's camera.
  const stage = useRef({ film: null, camera: null, control: null });
  const clip = film?.video && !filmFailed, showLive = live || optimized || !clip;
  const waiting = <>{film?.poster ? <img src={film.poster} alt="" /> : null}<span className="cut-stage-status" role="status">{t("正在打光…")}</span></>;
  useEffect(() => {
    const request = new AbortController();
    library.load(preset, { signal: request.signal }).then(setDesign, () => { if (!request.signal.aborted) { setFailed(true); setUnreadable(true); } });
    return () => request.abort();
  }, [library, preset]);
  const proportions = optimized ? suggestion : null;
  const wire = (overlay) => design ? <Suspense fallback={null}><CutWireView document={design} shapeKey={preset.shapeKey} proportions={proportions} stage={stage} overlay={overlay} name={preset.name} /></Suspense> : null;
  return (
    <figure className="cut-stage" data-layout={layout}>
      <div className="cut-stage-pictures">
        <div className="cut-stage-picture">
          {showLive ? failed
            ? <><img src={film?.poster ?? preset.previews.isometric} alt={preset.name} /><span className="cut-stage-status" role="status">{t("这台设备无法实时渲染，已显示静态图片。")}</span></>
            : design ? <Suspense fallback={waiting}>
                <CutLiveView document={design} shapeKey={preset.shapeKey} material={preset.material} proportions={proportions} stage={stage} name={preset.name} onFailure={() => setFailed(true)} />
              </Suspense> : waiting
            : <video ref={(video) => { stage.current.film = video; }} src={film.video} poster={film.poster} autoPlay={!calmMotion()} controls={calmMotion()} muted loop playsInline aria-label={t("{0} 的成品视频", [preset.name])} onError={() => setFilmFailed(true)} />}
          {layout === "overlay" ? wire(true) : null}
        </div>
        {layout === "compare" ? <div className="cut-stage-picture is-wire">{unreadable ? <TopDrawing preset={preset} /> : wire(false)}</div> : null}
      </div>
      <figcaption>
        <div className="cut-view-switch" role="group" aria-label={t("线框显示")}>
          {STAGE_LAYOUTS.map(([id, label]) => <button type="button" key={id} aria-pressed={layout === id} onClick={() => setLayout(id)}>{t(label)}</button>)}
        </div>
        {clip ? <div className="cut-view-switch" role="group" aria-label={t("展示方式")}>
          <button type="button" aria-pressed={!showLive} disabled={optimized} onClick={() => setLive(false)}>{t("视频")}</button>
          <button type="button" aria-pressed={showLive} onClick={() => setLive(true)}>{t("自己转动")}</button>
        </div> : null}
        <span>{t(showLive && !failed ? "拖动旋转，双击继续自动展示" : "成品模拟，非实物拍摄")}</span>
      </figcaption>
    </figure>
  );
}

const percent = (value) => `${Math.round(value * 100)}%`;
const COMPARISON = [
  ["冠部主角", (item) => `${item.angles.crown.toFixed(1)}°`],
  ["亭部主角", (item) => `${item.angles.pavilion.toFixed(1)}°`],
  ["总深", (item) => percent(item.depth)],
  ["回光", (item) => percent(item.readings.return)],
  ["倾斜时回光", (item) => percent(item.readings.tilt)],
  ["漏光", (item) => percent(item.readings.leakage)],
  ["火彩", (item) => item.readings.fire.toFixed(1)],
  ["明暗对比", (item) => item.readings.contrast.toFixed(2)],
];

function CutProportions({ proportion, material, optimized, onChange }) {
  const { suggestion } = proportion;
  const columns = [{ ...proportion, readings: proportion.before }, ...(suggestion ? [{ ...suggestion, readings: suggestion.after }] : [])];
  return (
    <section className="cut-proportions">
      <header>
        <h2>{t("比例")}</h2>
        {suggestion ? <div className="cut-view-switch" role="group" aria-label={t("比例版本")}>
          {[[false, "原设计"], [true, "优化比例"]].map(([value, label]) => <button type="button" key={label} aria-pressed={optimized === value} onClick={() => onChange(value)}>{t(label)}</button>)}
        </div> : null}
      </header>
      <table>
        {suggestion ? <thead><tr><th scope="col"><span className="visually-hidden">{t("项目")}</span></th><th scope="col">{t("原设计")}</th><th scope="col">{t("优化比例")}</th></tr></thead> : null}
        <tbody>{COMPARISON.map(([label, read]) => <tr key={label}><th scope="row">{t(label)}</th>{columns.map((column, index) => <td key={index} data-current={!suggestion || optimized === (index === 1)}>{read(column)}</td>)}</tr>)}</tbody>
      </table>
      <p>{suggestion
        ? t("由本站按{0}试算，只改变冠部和亭部的高低，外形、分度和刻面数不变；非作者原设计。", [t(material.label)])
        : t("按{0}试算，没有找到明显更好的比例，建议保持原设计。", [t(material.label)])} {t("读数为同一灯光下的模拟比较，不代表实际切磨效果。")}</p>
    </section>
  );
}

function CutDetail({ preset, film, proportion, library, state, previous, next, onNavigate }) {
  const heading = useRef(null);
  const [copied, setCopied] = useState("");
  const [optimized, setOptimized] = useState(false);
  const { material } = preset;
  useEffect(() => { setCopied(""); heading.current.focus({ preventScroll: true }); }, [preset]);
  // A shared cut link leaves the sender's filters out.
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(new URL(galleryUrl(BASE, { cut: preset.id }), window.location.href).href);
      setCopied("链接已复制");
    } catch { setCopied("无法自动复制，请从地址栏复制链接。"); }
  };
  const step = (target, children) => target
    ? <GalleryLink className="workspace-page-button" state={{ ...state, cut: target.id }} onNavigate={(value) => onNavigate(value, { replace: true })}>{children}</GalleryLink>
    : null;
  return (
    <article className="cut-detail">
      <nav className="cut-detail-navigation" aria-label={t("琢型导航")}>
        <GalleryLink className="workspace-page-button" state={{ ...state, cut: "" }} onNavigate={onNavigate}><IconArrowLeft size={15} />{t("返回图库")}</GalleryLink>
        <span />
        {step(previous, <><IconArrowLeft size={15} />{t("上一个")}</>)}
        {step(next, <>{t("下一个")}<IconArrowRight size={15} /></>)}
      </nav>
      <div className="cut-detail-hero">
        <div className="cut-detail-visuals">
          <CutStage preset={preset} film={film} library={library} optimized={optimized} suggestion={proportion?.suggestion} />
          <div className="cut-detail-views">
            {Object.entries(VIEW_LABELS).map(([view, label]) => <figure key={view}><img src={preset.previews[view]} loading="lazy" alt={`${preset.name} ${t(label)}`} /><figcaption>{t(label)}{optimized ? ` · ${t("原设计")}` : ""}</figcaption></figure>)}
          </div>
        </div>
        <div className="cut-detail-summary">
          <header className="cut-detail-heading">
            <h1 ref={heading} tabIndex={-1}>{preset.name}</h1>
            <p>{t(preset.shape)} · {t(preset.designer || t("设计者未署名"))}</p>
          </header>
          <div className="cut-detail-actions">
            <a className="workspace-page-button cut-open" href={workbenchCutUrl(BASE, preset.id, { optimized })}>{t(optimized ? "在工作台打开优化版" : "在工作台打开")}<IconArrowRight size={15} /></a>
            <button type="button" className="workspace-page-button" onClick={copyLink}><IconLink size={15} />{t("复制链接")}</button>
            <span role="status">{t(copied)}</span>
          </div>
          <dl className="cut-detail-specs">
            <div><dt>{t("刻面")}</dt><dd>{preset.facetCount}</dd></div>
            <div><dt>{t("层数")}</dt><dd>{preset.tierCount}</dd></div>
            <div><dt>{t("分度盘")}</dt><dd>{t("{0} 齿", [Math.abs(preset.sourceGear)])}</dd></div>
            <div><dt>{t("图纸折射率")}</dt><dd>{preset.refractiveIndex}</dd></div>
            <div><dt>{t("长宽比 L/W")}</dt><dd>{preset.lengthToWidth.toFixed(3)}</dd></div>
            <div><dt>{t("高宽比 H/W")}</dt><dd>{preset.heightToWidth.toFixed(3)}</dd></div>
          </dl>
          <section className="cut-material">
            <i style={{ background: material.settings.bodyColor }} aria-hidden="true" />
            <div><h2>{t("展示材质")} · {t(material.label)}</h2>
              <p>{t(MATERIAL_BASIS_LABELS[material.basis])}{material.colorAssumed ? ` · ${t("颜色为示意")}` : ""}</p>
              {material.quote ? <q lang="en">{material.quote}</q> : null}</div>
          </section>
          {proportion ? <CutProportions proportion={proportion} material={material} optimized={optimized} onChange={setOptimized} /> : null}
        </div>
      </div>
      <div className="cut-detail-body">
        <section className="cut-detail-source">
          <h2>{t("作者与来源")}</h2>
          <p>{preset.designer ? <GalleryLink state={{ ...GALLERY_DEFAULTS, designer: presetDesignerKey(preset) }} onNavigate={onNavigate}>{t("查看 {0} 的全部琢型", [preset.designer])}</GalleryLink> : t("设计者未署名")}</p>
          <p>{t(preset.sourceReference || "FacetDiagrams.org")} · <a href={preset.sourcePageUrl} target="_blank" rel="noreferrer">{t("查看来源页面")}</a></p>
          {preset.rights ? <><h2>{t("授权状态")}</h2><p>{t(RIGHTS_LABELS[preset.rights.status])}</p>{preset.rights.statement ? <q lang="en">{preset.rights.statement}</q> : null}</> : null}
          <p className="cut-detail-note">{t("在工作台打开会新建一个独立项目，已有项目保持不变。")}</p>
        </section>
      </div>
    </article>
  );
}

/** `dataBase` holds the `presets/` folder; an edition may publish its own beside the page. */
export function CutGalleryPage({ library, dataBase = BASE }) {
  const locale = useLocale();
  const [state, navigate] = useGalleryState();
  const [presets, setPresets] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [films, setFilms] = useState(null);
  const [proportions, setProportions] = useState({});
  const listScroll = useRef(0);
  const query = useDeferredValue(state.query);

  useEffect(() => {
    let active = true;
    setError("");
    // Clips and readings are extras: the drawings stay usable without either.
    readCutFilms(dataBase).then((find) => { if (active) setFilms(() => find); });
    readProportions(dataBase).then((items) => { if (active) setProportions(items); }, () => {});
    library.list().then((items) => { if (active) setPresets(items); }, (reason) => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, [library, dataBase, attempt]);

  const { shape, facets, ratio, gear, designer } = state;
  const filters = useMemo(() => ({ query, shape, facets, ratio, gear, designer }), [query, shape, facets, ratio, gear, designer]);
  const matches = useMemo(() => filterPresetCatalog(presets ?? [], filters), [presets, filters]);
  const counts = useMemo(() => countPresetFilters(presets ?? [], filters), [presets, filters]);
  const options = useMemo(() => {
    const unique = (entries) => [...new Map(entries).entries()];
    const items = presets ?? [];
    const translated = (ranges) => ranges.map(({ id, label }) => [id, t(label)]);
    return {
      shape: unique(items.map((preset) => [preset.shapeKey, t(preset.shape)])).sort((a, b) => a[1].localeCompare(b[1], locale)),
      facets: translated(PRESET_FACET_RANGES),
      ratio: translated(PRESET_RATIO_RANGES),
      gear: unique(items.map((preset) => [String(Math.abs(preset.sourceGear)), t("{0} 齿", [Math.abs(preset.sourceGear)])])).sort((a, b) => a[0] - b[0]),
      designer: unique(items.map((preset) => [presetDesignerKey(preset), presetDesignerKey(preset)])).sort((a, b) => a[1].localeCompare(b[1], "en")),
    };
  }, [presets, locale]);

  const ready = presets && films;
  const selected = state.cut ? presets?.find((preset) => preset.id === state.cut) : null;
  const position = selected ? matches.indexOf(selected) : -1;
  const pageCount = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const page = Math.min(state.page, pageCount);
  const start = (page - 1) * PAGE_SIZE;
  const hasFilters = Object.keys(filters).some((key) => state[key] !== GALLERY_DEFAULTS[key]);
  const change = (patch, choice) => navigate({ ...state, page: 1, ...patch }, choice);

  useEffect(() => {
    document.title = `${selected ? `${selected.name} · ` : ""}${t("琢型图库")} · Facet 96`;
  }, [selected, locale]);
  // The list stays mounted behind a cut, so returning lands on the same row.
  useLayoutEffect(() => {
    window.history.scrollRestoration = "manual";
    if (!state.cut) { window.scrollTo(0, listScroll.current); return; }
    window.scrollTo(0, 0);
  }, [state.cut]);
  const openPage = (next, choice) => {
    if (!state.cut && next.cut) listScroll.current = window.scrollY;
    else if (!next.cut && !state.cut) window.scrollTo(0, 0);
    if (state.cut && !next.cut && next.designer !== state.designer) listScroll.current = 0;
    navigate(next, choice);
  };

  const select = (key, label, all) => (
    <label className="cut-filter"><span>{label}</span>
      <select value={state[key]} onChange={(event) => change({ [key]: event.target.value })}>
        <option value="all">{all}</option>
        {options[key].filter(([id]) => counts[key][id] || id === state[key]).map(([id, text]) => <option value={id} key={id}>{text} · {counts[key][id] ?? 0}</option>)}
      </select>
    </label>
  );

  return (
    <main className="cut-gallery manager-page">
      <header className="home-topbar">
        <div className="home-product-identity"><img src={`${BASE}brand/logo-header.webp`} alt={t("苏哇品牌标志")} /><span className="workspace-product-mark">SUVA <span>／</span> FACET 96</span></div>
        <a className="workspace-page-button cut-workbench-link" href={BASE}>{t("切磨工作台")}</a>
        <div className="home-topbar-actions"><LanguageSelector /><TechnicalSupportButton /></div>
      </header>

      {error ? <div className="cut-gallery-state" role="alert"><p>{t(error)}</p><button type="button" className="workspace-page-button" onClick={() => setAttempt((value) => value + 1)}>{t("重试")}</button></div> : null}
      {!ready && !error ? <div className="cut-gallery-state" role="status">{t("正在读取琢型图库…")}</div> : null}
      {ready && state.cut && !selected ? <div className="cut-gallery-state"><p>{t("没有找到这个琢型，链接可能已失效。")}</p><GalleryLink className="workspace-page-button" state={{ ...state, cut: "" }} onNavigate={openPage}>{t("返回图库")}</GalleryLink></div> : null}
      {ready && selected ? <CutDetail key={selected.id} preset={selected} film={films(selected.id)} proportion={proportions[selected.id]} library={library} state={state} previous={matches[position - 1]} next={position < 0 ? undefined : matches[position + 1]} onNavigate={openPage} /> : null}

      {ready ? <section className="cut-browser" hidden={Boolean(state.cut)}>
        <div className="cut-browser-heading">
          <div><h1>{t("琢型图库")}</h1><p>{t("左边是磨成之后的样子，右边是同一颗的刻面线框。选定后到工作台继续设计。")}</p></div>
          <div className="home-search">
            <IconSearch size={17} stroke={1.5} aria-hidden="true" />
            <input type="search" value={state.query} onChange={(event) => change({ query: event.target.value }, { replace: true })} placeholder={t("搜索名称、作者或来源，可组合关键词")} aria-label={t("搜索琢型")} />
            {state.query ? <button type="button" aria-label={t("清除搜索")} onClick={() => change({ query: "" }, { replace: true })}><IconX size={15} /></button> : null}
          </div>
        </div>
        <div className="cut-filters">
          {select("shape", t("外形"), t("全部外形"))}
          {select("facets", t("刻面"), t("全部面数"))}
          {select("ratio", t("长宽比 L/W"), t("全部比例"))}
          {select("gear", t("分度盘"), t("全部分度盘"))}
          {select("designer", t("作者"), t("全部作者"))}
        </div>
        <div className="cut-results">
          <span aria-live="polite">{t("找到")} <strong>{matches.length}</strong> / {presets.length} {t("个琢型")}</span>
          {hasFilters ? <button type="button" className="workspace-page-button" onClick={() => navigate({ ...GALLERY_DEFAULTS, view: state.view })}>{t("清除筛选")}</button> : null}
          <div className="cut-view-switch" role="group" aria-label={t("图片视角")}>
            {GALLERY_VIEWS.map((view) => <button type="button" key={view} aria-pressed={state.view === view} onClick={() => navigate({ ...state, view }, { replace: true })}>{t(VIEW_NAMES[view])}</button>)}
          </div>
        </div>
        {matches.length ? <div className="cut-grid" data-view={state.view}>{matches.slice(start, start + PAGE_SIZE).map((preset) => <CutCard key={preset.id} preset={preset} film={films(preset.id)} state={state} onNavigate={openPage} />)}</div>
          : <div className="cut-gallery-state"><p>{t("没有符合当前条件的琢型。")}</p></div>}
        {matches.length > PAGE_SIZE ? <nav className="cut-pagination" aria-label={t("琢型列表分页")}>
          {page > 1 ? <GalleryLink className="workspace-page-button" state={{ ...state, page: page - 1 }} onNavigate={openPage}><IconArrowLeft size={15} />{t("上一页")}</GalleryLink> : null}
          <span>{page} / {pageCount}</span>
          {page < pageCount ? <GalleryLink className="workspace-page-button" state={{ ...state, page: page + 1 }} onNavigate={openPage}>{t("下一页")}<IconArrowRight size={15} /></GalleryLink> : null}
        </nav> : null}
      </section> : null}
    </main>
  );
}
