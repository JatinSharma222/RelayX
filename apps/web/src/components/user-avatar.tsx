import type { PresenceStatus } from "@repo/shared";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

import { PresenceDot } from "./presence";

/** Neutral monogram fill, as in Contacts / Messages. */
export const MONOGRAM = "bg-[linear-gradient(180deg,#A5ABB8,#858994)] text-white";

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
}

const SIZES = {
  xs: "size-6 text-[10px]",
  sm: "size-7 text-[11px]",
  md: "size-8 text-[12px]",
  row: "size-9 text-[13px]",
  lg: "size-10 text-[14px]",
  xl: "size-20 text-[28px]",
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
        <AvatarFallback className={cn(MONOGRAM, "font-semibold")} aria-hidden="true">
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
