import { useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";

/**
 * Building blocks of the sectioned sidebar (Mentions / Pinned / Channels /
 * Direct messages): collapsible sections, row styling, counts and the
 * All | Unread filter.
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

/** All | Unread, remembered across visits. */
export function useListFilter(): [ListFilter, (filter: ListFilter) => void] {
  const [filter, setFilter] = useState<ListFilter>(() => {
    try {
      return localStorage.getItem(FILTER_KEY) === "unread" ? "unread" : "all";
    } catch {
      return "all";
    }
  });
  return [
    filter,
    (next) => {
      setFilter(next);
      try {
        localStorage.setItem(FILTER_KEY, next);
      } catch {
        /* storage unavailable */
      }
    },
  ];
}

export function ListFilterToggle({ value, onChange }: { value: ListFilter; onChange: (value: ListFilter) => void }) {
  return (
    <ToggleGroup
      type="single"
      value={value}
      onValueChange={(next) => next && onChange(next as ListFilter)}
      spacing={0}
      aria-label="Show conversations"
      className="grid w-full grid-cols-2 rounded-full bg-pill p-1"
    >
      {(["all", "unread"] as const).map((option) => (
        <ToggleGroupItem
          key={option}
          value={option}
          className={cn(
            "h-8 rounded-full! text-[13px] font-medium text-muted-foreground capitalize hover:bg-transparent",
            "data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:shadow-sm"
          )}
        >
          {option}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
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
    <Collapsible open={open} onOpenChange={toggle} className="mt-3 first:mt-1">
      <div className="flex items-center gap-1 pr-2 pl-1">
        <CollapsibleTrigger className="group/section flex min-w-0 flex-1 items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-medium text-subtle-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30">
          <ChevronRight className="size-3.5 transition-transform group-data-[state=open]/section:rotate-90" />
          {title}
        </CollapsibleTrigger>
        {action}
      </div>
      <CollapsibleContent className="mt-0.5 space-y-0.5 data-[state=closed]:hidden">{children}</CollapsibleContent>
    </Collapsible>
  );
}

/** Shared row look: a white elevated card when active, a soft hover otherwise. */
export function rowClassName(active: boolean): string {
  return cn(
    "relative flex items-center gap-2.5 rounded-xl outline-none transition-[background-color,box-shadow]",
    "focus-visible:ring-2 focus-visible:ring-ring/30",
    active
      ? "bg-row-active shadow-[0_1px_2px_rgb(0_0_0/0.06),0_2px_8px_rgb(0_0_0/0.04)]"
      : "hover:bg-foreground/[0.04]"
  );
}

/** Unread count pill: grey normally, solid for mentions. */
export function CountBadge({ count, strong = false }: { count: number; strong?: boolean }) {
  if (count <= 0) return null;
  return (
    <span
      className={cn(
        "ml-auto grid h-5 min-w-5 shrink-0 place-items-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums",
        strong ? "bg-primary text-primary-foreground" : "bg-foreground/[0.08] text-foreground"
      )}
    >
      {count > 99 ? "99+" : count}
      <span className="sr-only"> unread</span>
    </span>
  );
}
