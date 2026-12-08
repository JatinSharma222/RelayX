import { useEffect } from "react";

/**
 * Keeps `--app-height` equal to the part of the screen above the on-screen
 * keyboard. iOS overlays the keyboard instead of resizing the page, which
 * would hide the composer. Pinch zoom also shrinks the visual viewport, so
 * it's ignored. `data-keyboard` on <html> drops the home-indicator padding.
 */
export function useAppHeight(): void {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;

    const update = () => {
      if (viewport.scale > 1.01) return;
      const full = Math.max(window.innerHeight, root.clientHeight);
      const keyboard = full - viewport.height > 120;
      if (keyboard) {
        root.style.setProperty("--app-height", `${viewport.height}px`);
        root.dataset.keyboard = "";
        // iOS scrolls the page to reveal the field; the app already fits, so undo it.
        if (window.scrollY !== 0 || viewport.offsetTop > 0) window.scrollTo(0, 0);
      } else {
        root.style.removeProperty("--app-height");
        delete root.dataset.keyboard;
      }
    };

    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      root.style.removeProperty("--app-height");
      delete root.dataset.keyboard;
    };
  }, []);
}
