// Fixed, dependency-free navigation shared with the laboratory. No pattern engine is loaded.
export * from '../../vendor/pattern-lab/0.6.0-rc.3.main.25afa962f761/navigation.js';

// Once the pointer leaves the tap radius, returning to the start is still a drag.
export function isViewportDrag(pointer, event) {
  return pointer.dragged || Math.hypot(event.clientX - pointer.downX, event.clientY - pointer.downY) >= 4;
}

export function isViewportTap(pointer, event) {
  return event.type === "pointerup" && !isViewportDrag(pointer, event);
}
