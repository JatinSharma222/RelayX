import type { ReactNode } from "react";
import { Link } from "react-router";
import { ChevronLeft } from "lucide-react";

import { Button } from "@/components/ui/button";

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
  /** Where the mobile back button goes. */
  backTo: string;
  leading: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  /** Highlight the subtitle (e.g. "typing…"). */
  subtitleAccent?: boolean;
  actions?: ReactNode;
  onTitleClick?: () => void;
}) {
  const Title = onTitleClick ? "button" : "div";

  return (
    <header className="flex h-16 shrink-0 items-center gap-1 border-b border-border px-2 sm:px-4">
      <Button asChild variant="ghost" size="icon" className="md:hidden" aria-label="Back">
        <Link to={backTo}>
          <ChevronLeft className="size-5" />
        </Link>
      </Button>

      <Title
        {...(onTitleClick ? { onClick: onTitleClick, type: "button" as const } : {})}
        className="flex min-w-0 items-center gap-3 rounded-xl p-1.5 pr-3 text-left outline-none transition-colors enabled:hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {leading}
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-semibold tracking-tight">{title}</span>
          {subtitle && (
            <span
              className={
                subtitleAccent
                  ? "block truncate text-xs font-medium text-brand-text"
                  : "block truncate text-xs text-muted-foreground"
              }
              aria-live="polite"
            >
              {subtitle}
            </span>
          )}
        </span>
      </Title>

      <div className="ml-auto flex items-center gap-0.5">{actions}</div>
    </header>
  );
}
