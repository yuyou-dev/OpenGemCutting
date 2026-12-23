import { useEffect, useMemo, useRef, useState } from "react";
import { resolveOpticsSettings } from "../domain/optics.js";
import { studioLightFrame, turntableMoment, TURNTABLE_SECONDS } from "../domain/opticsTurntable.js";
import { t } from "../i18n/locale.js";
import { cutStageModel } from "./cutStageModel.js";
import { createProgressiveOpticsRenderer, STUDIO_PROGRESSION } from "./opticsProgressiveRenderer.js";
import { createStudioOpticsRenderer, loadStudioMap, orbitLight } from "./opticsStudioRenderer.js";
import { stoneDrag } from "./stoneDrag.js";

const FULL_TURN = 2 * Math.PI, LOWEST = -10 * Math.PI / 180, STEP = Math.PI / 36;
const spinOf = (camera, start) => (((-camera.yaw - start) % FULL_TURN) + FULL_TURN) % FULL_TURN;

/** The film's stage, live: it turns by itself until the visitor takes the stone.
 * Vertical swipes on a phone keep scrolling the page. The line drawing beside it
 * follows `stage.current.camera` and turns the stone through `stage.current.control`. */
export function CutLiveView({ document: design, shapeKey, material, proportions, stage, name, onFailure }) {
  const canvas = useRef(null), renderer = useRef(null), draw = useRef(() => {});
  const motion = useRef({ auto: true, time: 0, camera: null });
  const [ready, setReady] = useState(false);
  const failure = useRef(onFailure);
  failure.current = onFailure;

  const { geometry, pose } = useMemo(() => {
    try { return cutStageModel(design, shapeKey, proportions); } catch { return {}; }
  }, [design, shapeKey, proportions]);
  const settings = useMemo(() => resolveOpticsSettings({ material: material.settings,
    view: { environment: "atelier", background: "warm", exposure: 0, environmentRotation: 0 } }), [material]);

  draw.current = (interactive) => {
    const { auto, time, camera } = motion.current;
    if (!geometry || !renderer.current || !canvas.current?.clientWidth) return;
    const moment = turntableMoment(time, pose), view = auto ? moment : { ...moment, ...camera, lightFrame: studioLightFrame(-camera.yaw) };
    stage.current.camera = { yaw: view.yaw, elevation: view.elevation, zoom: view.zoom };
    renderer.current.draw({ geometry, settings, interactive, focusOffset: 0,
      camera: { yaw: view.yaw, elevation: view.elevation, zoom: view.zoom, panX: 0, panY: 0 },
      lightFrame: view.lightFrame, orbit: orbitLight(view.light), onFrame: () => setReady(true) });
  };

  useEffect(() => {
    let active = true, frame = 0, last = 0;
    const fail = () => { if (active) failure.current(); };
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!geometry) { fail(); return undefined; }
    const tick = (now) => {
      frame = requestAnimationFrame(tick);
      const state = motion.current, elapsed = last ? Math.min(100, now - last) : 0;
      last = now;
      if (!state.auto || reduced.matches || document.hidden) return;
      state.time = (state.time + elapsed / 1000 / TURNTABLE_SECONDS) % 1;
      draw.current(true);
    };
    const observer = new ResizeObserver(() => draw.current(false));
    loadStudioMap().then((map) => {
      if (!active) return;
      const backend = createStudioOpticsRenderer(canvas.current, (message) => { if (message) fail(); }, map);
      if (!backend) { fail(); return; }
      renderer.current = createProgressiveOpticsRenderer(backend, STUDIO_PROGRESSION);
      observer.observe(canvas.current);
      frame = requestAnimationFrame(tick);
    }).catch(fail);
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      observer.disconnect();
      renderer.current?.destroy();
      renderer.current = null;
    };
  }, [Boolean(geometry)]);
  // The same angle stays on screen while the proportions change, so they can be compared.
  useEffect(() => { draw.current(false); }, [geometry, settings]);

  const take = () => {
    const state = motion.current;
    if (!state.auto) return state.camera;
    const { yaw, elevation } = turntableMoment(state.time, pose);
    return Object.assign(state, { auto: false, camera: { yaw, elevation } }).camera;
  };
  const turn = (yaw, elevation) => {
    const camera = take();
    camera.yaw -= yaw;
    camera.elevation = Math.min(Math.PI / 2, Math.max(LOWEST, camera.elevation + elevation));
  };
  const resume = () => {
    const state = motion.current;
    if (state.camera) state.time = spinOf(state.camera, pose.start) / FULL_TURN;
    state.auto = true;
    draw.current(false);
  };
  const drag = useRef(null), control = useRef(null);
  control.current = { take, resume, turn: (...move) => { turn(...move); draw.current(true); }, settle: () => draw.current(false) };
  useEffect(() => {
    stage.current.control = control;
    return () => { stage.current.control = stage.current.camera = null; };
  }, [stage]);
  return (
    <>
      <canvas ref={canvas} className="cut-live-canvas" data-ready={ready} tabIndex={0} role="application"
        aria-label={t("{0} 的成品，拖动旋转，双击继续自动展示", [name])}
        {...stoneDrag(drag, () => control.current)}
        onKeyDown={(event) => {
          const move = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[event.key];
          if (!move) return;
          event.preventDefault();
          turn(...move);
          draw.current(true);
          draw.current(false);
        }} />
      {ready ? null : <span className="cut-stage-status" role="status">{t("正在打光…")}</span>}
    </>
  );
}
