import { packOpticsPlaneTexture, packOpticsMeshTextures } from '../domain/opticsGeometry.js';
import { groupOpticsPlanes } from '../domain/opticsSymmetry.js';
import { orbitLight } from '../domain/opticsTurntable.js';
import { FILM_PASSES, materialAbsorption, PREVIEW_PASS, refractiveIndexAt, SPECTRAL_CYCLE, SPECTRAL_PASSES } from '../domain/opticsSpectrum.js';
import { createProgram, MAX_SPLIT_BOUNCES } from './opticsWebglRenderer.js';
import { createOpticsRenderScheduler } from './opticsRenderScheduler.js';
import { STUDIO_BLOCK_TEXELS, studioDisplayShader, studioGlareShader, studioTraceShader } from './opticsStudioShader.js';
import { bindStudioMap, loadStudioMap, STUDIO_MAP_UNIT } from './opticsStudioMap.js';
import { hexToRgb, opticsViewFrame } from './opticsViewFrame.js';

export const STUDIO_TARGET_PASSES = SPECTRAL_CYCLE * 8;
const FRAME_MS = 20;
const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** Low-discrepancy subpixel offsets under a slightly soft tent filter. */
export function passJitter(pass) {
  const tent = value => .75 * (value < .5 ? Math.sqrt(2 * value) - 1 : 1 - Math.sqrt(2 - 2 * value));
  return [tent((.5 + (pass + 1) * .7548776662466927) % 1), tent((.5 + (pass + 1) * .5698402909980532) % 1)];
}

/** Every half-space first for entry, then the symmetric layout for interior bounces. */
export function studioPlaneLayout(planes) {
  const grouped = groupOpticsPlanes(planes), offset = planes.length;
  const ringPlanes = grouped.rings.reduce((sum, [, count]) => sum + count, 0);
  let end = offset + ringPlanes;
  const start = end;
  const ends = grouped.groups.map(count => (end += count));
  return { texels: [...planes, ...grouped.planes, ...grouped.rings.map(([first, count, phase]) => [first + offset, count, phase, 0])],
    ringCount: grouped.rings.length, start, ends };
}

const columns = rows => [0, 1, 2].flatMap(column => rows.map(row => row[column]));

