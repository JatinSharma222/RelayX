import { useSyncExternalStore } from "react";

/**
 * Desktop notifications for messages that arrive while the tab is hidden.
 * The user opts in from the account menu; the choice is remembered here and
 * the browser's permission is asked for at that moment (a user gesture).
 */

const STORAGE_KEY = "relayx:notifications";

export type NotificationSetting = "unsupported" | "denied" | "off" | "on";

const listeners = new Set<() => void>();

function readEnabled(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "on";
  } catch {
    return false;
  }
}

function currentSetting(): NotificationSetting {
  if (typeof Notification === "undefined") return "unsupported";
  if (Notification.permission === "denied") return "denied";
  return Notification.permission === "granted" && readEnabled() ? "on" : "off";
}

export function useNotificationSetting(): NotificationSetting {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    currentSetting
  );
}

/** Turns notifications on (asking the browser if needed) or off. */
export async function setNotificationsEnabled(enabled: boolean): Promise<void> {
  if (typeof Notification === "undefined") return;
  if (enabled && Notification.permission === "default") await Notification.requestPermission();
  try {
    localStorage.setItem(STORAGE_KEY, enabled && Notification.permission === "granted" ? "on" : "off");
  } catch {
    /* storage unavailable */
  }
  listeners.forEach((listener) => listener());
}

/** Shows a notification if the user opted in and isn't looking at the tab. */
export function notify({
  title,
  body,
  tag,
  icon,
  onClick,
}: {
  title: string;
  body: string;
  /** Notifications with the same tag replace each other (one per room). */
  tag: string;
  icon?: string | null;
  onClick: () => void;
}): void {
  if (currentSetting() !== "on" || document.visibilityState === "visible") return;

  try {
    const notification = new Notification(title, {
      body: body.length > 140 ? `${body.slice(0, 139)}…` : body,
      tag,
      icon: icon ?? "/favicon.svg",
    });
    notification.onclick = () => {
      window.focus();
      onClick();
      notification.close();
    };
  } catch {
    // Some browsers (e.g. Android Chrome) only allow notifications from a service worker.
  }
}
