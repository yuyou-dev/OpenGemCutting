import { turntableMoment, uprightTurn } from '../domain/opticsTurntable.js';
import { opticsCameraFrame } from './viewportOrbit.js';

/** Half the frame a stone may reach at its widest moment, and the closest camera. */
const REACH = .86, CLOSEST = 1.1, CAMERA_SCALE = .34;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Upright start and one camera distance for the whole turn, so nothing leaves
 * the frame and small stones are not lost in it. */
export function stagePose(vertices, shapeKey) {
  const start = uprightTurn(vertices, shapeKey);
  let widest = 0;
  for (let step = 0; step < 36; step += 1) {
    const { position, forward, right, up } = opticsCameraFrame(turntableMoment(step / 36, { start, zoom: 1 }));
    for (const vertex of vertices) {
      const ray = vertex.map((value, axis) => value - position[axis]), depth = dot(ray, forward) * CAMERA_SCALE;
      widest = Math.max(widest, Math.abs(dot(ray, right)) / depth, Math.abs(dot(ray, up)) / depth);
    }
  }
  return { start, zoom: Math.min(CLOSEST, REACH / widest) };
}
