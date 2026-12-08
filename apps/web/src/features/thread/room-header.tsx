import type { ReactNode } from "react";
import { Link } from "react-router";
import { ChevronLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { UserAvatar } from "@/components/user-avatar";
import { cn } from "@/lib/utils";

/** Top bar of a conversation or channel. */
export function RoomHeader({
  backTo,
  leading,
  title,
  subtitle,
  subtitleAccent,
  actions,
  onTitleClick,
}: {
  /** Where the phone back button goes; none on top-level screens. */
  backTo?: string;
  leading?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  /** Highlight the subtitle (e.g. "typing…"). */
  subtitleAccent?: boolean;
  actions?: ReactNode;
  onTitleClick?: () => void;
}) {
  const Title = onTitleClick ? "button" : "div";

  return (
    <header className={cn("sticky top-0 z-10 shrink-0 border-b border-hairline px-2 sm:px-3", backTo && "max-md:pt-safe-top")}>
      <div className="flex h-pane-header items-center gap-1">
        {backTo && (
          <Button asChild variant="ghost" size="icon" className="max-md:size-10 md:hidden" aria-label="Back">
            {/* Replace, so the system Back doesn't re-open the room you just left. */}
            <Link to={backTo} replace>
              <ChevronLeft className="size-6" />
            </Link>
          </Button>
        )}

        <Title
          {...(onTitleClick ? { onClick: onTitleClick, type: "button" as const } : {})}
          className="flex min-w-0 items-center gap-2.5 rounded-lg p-1 pr-2.5 text-left outline-none transition-colors enabled:hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          {leading}
          <span className="min-w-0">
            <span className="block truncate text-body font-semibold">{title}</span>
            {subtitle && (
              <span
                className={
                  subtitleAccent
                    ? "block truncate text-xs text-muted-foreground italic"
                    : "block truncate text-xs text-muted-foreground"
                }
                aria-live="polite"
              >
                {subtitle}
              </span>
            )}
          </span>
        </Title>

        <div className="ml-auto flex items-center gap-1">{actions}</div>
      </div>
    </header>
  );
}

/** A pill button in the room header; `pressed` while its panel is open. */
export function HeaderAction({
  label,
  pressed,
  onClick,
  children,
}: {
  label: string;
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          aria-label={label}
          aria-pressed={pressed}
          className={cn(
            "flex h-control min-w-control items-center justify-center gap-1.5 rounded-full px-1.5 text-[0.75rem] text-muted-foreground tabular-nums outline-none transition-colors",
            "hover:bg-row-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30 [&_svg]:size-icon",
            pressed && "bg-row-active text-foreground"
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** Overlapping avatars of the first few people in the room, then the count. */
export function AvatarStack({ people, total }: { people: { id: string; displayName: string; avatarUrl?: string | null }[]; total: number }) {
  return (
    <>
      <span className="flex gap-1" aria-hidden="true">
        {people.slice(0, 3).map((person) => (
          <UserAvatar key={person.id} user={person} size="tiny" className="rounded-[0.3125rem]" />
        ))}
      </span>
      <span className="pl-1 text-[0.75rem]">{total.toLocaleString()}</span>
    </>
  );
}
