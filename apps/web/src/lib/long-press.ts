/** A resting finger always jitters a little: movement up to this far is still a press. */
const SLOP_PX = 10;

export type PressPoint = { x: number; y: number };

export function movedTooFar(start: PressPoint, event: { clientX: number; clientY: number }): boolean {
  return Math.hypot(event.clientX - start.x, event.clientY - start.y) > SLOP_PX;
}

/**
 * Call when a long press opens something while the finger is still down.
 * Browsers turn the release into a click on whatever is under the finger by
 * then (a row's link, or a button in the menu that just appeared); ignore it.
 */
export function ignoreRelease(): void {
  const swallow = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  const released = () => {
    window.removeEventListener("pointerup", released, true);
    window.removeEventListener("pointercancel", released, true);
    // The click follows right after pointerup.
    setTimeout(() => window.removeEventListener("click", swallow, true), 50);
  };
  window.addEventListener("click", swallow, true);
  window.addEventListener("pointerup", released, true);
  window.addEventListener("pointercancel", released, true);
}
