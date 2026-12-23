import { useEffect, useRef } from "react";
import { turntableMoment, TURNTABLE_SECONDS } from "../domain/opticsTurntable.js";
import { t } from "../i18n/locale.js";
import { cutStageModel, projectWire } from "./cutStageModel.js";
import { stoneDrag } from "./stoneDrag.js";

const INK = "#2b2723", OVERLAY = "#8f2f12", HALO = "rgba(255, 253, 250, .55)";

function stroke(context, lines, half) {
  context.beginPath();
  for (const [from, to] of lines) {
    context.moveTo(half + from[0] * half, half - from[1] * half);
    context.lineTo(half + to[0] * half, half - to[1] * half);
  }
  context.stroke();
}

/** The facet edges from the film's own camera, in step with the clip or the live
 * stone. `stage.current` holds whichever of them is on screen. */
export function CutWireView({ document: design, shapeKey, proportions, stage, overlay, name }) {
  const canvas = useRef(null), drag = useRef(null);
  useEffect(() => {
    const { pose, wire } = cutStageModel(design, shapeKey, proportions);
    const context = canvas.current.getContext("2d");
    let frame = 0, video = null, request = 0, filmTime = 0, drawn = "";
    // The time of the frame on screen; `currentTime` alone can run a frame ahead of it.
    const watch = (next) => {
      video?.cancelVideoFrameCallback?.(request);
      video = next;
      if (!video) return;
      filmTime = video.currentTime;
      const presented = (_now, { mediaTime }) => { filmTime = mediaTime; request = video.requestVideoFrameCallback(presented); };
      if (video.requestVideoFrameCallback) request = video.requestVideoFrameCallback(presented);
    };
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const { film = null, camera = null } = stage.current;
      if (film !== video) watch(film);
      if (video && !video.requestVideoFrameCallback) filmTime = video.currentTime;
      const view = camera ?? turntableMoment(filmTime / TURNTABLE_SECONDS % 1, pose);
      const size = Math.round(canvas.current.clientWidth * Math.min(2, window.devicePixelRatio || 1));
      const key = `${view.yaw}:${view.elevation}:${view.zoom}:${size}`;
      if (!size || key === drawn) return;
      drawn = key;
      canvas.current.width = canvas.current.height = size;
      const { front, back } = projectWire(wire, view), half = size / 2;
      // Finer lines in a small picture keep dense cuts readable.
      const { clientWidth } = canvas.current, line = size / clientWidth * Math.min(1, .45 + clientWidth / 700);
      context.lineJoin = context.lineCap = "round";
      if (overlay) {
        context.strokeStyle = HALO; context.lineWidth = line * 2.6; stroke(context, front, half);
      } else {
        context.strokeStyle = INK; context.globalAlpha = .16; context.lineWidth = line * .8; stroke(context, back, half);
        context.globalAlpha = 1;
      }
      context.strokeStyle = overlay ? OVERLAY : INK; context.lineWidth = line * 1.1; stroke(context, front, half);
    };
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); watch(null); };
  }, [design, shapeKey, proportions, stage, overlay]);
  return <canvas ref={canvas} className="cut-wire-canvas" role="img" aria-label={t("{0} 的线框，与成品同步转动", [name])} {...(overlay ? {} : stoneDrag(drag, () => stage.current.control?.current))} />;
}
