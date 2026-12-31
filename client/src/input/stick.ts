const DEAD_ZONE = 0.14;

/** Converts a drag offset in pixels to a stick vector. Screen up is +y. */
export function shapeStick(dx: number, dy: number, radius: number, out: { x: number; y: number }): void {
  const len = Math.hypot(dx, dy);
  const raw = Math.min(1, len / radius);
  if (raw < DEAD_ZONE) {
    out.x = out.y = 0;
    return;
  }
  const m = (raw - DEAD_ZONE) / (1 - DEAD_ZONE);
  out.x = (dx / len) * m;
  out.y = (-dy / len) * m;
}
