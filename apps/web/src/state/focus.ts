import { useEffect, useState } from "react";
import { create } from "zustand";

import type { SelfStatus } from "./live";

/**
 * Focus mode: Do Not Disturb with an end time. While it runs the Island
 * counts what arrives; when it ends your previous status comes back and the
 * Island shows what you missed. Kept in localStorage so a reload doesn't
 * cut a focus session short.
 */

const STORAGE_KEY = "relayx:focus";

export type FocusSummary = { messages: number; rooms: number; version: number };

type FocusSession = {
  until: string;
  /** Status to restore afterwards. */
  previous: SelfStatus;
  messages: number;
  rooms: string[];
};

type FocusStore = {
  session: FocusSession | null;
  summary: FocusSummary | null;
  begin: (until: Date, previous: SelfStatus) => void;
  /** Ends the session and returns it (to restore status), or null if none was running. */
  finish: (showSummary: boolean) => FocusSession | null;
  record: (roomKey: string) => void;
  clearSummary: () => void;
};

function load(): FocusSession | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as FocusSession) : null;
  } catch {
    return null;
  }
}

function save(session: FocusSession | null): void {
  try {
    if (session) localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage unavailable */
  }
}

let version = 0;

export const useFocusStore = create<FocusStore>((set, get) => ({
  session: load(),
  summary: null,

  begin: (until, previous) => {
    // Extending a running session keeps its counts and original status.
    const current = get().session;
    const session: FocusSession = current
      ? { ...current, until: until.toISOString() }
      : { until: until.toISOString(), previous, messages: 0, rooms: [] };
    save(session);
    set({ session, summary: null });
  },

  finish: (showSummary) => {
    const session = get().session;
    if (!session) return null;
    save(null);
    set({
      session: null,
      summary:
        showSummary && session.messages > 0
          ? { messages: session.messages, rooms: session.rooms.length, version: ++version }
          : null,
    });
    return session;
  },

  record: (roomKey) => {
    const session = get().session;
    if (!session) return;
    const next = {
      ...session,
      messages: session.messages + 1,
      rooms: session.rooms.includes(roomKey) ? session.rooms : [...session.rooms, roomKey],
    };
    save(next);
    set({ session: next });
  },

  clearSummary: () => set({ summary: null }),
}));

/** Presets offered in the account menu and the Island. */
export function focusUntil(preset: "30m" | "1h" | "2h" | "tomorrow"): Date {
  const now = new Date();
  if (preset === "30m") return new Date(now.getTime() + 30 * 60_000);
  if (preset === "1h") return new Date(now.getTime() + 60 * 60_000);
  if (preset === "2h") return new Date(now.getTime() + 2 * 60 * 60_000);
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  tomorrow.setHours(9, 0, 0, 0);
  return tomorrow;
}

/** "42m", "1h 05m", "until 09:00" — re-rendering every 15 seconds. */
export function useFocusRemaining(until: string | undefined): string | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return;
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, [until]);

  if (!until) return null;
  const ms = new Date(until).getTime() - now;
  if (ms <= 0) return "0m";
  const minutes = Math.ceil(ms / 60_000);
  if (minutes > 6 * 60) {
    return `until ${new Date(until).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`;
  }
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}
