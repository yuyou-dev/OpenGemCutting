/** During movement render fewer pixels with unchanged optics; refine only the
 * latest camera after input settles. The backend still owns GPU backpressure.
 * `stages` lists render scales from motion to complete. A sampling backend
 * skips intermediate scales: each resolution change restarts accumulation. */
export const POLISHED_STAGES = Object.freeze([.45, .7, 1]);
export const SAMPLING_STAGES = Object.freeze([.5, 1]);
/** The symmetric tracer usually sustains full resolution while turning. */
export const STUDIO_PROGRESSION = Object.freeze({ stages: Object.freeze([.8, 1]), motionRange: Object.freeze([.35, 1]) });

export function createProgressiveOpticsRenderer(renderer, { setTimer = setTimeout, clearTimer = clearTimeout, stages = POLISHED_STAGES, motionRange = [.3, .6] } = {}) {
  let timer = null, moving = false, disposed = false, revision = 0;
  // Change the pixel budget only after sustained GPU pressure or headroom.
  // Motion never changes ray settings or the final image.
  let motionScale = stages[0], slow = 0, fast = 0;
  const onMotionTime = ms => {
    if (!moving || disposed) return;
    slow = ms > 45 ? slow + 1 : 0;
    fast = ms < 24 ? fast + 1 : 0;
    if (slow >= 3 || fast >= 8) {
      motionScale = Math.min(motionRange[1], Math.max(motionRange[0], motionScale + (slow ? -.05 : .05)));
      slow = fast = 0;
    }
  };
  const clear = () => { if (timer !== null) clearTimer(timer); timer = null; };
  return {
    draw(options) {
      if (disposed) return;
      clear();
      const current = ++revision;
      const snapshot = { ...options, camera: { ...options.camera },
        onFrame: () => { if (!disposed && current === revision) options.onFrame?.(); } };
      const refine = (stage) => {
        renderer.draw({ ...snapshot, interactive: false, renderScale: stages[stage] });
        if (stage < stages.length - 1) timer = setTimer(() => { timer = null; refine(stage + 1); }, 120);
      };
      if (options.interactive) {
        renderer.draw({ ...snapshot, renderScale: motionScale, onMotionTime });
        timer = setTimer(() => { timer = null; refine(1); }, 120);
      } else if (moving) {
        refine(1);
      } else renderer.draw({ ...snapshot, renderScale: 1 });
      moving = Boolean(options.interactive);
    },
    cancel() { revision++; clear(); moving = false; renderer.cancel?.(); },
    destroy() { disposed = true; clear(); renderer.destroy(); },
  };
}
