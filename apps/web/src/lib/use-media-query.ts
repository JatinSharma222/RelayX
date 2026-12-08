import { useSyncExternalStore } from "react";

/** One screen at a time (Tailwind's `max-md:`). */
export const PHONE = "(width < 48rem)";
/** Finger-sized UI: phones and tablets (the `touch:` variant in index.css). */
export const TOUCH = "(width < 48rem), (pointer: coarse)";
/** The main pointer is a finger, whatever the screen size (Tailwind's `pointer-coarse:`). */
export const COARSE = "(pointer: coarse)";

/** Whether a CSS media query matches, kept in sync as the window changes. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false
  );
}

/** A one-off check, for event handlers. */
export function matchesMedia(query: string): boolean {
  return window.matchMedia(query).matches;
}
