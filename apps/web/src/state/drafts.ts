import { loadSession, saveSession } from "@/lib/local-session";

/** Unsent composer text per room (`roomKey`), kept across reloads. */

const SAVE_DELAY_MS = 400;

let owner: string | null = null;
let drafts: Record<string, string> = {};
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function load(userId: string): void {
  if (owner === userId) return;
  owner = userId;
  drafts = loadSession<Record<string, string>>(userId, "drafts", {});
}

function scheduleSave(): void {
  if (saveTimer) clearTimeout(saveTimer);
  const userId = owner;
  saveTimer = setTimeout(() => {
    if (userId) saveSession(userId, "drafts", drafts);
  }, SAVE_DELAY_MS);
}

export function getDraft(userId: string, roomKey: string): string {
  load(userId);
  return drafts[roomKey] ?? "";
}

export function setDraft(userId: string, roomKey: string, text: string): void {
  load(userId);
  if (text) drafts[roomKey] = text;
  else delete drafts[roomKey];
  scheduleSave();
}

/** Forgets drafts in memory and cancels a pending save (on sign-out). */
export function resetDrafts(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  owner = null;
  drafts = {};
}
