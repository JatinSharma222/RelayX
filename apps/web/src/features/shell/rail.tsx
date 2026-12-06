import type { ReactNode } from "react";
import { Link } from "react-router";
import { MessageCircle, Plus, Search } from "lucide-react";

import { BrandGlyph } from "@/components/brand";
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
  onShowShortcuts,
  className,
}: {
  activeServerId: string | undefined;
  onSearch: () => void;
  onAddServer: () => void;
  onEditProfile: () => void;
  onShowShortcuts: () => void;
  className?: string;
}) {
  const servers = useServers();
  const messagesUnread = useMessagesUnread();

  return (
    <nav
      aria-label="Navigation"
      className={cn(
        "flex w-16 shrink-0 flex-col items-center bg-rail pt-[max(1rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] text-rail-foreground",
        className
      )}
    >
      <Link
        to="/"
        aria-label="RelayX home"
        className="mb-5 grid size-10 place-items-center rounded-full text-white outline-none focus-visible:ring-2 focus-visible:ring-white/50"
      >
        <BrandGlyph className="size-[26px]" />
      </Link>

      <div className="flex min-h-0 w-full flex-1 flex-col items-center gap-2 overflow-y-auto [scrollbar-width:none]">
        <RailButton to="/" label="Messages" active={!activeServerId} unread={messagesUnread}>
          <MessageCircle className="size-5" />
        </RailButton>

        <span className="my-1.5 h-px w-5 shrink-0 bg-white/10" aria-hidden="true" />

        {servers.isPending &&
          Array.from({ length: 2 }, (_, i) => <Skeleton key={i} className="size-9 shrink-0 rounded-full bg-white/10" />)}

        {servers.data?.map((server) => (
          <ServerButton key={server.id} server={server} active={server.id === activeServerId} />
        ))}

        <RailButton label="Add a Server" onClick={onAddServer}>
          <Plus className="size-5" />
        </RailButton>
      </div>

      <div className="mt-2 flex flex-col items-center gap-1.5">
        <RailButton label="Search" onClick={onSearch}>
          <Search className="size-5" />
        </RailButton>
        <YouMenu compact onEditProfile={onEditProfile} onShowShortcuts={onShowShortcuts} />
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
        <img src={server.iconUrl} alt="" className="size-7 rounded-full object-cover" />
      ) : (
        <span
          aria-hidden="true"
          className={cn(
            "grid size-7 place-items-center rounded-full text-[10px] font-semibold tracking-wide transition-colors",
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
    "relative grid size-10 shrink-0 place-items-center rounded-full outline-none transition-colors",
    "focus-visible:ring-2 focus-visible:ring-white/50",
    active ? "bg-white/[0.14] text-rail-active" : "hover:bg-white/[0.08] hover:text-rail-active"
  );

  const content = (
    <>
      {children}
      {unread && (
        <span
          aria-hidden="true"
          className="absolute top-1 right-1 size-2 rounded-full bg-white ring-2 ring-rail"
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
