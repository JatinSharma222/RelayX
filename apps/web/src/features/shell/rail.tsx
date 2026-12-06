import type { ReactNode } from "react";
import { Link } from "react-router";
import { Plus } from "lucide-react";

import { BrandGlyph } from "@/components/brand";
import { initials, monogramTint } from "@/components/user-avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ServerSummary } from "@/lib/api";
import { roomKey, useConversations, useServers } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useIslandStore, useServerHasUnread, useServerMentions } from "@/state/island";

/** Slim rail of rounded-square tiles: Messages, your servers, add a server. */
export function Rail({
  activeServerId,
  onAddServer,
  className,
}: {
  activeServerId: string | undefined;
  onAddServer: () => void;
  className?: string;
}) {
  const servers = useServers();
  const messagesUnread = useMessagesUnread();

  return (
    <nav
      aria-label="Servers"
      className={cn(
        "flex w-rail shrink-0 flex-col items-center gap-tile-gap overflow-y-auto border-r border-hairline pt-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] [scrollbar-width:none]",
        className
      )}
    >
      <RailTile to="/" label="Direct messages" active={!activeServerId} unread={messagesUnread}>
        <BrandGlyph className="size-[1.375rem]" />
      </RailTile>

      <span className="my-0.5 h-px w-6 shrink-0 bg-hairline" aria-hidden="true" />

      {servers.isPending &&
        Array.from({ length: 2 }, (_, i) => <Skeleton key={i} className="size-tile shrink-0 rounded-tile" />)}

      {servers.data?.map((server) => (
        <ServerTile key={server.id} server={server} active={server.id === activeServerId} />
      ))}

      <RailTile label="Add a server" onClick={onAddServer} quiet>
        <Plus className="size-5" />
      </RailTile>
    </nav>
  );
}

function ServerTile({ server, active }: { server: ServerSummary; active: boolean }) {
  const unread = useServerHasUnread(server.id);
  const mentions = useServerMentions(server.id);

  return (
    <RailTile to={`/s/${server.id}`} label={server.name} active={active} unread={unread} mentions={mentions} filled>
      {server.iconUrl ? (
        <img src={server.iconUrl} alt="" className="size-full rounded-[inherit] object-cover" />
      ) : (
        <span
          aria-hidden="true"
          className={cn(
            "grid size-full place-items-center rounded-[inherit] text-[0.8125rem] font-semibold tracking-tight",
            monogramTint(server.id),
            !active && "opacity-85 transition-opacity group-hover/tile:opacity-100"
          )}
        >
          {initials(server.name)}
        </span>
      )}
    </RailTile>
  );
}

function useMessagesUnread(): boolean {
  const conversations = useConversations();
  return useIslandStore((state) =>
    (conversations.data ?? []).some((c) => {
      const key = roomKey({ type: "CONVERSATION", id: c.id });
      return (state.unread[key] ?? 0) > 0 && !state.prefs[key]?.muted;
    })
  );
}

function RailTile({
  to,
  onClick,
  label,
  active = false,
  unread = false,
  mentions = 0,
  quiet = false,
  filled = false,
  children,
}: {
  to?: string;
  onClick?: () => void;
  label: string;
  active?: boolean;
  unread?: boolean;
  /** @mentions of you, shown as a badge on the tile's corner. */
  mentions?: number;
  /** No tile fill until hovered (the + button). */
  quiet?: boolean;
  /** The child paints the whole tile (server monograms and icons). */
  filled?: boolean;
  children: ReactNode;
}) {
  const className = cn(
    "group/tile relative grid size-tile shrink-0 place-items-center rounded-tile outline-none transition-[background-color,box-shadow,color]",
    "focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent",
    filled
      ? cn("text-white", active && "ring-2 ring-foreground/70 ring-offset-2 ring-offset-chrome")
      : active
      ? "bg-primary text-primary-foreground ring-2 ring-primary/25 ring-offset-0"
      : quiet
        ? "text-rail-foreground hover:bg-tile hover:text-rail-active"
        : "bg-tile text-rail-active hover:bg-row-active"
  );

  const content = (
    <>
      {/* Selected / unread marker on the rail's edge. */}
      {(active || unread) && (
        <span
          aria-hidden="true"
          className={cn(
            "absolute left-[calc((var(--rx-tile)-var(--rx-rail-w))/2)] w-1 rounded-r-full bg-foreground transition-[height]",
            active ? "h-6" : "h-2"
          )}
        />
      )}
      {children}
      {mentions > 0 && (
        <span
          aria-hidden="true"
          className="absolute -right-1 -bottom-1 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[0.625rem] leading-none font-semibold text-white tabular-nums ring-2 ring-chrome"
        >
          {mentions > 9 ? "9+" : mentions}
        </span>
      )}
    </>
  );

  const accessibleName =
    mentions > 0 ? `${label}, ${mentions} mention${mentions === 1 ? "" : "s"}` : unread ? `${label}, unread messages` : label;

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
