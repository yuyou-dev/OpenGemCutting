/** Pointer handlers that turn the live stone from either picture. `control` is
 * absent while the clip plays, and the drag is then ignored. */
export function stoneDrag(drag, control) {
  const release = () => { if (drag.current) { drag.current = null; control()?.settle(); } };
  return {
    onPointerDown: (event) => {
      if (event.button || !control()) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      control().take();
      drag.current = event;
    },
    onPointerMove: (event) => {
      if (!drag.current) return;
      control()?.turn((event.clientX - drag.current.clientX) * .008, (event.clientY - drag.current.clientY) * .008);
      drag.current = event;
    },
    onPointerUp: release, onPointerCancel: release, onLostPointerCapture: release,
    onDoubleClick: () => control()?.resume(),
  };
}
