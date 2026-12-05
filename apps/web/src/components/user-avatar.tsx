import type { PresenceStatus } from "@repo/shared";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

import { PresenceDot } from "./presence";

// Mineral tones for initials; bone text on each.
const TONES = [
  "bg-[#4B1E23]", // Merlot
  "bg-[#6B6F4E]", // Olive
  "bg-[#8A5A2B]", // Tobacco
  "bg-[#6E3B46]", // Mulberry
  "bg-[#9A4E3A]", // Copper Clay
  "bg-[#3F4436]", // Deep Moss
  "bg-[#2B3440]", // Night Tide
];

function toneFor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return TONES[Math.abs(hash) % TONES.length]!;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
}

const SIZES = {
  sm: "size-7 text-[11px]",
  md: "size-9 text-[13px]",
  lg: "size-11 text-[15px]",
  xl: "size-16 text-xl",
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
      <Avatar className={cn(SIZES[size], "after:border-transparent")}>
        {user.avatarUrl && <AvatarImage src={user.avatarUrl} alt="" />}
        <AvatarFallback
          className={cn(toneFor(user.id), "font-medium tracking-wide text-[#EEE9E1]")}
          aria-hidden="true"
        >
          {initials(user.displayName)}
        </AvatarFallback>
      </Avatar>
      {presence && (
        <PresenceDot
          status={presence}
          ringClassName={presenceRingClassName}
          className="absolute -right-0.5 -bottom-0.5"
        />
      )}
    </span>
  );
}
