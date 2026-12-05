import type { ReactNode } from "react";
import { Link } from "react-router";
import { MessageCircle, Plus, Search } from "lucide-react";

import { BrandMark } from "@/components/brand";
import { initials } from "@/components/user-avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ServerSummary } from "@/lib/api";
import { roomKey, useConversations, useServer, useServers } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useIslandStore } from "@/state/island";

import { YouMenu } from "./you-menu";

/** Slim icon rail: messages, servers, add server; search and account at the bottom. */
export function Rail({
  activeServerId,
  onSearch,
  onAddServer,
  onEditProfile,
  className,
}: {
  activeServerId: string | undefined;
  onSearch: () => void;
  onAddServer: () => void;
  onEditProfile: () => void;
  className?: string;
}) {
  const servers = useServers();
  const messagesUnread = useMessagesUnread();

  return (
    <nav
      aria-label="Navigation"
      className={cn(
        "flex w-[68px] shrink-0 flex-col items-center bg-rail pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] text-rail-foreground",
        className
      )}
    >
      <Link to="/" aria-label="RelayX home" className="mb-4 rounded-[10px] outline-none focus-visible:ring-2 focus-visible:ring-white/50">
        <BrandMark inverted className="size-8" />
      </Link>

      <div className="flex min-h-0 w-full flex-1 flex-col items-center gap-1.5 overflow-y-auto [scrollbar-width:none]">
        <RailButton to="/" label="Messages" active={!activeServerId} unread={messagesUnread}>
          <MessageCircle className="size-[22px]" />
        </RailButton>

        <span className="my-2 h-px w-6 shrink-0 bg-white/10" aria-hidden="true" />

        {servers.isPending &&
          Array.from({ length: 2 }, (_, i) => <Skeleton key={i} className="size-10 shrink-0 rounded-full bg-white/10" />)}

        {servers.data?.map((server) => (
          <ServerButton key={server.id} server={server} active={server.id === activeServerId} />
        ))}

        <RailButton label="Add a Server" onClick={onAddServer}>
          <Plus className="size-[22px]" />
        </RailButton>
      </div>

      <div className="mt-2 flex flex-col items-center gap-1.5">
        <RailButton label="Search" onClick={onSearch}>
          <Search className="size-[21px]" />
        </RailButton>
        <YouMenu compact onEditProfile={onEditProfile} />
      </div>
    </nav>
  );
}

function ServerButton({ server, active }: { server: ServerSummary; active: boolean }) {
  const detail = useServer(server.id);
  const unread = useIslandStore((state) =>
    (detail.data?.channels ?? []).some((c) => (state.unread[roomKey({ type: "CHANNEL", id: c.id })] ?? 0) > 0)
  );

  return (
    <RailButton to={`/s/${server.id}`} label={server.name} active={active} unread={unread}>
      {server.iconUrl ? (
        <img src={server.iconUrl} alt="" className="size-8 rounded-full object-cover" />
      ) : (
        <span
          aria-hidden="true"
          className={cn(
            "grid size-8 place-items-center rounded-full text-[11px] font-semibold tracking-wide transition-colors",
            active ? "bg-white text-black" : "bg-white/12 text-white/85"
          )}
        >
          {initials(server.name)}
        </span>
      )}
    </RailButton>
  );
}

function useMessagesUnread(): boolean {
  const conversations = useConversations();
  return useIslandStore((state) =>
    (conversations.data ?? []).some((c) => (state.unread[roomKey({ type: "CONVERSATION", id: c.id })] ?? 0) > 0)
  );
}

function RailButton({
  to,
  onClick,
  label,
  active = false,
  unread = false,
  children,
}: {
  to?: string;
  onClick?: () => void;
  label: string;
  active?: boolean;
  unread?: boolean;
  children: ReactNode;
}) {
  const className = cn(
    "relative grid size-11 shrink-0 place-items-center rounded-full outline-none transition-colors",
    "focus-visible:ring-2 focus-visible:ring-white/50",
    active ? "bg-white/12 text-rail-active" : "hover:bg-white/8 hover:text-rail-active"
  );

  const content = (
    <>
      {children}
      {unread && (
        <span
          aria-hidden="true"
          className="absolute top-1.5 right-1.5 size-2 rounded-full bg-white ring-2 ring-rail"
        />
      )}
    </>
  );

  const accessibleName = unread ? `${label}, unread messages` : label;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {to ? (
          <Link to={to} aria-label={accessibleName} aria-current={active ? "page" : undefined} className={className}>
            {content}
          </Link>
        ) : (
          <button type="button" onClick={onClick} aria-label={accessibleName} className={className}>
            {content}
          </button>
        )}
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}
