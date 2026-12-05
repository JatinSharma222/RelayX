import { useEffect, useSyncExternalStore } from "react";

export type ThemePreference = "system" | "light" | "dark";

const STORAGE_KEY = "relayx:theme";
const listeners = new Set<() => void>();

function readPreference(): ThemePreference {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (value === "light" || value === "system") return value;
  } catch {
    /* storage unavailable */
  }
  return "dark";
}

let preference: ThemePreference = readPreference();
const media = window.matchMedia("(prefers-color-scheme: dark)");

function apply(): void {
  const dark = preference === "dark" || (preference === "system" && media.matches);
  document.documentElement.classList.toggle("dark", dark);
}

media.addEventListener("change", apply);

function setPreference(next: ThemePreference): void {
  preference = next;
  try {
    if (next === "dark") localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, next);
  } catch {
    /* storage unavailable */
  }
  apply();
  listeners.forEach((listener) => listener());
}

export function useTheme() {
  const current = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => preference
  );

  // Keep the class in sync on mount (index.html sets it pre-paint).
  useEffect(apply, []);

  return { preference: current, setPreference };
}
