import type { PresenceStatus } from "@repo/shared";

import { cn } from "@/lib/utils";
import { lastSeenLabel } from "@/lib/time";

export const PRESENCE_LABEL: Record<PresenceStatus, string> = {
  ONLINE: "Online",
  IDLE: "Away",
  DND: "Do not disturb",
  OFFLINE: "Offline",
};

/**
 * Presence is never colour alone: online = filled, away = half,
 * do-not-disturb = barred, offline = hollow ring.
 */
export function PresenceDot({
  status,
  className,
  ringClassName = "ring-presence-ring",
}: {
  status: PresenceStatus;
  className?: string;
  /** Ring colour matching the surface underneath, so the dot reads as cut-out. */
  ringClassName?: string;
}) {
  return (
    <span
      role="img"
      aria-label={PRESENCE_LABEL[status]}
      className={cn(
        "relative inline-block size-2.5 shrink-0 rounded-full ring-2",
        ringClassName,
        status === "ONLINE" && "bg-status-online",
        status === "IDLE" && "bg-[linear-gradient(90deg,var(--status-idle)_50%,transparent_50%)] shadow-[inset_0_0_0_1.5px_var(--status-idle)]",
        status === "DND" && "bg-status-dnd",
        status === "OFFLINE" && "shadow-[inset_0_0_0_1.5px_var(--status-offline)]",
        className
      )}
    >
      {status === "DND" && (
        <span className="absolute inset-x-[2px] top-1/2 h-[1.5px] -translate-y-1/2 rounded-full bg-background" />
      )}
    </span>
  );
}

/** "Online", "Away", "Last seen 5 minutes ago", … */
export function presenceDescription(
  presence: { status: PresenceStatus; lastSeenAt: string | null } | undefined
): string | null {
  if (!presence) return null;
  if (presence.status !== "OFFLINE") return PRESENCE_LABEL[presence.status];
  return presence.lastSeenAt ? `Last seen ${lastSeenLabel(presence.lastSeenAt)}` : "Offline";
}
