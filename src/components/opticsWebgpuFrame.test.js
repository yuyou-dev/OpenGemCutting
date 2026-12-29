import test from 'node:test';
import assert from 'node:assert/strict';
import { submitOpticsFrame } from './opticsWebgpuFrame.js';
import { createWebgpuOpticsScheduler } from './opticsWebgpuScheduler.js';

function frame(t, { skipDraw = false, mapError = false } = {}) {
  const previous = globalThis.GPUMapMode;
  globalThis.GPUMapMode = { READ: 1 };
  t.after(() => {
    if (previous) globalThis.GPUMapMode = previous;
    else delete globalThis.GPUMapMode;
  });
  const events = [];
  const texture = { createView: () => ({}) };
  const bytes = new Uint8Array(4);
  const buffer = {
    async mapAsync() {
      events.push('map');
      if (mapError) throw new Error('device lost');
    },
    getMappedRange: () => bytes.buffer,
  };
  const encoder = {
    beginRenderPass({ colorAttachments: [target] }) {
      bytes[3] = target.clearValue.a * 255;
      return {
        setPipeline() {}, setBindGroup() {}, end() {},
        draw() { if (!skipDraw) bytes.fill(255); },
      };
    },
    copyTextureToBuffer(source, destination, size) {
      assert.equal(source.texture, texture);
      assert.equal(destination.buffer, buffer);
      assert.deepEqual(size, [1, 1]);
      events.push('copy');
    },
    finish() {},
  };
  const gpu = {
    gpu: { createCommandEncoder: () => encoder, queue: { submit: () => events.push('submit') } },
    createBuffer: () => ({ gpu: buffer, destroy: () => events.push('destroy') }),
    queue: { flush: async () => events.push('flush') },
  };
  return { events, submit: verify => submitOpticsFrame(gpu, texture, {}, {}, verify) };
}

test('an opaque white pixel is valid and camera-only draws need no readback', async t => {
  const { submit, events } = frame(t);
  await submit(true);
  await submit(false);
  assert.deepEqual(events, ['copy', 'submit', 'map', 'destroy', 'submit', 'flush']);
});

for (const fault of ['skipDraw', 'mapError']) {
  test(`WebGPU ${fault} releases the probe and triggers fallback once without presenting`, async t => {
    const { submit, events } = frame(t, { [fault]: true });
    let tick;
    const scheduler = createWebgpuOpticsScheduler({
      requestFrame(fn) { tick = fn; return 1; },
      cancelFrame() {},
      async render() { await submit(true); events.push('present'); },
      onError(error) {
        assert.match(error.message, fault === 'skipDraw' ? /not drawn/ : /device lost/);
        events.push('fallback');
      },
    });
    scheduler.draw({});
    await tick();
    tick = null;
    scheduler.draw({});
    assert.equal(tick, null);
    assert.deepEqual(events, ['copy', 'submit', 'map', 'destroy', 'fallback']);
    scheduler.destroy();
  });
}
