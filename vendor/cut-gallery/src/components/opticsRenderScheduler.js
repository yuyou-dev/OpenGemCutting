/** Keep one GPU submission in flight and coalesce updates to the latest camera.
 * The polished tracer submits only on input; a sampling renderer may request
 * its next batch from render(). Neither queues GPU work ahead of the fence.
 * onComplete receives the frame-quantized time until a polled fence signaled. */
export function createOpticsRenderScheduler({ gl, render, onError, onComplete, requestFrame = requestAnimationFrame, cancelFrame = cancelAnimationFrame, now = () => performance.now() }) {
  let motionTiming;
  let latest, frame = 0, fence = null, submitted = 0, disposed = false;
  const schedule = () => { if (!frame && !disposed) frame = requestFrame(tick); };
  function tick() {
    frame = 0;
    if (disposed) return;
    if (fence) {
      const status = gl.clientWaitSync(fence, 0, 0);
      if (status === gl.TIMEOUT_EXPIRED) { schedule(); return; }
      gl.deleteSync(fence);
      fence = null;
      if (status === gl.WAIT_FAILED) {
        onError('光学渲染暂时中断，请退出仿真后重试。');
        return;
      }
      const elapsed = now() - submitted;
      onComplete?.(elapsed);
      motionTiming?.(elapsed);
      motionTiming = null;
    }
    if (!latest) return;
    const options = latest;
    latest = null;
    try {
      render(options);
    } catch (error) {
      onError(`光学渲染失败：${error.message}`);
      return;
    }
    fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    motionTiming = options.onMotionTime;
    submitted = now();
    gl.flush();
    // Poll only while newer input is pending; an idle image needs no extra work.
  }
  return {
    draw(options) {
      if (disposed) return;
      latest = { ...options, camera: { ...options.camera } };
      schedule();
    },
    cancel() { motionTiming = null; latest = null; cancelFrame(frame); frame = 0; },
    destroy() {
      disposed = true;
      cancelFrame(frame);
      if (fence) gl.deleteSync(fence);
      latest = null;
      fence = null;
    },
  };
}
