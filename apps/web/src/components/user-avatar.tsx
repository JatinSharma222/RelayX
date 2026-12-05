import type { PresenceStatus } from "@repo/shared";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

import { PresenceDot } from "./presence";

/** Matte jewel gradients for initials / server icons. White text passes AA on each. */
export const JEWEL_TONES = [
  "from-[#CC3B55] to-[#A63A8E]", // ruby → plum
  "from-[#7C4DDB] to-[#4B3BB0]", // amethyst
  "from-[#15806B] to-[#14716A]", // emerald
  "from-[#B65222] to-[#A8401F]", // amber → garnet
  "from-[#3B6FD8] to-[#2C4FA8]", // sapphire
  "from-[#C2408A] to-[#7D2E86]", // orchid
  "from-[#22798A] to-[#245E87]", // teal → lapis
];

export function toneFor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return JEWEL_TONES[Math.abs(hash) % JEWEL_TONES.length]!;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
}

const SIZES = {
  xs: "size-6 text-[10px]",
  sm: "size-7 text-[11px]",
  md: "size-9 text-[13px]",
  lg: "size-11 text-[15px]",
  xl: "size-20 text-2xl",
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
          className={cn("bg-linear-to-br font-semibold tracking-wide text-white", toneFor(user.id))}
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
