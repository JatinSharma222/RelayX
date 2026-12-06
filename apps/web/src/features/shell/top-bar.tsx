import type { ReactNode } from "react";
import { Link } from "react-router";
import { CircleHelp, PanelLeft, Search } from "lucide-react";

import { BrandGlyph } from "@/components/brand";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import { YouMenu } from "./you-menu";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** The window's title bar: sidebar toggle, search, help and your account. */
export function TopBar({
  sidebarOpen,
  onToggleSidebar,
  onSearch,
  onShowShortcuts,
  onEditProfile,
  className,
}: {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onSearch: () => void;
  onShowShortcuts: () => void;
  onEditProfile: () => void;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "flex h-14 shrink-0 items-center gap-2 border-b border-border pt-[env(safe-area-inset-top)] pr-3 pl-3 md:pl-4",
        className
      )}
    >
      <Link
        to="/"
        aria-label="RelayX home"
        className="grid size-9 shrink-0 place-items-center rounded-xl outline-none hover:bg-row-hover focus-visible:ring-2 focus-visible:ring-ring/30 md:hidden"
      >
        <BrandGlyph className="size-6" />
      </Link>

      <BarButton
        label={sidebarOpen ? "Hide sidebar" : "Show sidebar"}
        onClick={onToggleSidebar}
        pressed={sidebarOpen}
        className="hidden md:grid"
      >
        <PanelLeft className="size-[18px]" />
      </BarButton>

      <button
        type="button"
        onClick={onSearch}
        aria-keyshortcuts={isMac ? "Meta+K" : "Control+K"}
        className={cn(
          "flex h-9 w-full max-w-md min-w-0 items-center gap-2.5 rounded-full bg-pill px-3.5 text-left text-[13px] text-muted-foreground outline-none",
          "ring-1 ring-border transition-colors hover:bg-row-active hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/20 md:ml-1"
        )}
      >
        <Search className="size-4 shrink-0" />
        <span className="truncate">Search people, channels and messages</span>
        <Kbd className="ml-auto hidden bg-transparent sm:inline-flex">{isMac ? "⌘K" : "Ctrl K"}</Kbd>
      </button>

      <div className="ml-auto flex shrink-0 items-center gap-1">
        <BarButton label="Keyboard shortcuts" onClick={onShowShortcuts} className="hidden sm:grid">
          <CircleHelp className="size-[18px]" />
        </BarButton>
        <YouMenu onEditProfile={onEditProfile} onShowShortcuts={onShowShortcuts} compact />
      </div>
    </header>
  );
}

function BarButton({
  label,
  onClick,
  pressed,
  className,
  children,
}: {
  label: string;
  onClick: () => void;
  pressed?: boolean;
  className?: string;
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
            "grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground outline-none transition-colors",
            "hover:bg-row-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30",
            className
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}
