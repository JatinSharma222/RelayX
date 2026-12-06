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
  tabs,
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
  /** A second row under the title (the Chat · Pins tabs). */
  tabs?: ReactNode;
}) {
  const Title = onTitleClick ? "button" : "div";

  return (
    <header className="sticky top-0 z-10 shrink-0 border-b border-border bg-glass-strong px-2 backdrop-blur-xl backdrop-saturate-150 sm:px-3">
      <div className="flex h-14 items-center gap-1">
        <Button asChild variant="ghost" size="icon" className="md:hidden" aria-label="Back">
          <Link to={backTo}>
            <ChevronLeft className="size-5" />
          </Link>
        </Button>

        <Title
          {...(onTitleClick ? { onClick: onTitleClick, type: "button" as const } : {})}
          className="flex min-w-0 items-center gap-2.5 rounded-lg p-1 pr-2.5 text-left outline-none transition-colors enabled:hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          {leading}
          <span className="min-w-0">
            <span className="block truncate text-[14px] font-semibold">{title}</span>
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

        <div className="ml-auto flex items-center gap-0.5">{actions}</div>
      </div>
      {tabs && <div className="-mb-px flex px-2 md:pl-3">{tabs}</div>}
    </header>
  );
}
