import { useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { create } from "zustand";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

/**
 * Building blocks of the sectioned sidebar (quick links, then Pinned /
 * Channels / Direct messages): collapsible sections, row styling, counts and
 * the All | Unread filter state.
 */

export type ListFilter = "all" | "unread";

const FILTER_KEY = "relayx:list-filter";
const COLLAPSED_KEY = "relayx:collapsed-sections";

function readCollapsed(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? "{}") as Record<string, boolean>;
  } catch {
    return {};
  }
}

function readFilter(): ListFilter {
  try {
    return localStorage.getItem(FILTER_KEY) === "unread" ? "unread" : "all";
  } catch {
    return "all";
  }
}

const useFilterStore = create<{ filter: ListFilter; setFilter: (filter: ListFilter) => void }>((set) => ({
  filter: readFilter(),
  setFilter: (filter) => {
    set({ filter });
    try {
      localStorage.setItem(FILTER_KEY, filter);
    } catch {
      /* storage unavailable */
    }
  },
}));

/** All | Unread, shared by the top bar and the sidebar, remembered across visits. */
export function useListFilter(): [ListFilter, (filter: ListFilter) => void] {
  return [useFilterStore((state) => state.filter), useFilterStore((state) => state.setFilter)];
}

/** A titled, collapsible group of rows; open/closed is remembered per `id`. */
export function SidebarSection({
  id,
  title,
  action,
  children,
}: {
  id: string;
  title: string;
  /** e.g. a "+" button, shown at the end of the heading. */
  action?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => !readCollapsed()[id]);

  function toggle(next: boolean) {
    setOpen(next);
    try {
      const collapsed = readCollapsed();
      if (next) delete collapsed[id];
      else collapsed[id] = true;
      localStorage.setItem(COLLAPSED_KEY, JSON.stringify(collapsed));
    } catch {
      /* storage unavailable */
    }
  }

  return (
    <Collapsible open={open} onOpenChange={toggle} className="mt-5 first:mt-3">
      <div className="group/heading flex items-center gap-1 pr-1.5">
        <CollapsibleTrigger className="group/section flex h-row min-w-0 flex-1 items-center gap-2 rounded-row px-2.5 text-nav text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30">
          <ChevronRight className="size-3.5 fill-current text-subtle-foreground transition-transform group-data-[state=open]/section:rotate-90" />
          {title}
        </CollapsibleTrigger>
        {action}
      </div>
      <CollapsibleContent className="space-y-0.5 data-[state=closed]:hidden">{children}</CollapsibleContent>
    </Collapsible>
  );
}

/** Shared row look (h-row, rounded-row): a soft grey highlight when active, a fainter one on hover. */
export function rowClassName(active: boolean): string {
  return cn(
    "relative flex h-row items-center gap-3 rounded-row px-2.5 text-nav outline-none transition-colors",
    "focus-visible:ring-2 focus-visible:ring-ring/30",
    active ? "bg-row-active" : "hover:bg-row-hover"
  );
}

/** Unread count pill: grey normally, solid for mentions. */
export function CountBadge({ count, strong = false }: { count: number; strong?: boolean }) {
  if (count <= 0) return null;
  return (
    <span
      className={cn(
        "ml-auto grid h-5 min-w-5 shrink-0 place-items-center rounded-full px-1.5 text-[length:max(0.6875rem,10px)] font-semibold tabular-nums",
        strong ? "bg-primary text-primary-foreground" : "bg-pill text-foreground"
      )}
    >
      {count > 99 ? "99+" : count}
      <span className="sr-only"> unread</span>
    </span>
  );
}
