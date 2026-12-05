import type { ReactNode } from "react";
import { Link } from "react-router";
import { Plus } from "lucide-react";

import { BrandMark } from "@/components/brand";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ServerSummary } from "@/lib/api";
import { roomKey, useConversations, useServer, useServers } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useIslandStore } from "@/state/island";

import { ServerIcon } from "./server-icon";

/** Vertical rail: Home (direct messages), then each server, then "add a server". */
export function ServerRail({
  activeServerId,
  onAddServer,
}: {
  activeServerId: string | undefined;
  onAddServer: () => void;
}) {
  const servers = useServers();
  const homeUnread = useHomeUnread();

  return (
    <nav
      aria-label="Servers"
      className="flex w-[72px] shrink-0 flex-col items-center gap-2 overflow-y-auto py-3 [scrollbar-width:none]"
    >
      <RailItem to="/" label="Direct messages" active={!activeServerId} unread={homeUnread}>
        <span className="grid size-full place-items-center bg-card">
          <BrandMark className="size-7" />
        </span>
      </RailItem>

      <span className="my-1 h-px w-8 shrink-0 rounded-full bg-border" aria-hidden="true" />

      {servers.isPending &&
        Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="size-12 shrink-0 rounded-2xl" />)}

      {servers.data?.map((server) => (
        <ServerRailItem key={server.id} server={server} active={server.id === activeServerId} />
      ))}

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            onClick={onAddServer}
            aria-label="Add a server"
            className={cn(
              "group grid size-12 shrink-0 place-items-center rounded-3xl bg-card text-status-online outline-none transition-all duration-200",
              "hover:rounded-2xl hover:bg-status-online hover:text-chrome focus-visible:ring-3 focus-visible:ring-ring/50"
            )}
          >
            <Plus className="size-5" strokeWidth={2.25} />
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">Create or join a server</TooltipContent>
      </Tooltip>
    </nav>
  );
}

function ServerRailItem({ server, active }: { server: ServerSummary; active: boolean }) {
  // Server details carry the channel list, which tells us which rooms count as unread here.
  const detail = useServer(server.id);
  const unread = useIslandStore((state) =>
    (detail.data?.channels ?? []).some((c) => (state.unread[roomKey({ type: "CHANNEL", id: c.id })] ?? 0) > 0)
  );

  return (
    <RailItem to={`/s/${server.id}`} label={server.name} active={active} unread={unread}>
      <ServerIcon server={server} />
    </RailItem>
  );
}

function useHomeUnread(): boolean {
  const conversations = useConversations();
  return useIslandStore((state) =>
    (conversations.data ?? []).some(
      (c) => (state.unread[roomKey({ type: "CONVERSATION", id: c.id })] ?? 0) > 0
    )
  );
}

function RailItem({
  to,
  label,
  active,
  unread,
  children,
}: {
  to: string;
  label: string;
  active: boolean;
  unread: boolean;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link
          to={to}
          aria-label={unread ? `${label} (unread messages)` : label}
          aria-current={active ? "page" : undefined}
          className="group relative flex w-full shrink-0 justify-center outline-none"
        >
          {/* Indicator: dot for unread, short pill on hover, tall pill when active */}
          <span
            aria-hidden="true"
            className={cn(
              "absolute top-1/2 left-0 w-1 -translate-y-1/2 rounded-r-full bg-brand transition-all duration-200",
              active ? "h-8" : unread ? "h-2" : "h-0 group-hover:h-4"
            )}
          />
          <span
            className={cn(
              "size-12 overflow-hidden transition-all duration-200 group-focus-visible:ring-3 group-focus-visible:ring-ring/50",
              active ? "rounded-2xl" : "rounded-3xl group-hover:rounded-2xl"
            )}
          >
            {children}
          </span>
        </Link>
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}
