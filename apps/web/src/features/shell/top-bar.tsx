import type { ReactNode } from "react";
import { Link } from "react-router";
import { CircleHelp, History, PanelLeft, Search, SlidersHorizontal } from "lucide-react";

import { BrandGlyph } from "@/components/brand";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import { useListFilter } from "./sidebar";
import { YouMenu } from "./you-menu";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * The window's title bar: sidebar toggle, the search pill (with the unread
 * filter and search at its end) and recents on the left; the Island floats in
 * the centre; help and your account on the right.
 */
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
  const [filter, setFilter] = useListFilter();
  const unreadOnly = filter === "unread";

  return (
    <header
      className={cn(
        "flex h-[calc(var(--rx-topbar-h)+env(safe-area-inset-top,0px))] shrink-0 items-center gap-2 border-b border-hairline pt-safe-top pr-3 pl-3 md:pl-4 [@media(height<30rem)]:in-data-keyboard:hidden",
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
        <PanelLeft />
      </BarButton>

      {/* The pill: the text area opens search; the two icons at its end are their own buttons. */}
      <div
        className={cn(
          "flex h-8 w-full min-w-0 items-center rounded-full bg-pill pr-1 ring-1 ring-hairline transition-colors touch:h-control touch:pr-0 md:ml-1 md:w-[40%] md:max-w-xl md:max-lg:max-w-64",
          "focus-within:ring-foreground/25 hover:bg-row-active"
        )}
      >
        <button
          type="button"
          onClick={onSearch}
          aria-keyshortcuts={isMac ? "Meta+K" : "Control+K"}
          className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-full pl-3.5 text-left text-[0.75rem] text-muted-foreground outline-none hover:text-foreground touch:text-[0.9375rem]"
        >
          <span className="truncate">Search RelayX</span>
          <Kbd className="ml-auto hidden bg-transparent lg:inline-flex">{isMac ? "⌘K" : "Ctrl K"}</Kbd>
        </button>
        <BarButton
          label={unreadOnly ? "Show all rooms" : "Show unread rooms only"}
          onClick={() => setFilter(unreadOnly ? "all" : "unread")}
          pressed={unreadOnly}
          className="size-6"
        >
          <SlidersHorizontal />
        </BarButton>
        <BarButton label="Search" onClick={onSearch} className="size-6 max-md:hidden">
          <Search />
        </BarButton>
      </div>

      <BarButton label="Recent conversations" onClick={onSearch} className="hidden sm:grid">
        <History />
      </BarButton>

      <div className="ml-auto flex shrink-0 items-center gap-1">
        <BarButton label="Keyboard shortcuts" onClick={onShowShortcuts} className="hidden sm:grid">
          <CircleHelp />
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
            "grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground outline-none transition-colors touch:size-control [&_svg]:size-icon",
            "hover:bg-row-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30 aria-pressed:text-foreground",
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
