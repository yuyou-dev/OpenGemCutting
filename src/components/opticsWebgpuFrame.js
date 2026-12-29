/** A completed submission can still contain only the clear colour. The full-screen
 * shader writes alpha 1 even for the background. Check one pixel on upload, before
 * presentation, without guessing from the gem colour or reading back camera moves. */
export async function submitOpticsFrame(gpu, texture, pipeline, bindGroup, verify) {
  const encoder = gpu.gpu.createCommandEncoder();
  const pass = encoder.beginRenderPass({ colorAttachments: [{
    view: texture.createView(), loadOp: 'clear', storeOp: 'store',
    clearValue: { r: 0, g: 0, b: 0, a: 0 },
  }] });
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, bindGroup);
  pass.draw(3);
  pass.end();

  const pixel = verify ? gpu.createBuffer({ size: 4, usage: ['copy_dst', 'map_read'] }) : null;
  try {
    if (pixel) encoder.copyTextureToBuffer({ texture }, { buffer: pixel.gpu }, [1, 1]);
    gpu.gpu.queue.submit([encoder.finish()]);
    if (!pixel) return gpu.queue.flush();
    // Mapping waits for the copy in this same submission (RGBA8 and BGRA8).
    await pixel.gpu.mapAsync(GPUMapMode.READ);
    if (new Uint8Array(pixel.gpu.getMappedRange())[3] !== 255) {
      throw new Error('WebGPU optics frame was not drawn.');
    }
  } finally {
    pixel?.destroy();
  }
}
