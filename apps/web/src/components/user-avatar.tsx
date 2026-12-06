import type { PresenceStatus } from "@repo/shared";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

import { PresenceDot } from "./presence";

/** Neutral monogram fill, as in Contacts / Messages. */
export const MONOGRAM = "bg-[linear-gradient(180deg,#A5ABB8,#858994)] text-white";

/** Muted per-person tints so people are told apart at a glance (stable per id). */
const TINTS = [
  "bg-[linear-gradient(180deg,#E7A37E,#C9805B)]", // terracotta
  "bg-[linear-gradient(180deg,#8FB6E8,#6893CC)]", // sky
  "bg-[linear-gradient(180deg,#9CCB98,#73A86F)]", // sage
  "bg-[linear-gradient(180deg,#C7A2E3,#A27CC4)]", // lilac
  "bg-[linear-gradient(180deg,#E8C27A,#C99F52)]", // ochre
  "bg-[linear-gradient(180deg,#E79AAE,#C8738A)]", // rose
  "bg-[linear-gradient(180deg,#7FC9C2,#57A79F)]", // teal
  "bg-[linear-gradient(180deg,#A9AEE6,#8187C8)]", // periwinkle
];

export function monogramTint(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return cn(TINTS[Math.abs(hash) % TINTS.length], "text-white");
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
}

// People are rounded squares (radius from --rx-avatar-radius, scaled to size).
const SIZES = {
  tiny: "size-avatar-sm text-[0.5rem] tracking-tight rounded-[calc(var(--rx-avatar-radius)*0.7)]",
  xs: "size-6 text-[length:max(0.625rem,10px)] rounded-[calc(var(--rx-avatar-radius)*0.8)]",
  sm: "size-7 text-[length:max(0.6875rem,10px)] rounded-[calc(var(--rx-avatar-radius)*0.9)]",
  md: "size-8 text-[0.75rem] rounded-avatar",
  row: "size-avatar text-[0.8125rem] rounded-avatar",
  lg: "size-10 text-[0.875rem] rounded-[calc(var(--rx-avatar-radius)*1.3)]",
  xl: "size-20 text-[1.75rem] rounded-[calc(var(--rx-avatar-radius)*3)]",
};

export function UserAvatar({
  user,
  size = "md",
  presence,
  presenceRingClassName,
  className,
}: {
  user: { id: string; displayName: string; avatarUrl?: string | null };
  size?: keyof typeof SIZES;
  presence?: PresenceStatus;
  presenceRingClassName?: string;
  className?: string;
}) {
  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      <Avatar className={cn(SIZES[size], "after:rounded-[inherit] after:border-transparent")}>
        {user.avatarUrl && <AvatarImage src={user.avatarUrl} alt="" className="rounded-[inherit]" />}
        <AvatarFallback
          className={cn(monogramTint(user.id), "rounded-[inherit] text-[length:inherit] leading-none font-semibold")}
          aria-hidden="true"
        >
          {initials(user.displayName)}
        </AvatarFallback>
      </Avatar>
      {presence && (
        <PresenceDot
          status={presence}
          ringClassName={presenceRingClassName}
          className={cn("absolute -right-0.5 -bottom-0.5", size === "tiny" && "size-2 ring-[1.5px]")}
        />
      )}
    </span>
  );
}