export function createStudioOpticsRenderer(canvas, onError, studioImage) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  if (!gl) { onError('当前浏览器不支持 WebGL 2 光学仿真。'); return null; }
  const programs = [], textures = [], framebuffers = [];
  let buffer, planeBlock, scheduler;
  const release = () => {
    textures.forEach(value => gl.deleteTexture(value));
    framebuffers.forEach(value => gl.deleteFramebuffer(value));
    programs.forEach(value => gl.deleteProgram(value));
    if (buffer) gl.deleteBuffer(buffer);
    if (planeBlock) gl.deleteBuffer(planeBlock);
  };
  try {
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) {
      throw new Error('当前显卡不支持影棚渲染所需的浮点缓冲，请改用其他摄影棚环境。');
    }
    const program = source => {
      const value = createProgram(gl, source);
      programs.push(value);
      const locations = new Map();
      return { value, at(name) {
        if (!locations.has(name)) locations.set(name, gl.getUniformLocation(value, name));
        return locations.get(name);
      } };
    };
    const traceProgram = block => {
      const value = program(studioTraceShader(block));
      if (block) gl.uniformBlockBinding(value.value, gl.getUniformBlockIndex(value.value, 'StudioPlanes'), 0);
      return value;
    };
    let trace = traceProgram(true), traceBlock = true;
    const glare = program(studioGlareShader), display = program(studioDisplayShader);
    planeBlock = gl.createBuffer();
    buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const texture = (unit, filter) => {
      const value = gl.createTexture();
      textures.push(value);
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, value);
      for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, name, filter);
      for (const name of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, name, gl.CLAMP_TO_EDGE);
      return value;
    };
    const geometryTextures = [0, 1, 2].map(unit => {
      const value = texture(unit, gl.NEAREST);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1, 1, 0, gl.RGBA, gl.FLOAT, new Float32Array(4));
      return value;
    });
    // Accumulation is read exactly for the mean and filtered for the glare.
    const accumulated = [texture(4, gl.LINEAR), texture(4, gl.LINEAR)], glares = [texture(5, gl.LINEAR), texture(5, gl.LINEAR)];
    const [traceTargets, glareTargets] = [accumulated, glares].map(list => list.map(() => {
      const value = gl.createFramebuffer();
      framebuffers.push(value);
      return value;
    }));
    textures.push(bindStudioMap(gl, studioImage));
    const maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);

    const allocate = (list, targets, width, height) => list.forEach((value, index) => {
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, value);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, targets[index]);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, value, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('无法建立影棚渲染缓冲。');
    });
    const bind = (unit, value) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, value); };

    let geometry = null, layout = null, footprint = [1, 1], floor = -1.08;
    let width = 0, height = 0, key = '', passes = 0, write = 0, batch = SPECTRAL_CYCLE, chained = null;

    const upload = next => {
      const { mesh, planes } = next;
      const packed = mesh ? packOpticsMeshTextures(mesh, maxTextureSize) : {};
      layout = mesh ? { ringCount: 0, start: 0, ends: [0, 0, 0, 0] } : studioPlaneLayout(planes);
      const block = mesh || layout.texels.length <= STUDIO_BLOCK_TEXELS;
      if (block !== traceBlock) {
        gl.deleteProgram(programs.splice(programs.findIndex(value => value === trace.value), 1)[0]);
        trace = traceProgram(block);
        traceBlock = block;
      }
      const texels = new Float32Array(STUDIO_BLOCK_TEXELS * 4);
      if (block && !mesh) layout.texels.forEach((texel, index) => texels.set(texel, index * 4));
      gl.bindBuffer(gl.UNIFORM_BUFFER, planeBlock);
      gl.bufferData(gl.UNIFORM_BUFFER, texels, gl.STATIC_DRAW);
      if (!mesh) packed.planes = packOpticsPlaneTexture(layout.texels, maxTextureSize);
      [packed.planes, packed.nodes, packed.triangles].forEach((source, unit) => {
        if (!source) return;
        bind(unit, geometryTextures[unit]);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, source.width, source.height, 0, gl.RGBA, gl.FLOAT, source.data);
      });
      if (gl.getError() !== gl.NO_ERROR) throw new Error('当前显卡无法上传完整实体数据，无法显示光学仿真；未省略任何面片。');
      const vertices = mesh?.vertices ?? next.vertices;
      const reach = axis => vertices.reduce((most, vertex) => Math.max(most, Math.abs(vertex[axis])), .05);
      footprint = [reach(0), reach(1)];
      floor = vertices.reduce((low, vertex) => Math.min(low, vertex[2]), 0) - .1;
      geometry = next;
      onError('');
    };

    const setCamera = (target, view, options) => {
      gl.uniform2f(target.at('uResolution'), width, height);
      gl.uniform3fv(target.at('uCameraPosition'), view.frame.position);
      gl.uniform3fv(target.at('uCameraForward'), view.frame.forward);
      gl.uniform3fv(target.at('uCameraRight'), view.frame.right);
      gl.uniform3fv(target.at('uCameraUp'), view.frame.up);
      gl.uniform1f(target.at('uCameraScale'), view.cameraScale);
      gl.uniform1f(target.at('uFocalOffset'), view.focusOffset);
      gl.uniform2f(target.at('uPan'), options.camera.panX, options.camera.panY);
      gl.uniformMatrix3fv(target.at('uLightFrame'), false, options.lightFrame ?? IDENTITY);
    };

    const setTrace = (view, options) => {
      const { settings } = options, { mesh, planes } = geometry;
      gl.useProgram(trace.value);
      setCamera(trace, view, options);
      gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, planeBlock);
      geometryTextures.forEach((value, unit) => bind(unit, value));
      for (const [name, unit] of [['uPlanes', 0], ['uBvhNodes', 1], ['uTriangles', 2], ['uPrevious', 4], ['uStudioMap', STUDIO_MAP_UNIT]]) gl.uniform1i(trace.at(name), unit);
      gl.uniform1i(trace.at('uPlaneCount'), planes?.length ?? 0);
      gl.uniform1i(trace.at('uMeshMode'), mesh ? 1 : 0);
      gl.uniform1i(trace.at('uBvhNodeCount'), mesh?.nodes.length ?? 0);
      gl.uniform1i(trace.at('uRingCount'), layout.ringCount);
      gl.uniform1i(trace.at('uGroupStart'), layout.start);
      gl.uniform4iv(trace.at('uGroupEnds'), layout.ends);
      gl.uniform1i(trace.at('uEnvironment'), view.environment);
      gl.uniform1f(trace.at('uEnvironmentRotation'), settings.view.environmentRotation);
      gl.uniform3fv(trace.at('uObserverDirection'), view.observer);
      gl.uniform4fv(trace.at('uOrbitLight'), options.orbit ?? [0, 0, 1, 0]);
      gl.uniform1i(trace.at('uMaxBounces'), mesh ? Math.min(MAX_SPLIT_BOUNCES, settings.advanced.maxBounces) : settings.advanced.maxBounces);
    };

    const tracePass = (pass, material, absorption, jitter) => {
      gl.uniform3fv(trace.at('uIors'), pass.wavelengths.map(nm => refractiveIndexAt(material, nm)));
      gl.uniform3fv(trace.at('uAbsorptions'), pass.basis.map(row => row.reduce((sum, value, index) => sum + value * absorption[index], 0)));
      gl.uniformMatrix3fv(trace.at('uBasis'), false, pass.basis.flat());
      gl.uniformMatrix3fv(trace.at('uResolve'), false, columns(pass.resolve));
      gl.uniform2fv(trace.at('uJitter'), jitter);
      gl.uniform1f(trace.at('uBlend'), 1 / (passes + 1));
      gl.bindFramebuffer(gl.FRAMEBUFFER, traceTargets[write]);
      bind(4, accumulated[1 - write]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      write = 1 - write;
      passes += 1;
    };

    const present = (view, options) => {
      const image = accumulated[1 - write], glareSize = [Math.max(1, width >> 2), Math.max(1, height >> 2)];
      gl.viewport(0, 0, ...glareSize);
      gl.useProgram(glare.value);
      gl.uniform1i(glare.at('uImage'), 4);
      [[image, 0, 0], [glares[0], 1 / glareSize[0], 0], [glares[1], 0, 1 / glareSize[1]]].forEach(([source, x, y], index) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, glareTargets[index % 2]);
        bind(4, source);
        gl.uniform2f(glare.at('uStep'), x, y);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      });
      gl.viewport(0, 0, width, height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.useProgram(display.value);
      setCamera(display, view, options);
      bind(4, image);
      bind(5, glares[0]);
      gl.uniform1i(display.at('uImage'), 4);
      gl.uniform1i(display.at('uGlare'), 5);
      gl.uniform1f(display.at('uExposure'), options.settings.view.exposure);
      gl.uniform3fv(display.at('uBackground'), view.background);
      gl.uniform2fv(display.at('uFootprint'), footprint);
      gl.uniform1f(display.at('uFloor'), floor);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      canvas.dataset.samples = String(passes);
      canvas.dataset.renderStage = view.stage;
    };

    const prepare = options => {
      const view = opticsViewFrame(canvas, options);
      if (geometry !== options.geometry) { upload(options.geometry); key = ''; }
      if (view.width !== width || view.height !== height) {
        ({ width, height } = view);
        canvas.width = width;
        canvas.height = height;
        allocate(accumulated, traceTargets, width, height);
        allocate(glares, glareTargets, Math.max(1, width >> 2), Math.max(1, height >> 2));
        key = '';
      }
      gl.viewport(0, 0, width, height);
      return view;
    };
    const absorptionOf = ({ material }) => materialAbsorption(material, hexToRgb(material.bodyColor));

    scheduler = createOpticsRenderScheduler({
      gl, onError,
      // Size the next batch from the measured time so sampling never stalls the page.
      onComplete(ms) {
        if (!chained) return;
        chained = null;
        if (ms <= FRAME_MS) batch = Math.min(SPECTRAL_CYCLE * 2, batch * 2);
        else if (ms > FRAME_MS * 1.8) batch = Math.max(1, Math.floor(batch * FRAME_MS / ms));
      },
      render(options) {
        const view = prepare(options), { material } = options.settings, absorption = absorptionOf(options.settings);
        const nextKey = JSON.stringify([options.camera, options.settings, options.focusOffset, options.orbit, options.lightFrame]);
        const fresh = key !== nextKey;
        if (fresh) passes = 0;
        key = nextKey;
        if (options.interactive || fresh) {
          // A complete three-colour image first; spectral samples replace it.
          setTrace(view, options);
          tracePass(PREVIEW_PASS, material, absorption, [0, 0]);
          present(view, options);
          passes = 0;
          options.onFrame?.();
          if (options.interactive) key = '';
          else scheduler.draw(options);
          return;
        }
        if (passes >= STUDIO_TARGET_PASSES) { options.onFrame?.(); return; }
        setTrace(view, options);
        // Partial spectral cycles are tinted, so only whole cycles reach the screen.
        const count = Math.min(batch, SPECTRAL_CYCLE - passes % SPECTRAL_CYCLE + (batch > SPECTRAL_CYCLE ? SPECTRAL_CYCLE : 0), STUDIO_TARGET_PASSES - passes);
        for (let index = 0; index < count; index += 1) tracePass(SPECTRAL_PASSES[passes % SPECTRAL_CYCLE], material, absorption, passJitter(passes));
        if (passes % SPECTRAL_CYCLE === 0) { present(view, options); options.onFrame?.(); }
        if (passes < STUDIO_TARGET_PASSES) { chained = options; scheduler.draw(options); }
      },
    });
    return {
      gl,
      draw: scheduler.draw,
      cancel: scheduler.cancel,
      /** Synchronous complete image for offline media: whole cycles for a still, or
       * the short film cycle when `total` is not a multiple of the full one. */
      renderStill(options, total = SPECTRAL_CYCLE * 2, motion = null) {
        const cycle = total % SPECTRAL_CYCLE ? FILM_PASSES : SPECTRAL_PASSES, { material } = options.settings, absorption = absorptionOf(options.settings);
        let view = prepare(options);
        passes = 0;
        key = '';
        for (let index = 0; index < total; index += 1) {
          const moment = motion ? { ...options, ...motion((passes + .5) / total) } : options;
          if (index === 0 || motion) { view = opticsViewFrame(canvas, moment); setTrace(view, moment); }
          tracePass(cycle[index % cycle.length], material, absorption, passJitter(index));
        }
        present(view, options);
        gl.finish();
      },
      destroy() { scheduler.destroy(); release(); },
    };
  } catch (error) {
    release();
    onError(`光学着色器初始化失败：${error.message}`);
    return null;
  }
}

export { loadStudioMap, orbitLight };
