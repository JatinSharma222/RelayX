import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Hash, LogOut, MoreHorizontal, Plus, Search, SquarePen, Trash2, UserPlus } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ConversationList } from "@/features/conversations/conversation-list";
import {
  CreateChannelDialog,
  DeleteChannelDialog,
  DeleteServerDialog,
  InviteDialog,
} from "@/features/servers/server-dialogs";
import { api, type ServerDetail } from "@/lib/api";
import { roomKey, serverKey, serversKey, useServer } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { leaveRoom } from "@/realtime/sync";
import { useUnread } from "@/state/island";
import { useTypists } from "@/state/live";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const shortcut = isMac ? "⌘K" : "Ctrl K";

/** Left column inside the panel: conversations, or the selected server's channels. */
export function ListColumn({
  activeConversationId,
  activeServerId,
  activeChannelId,
  onSearch,
}: {
  activeConversationId?: string;
  activeServerId?: string;
  activeChannelId?: string;
  onSearch: () => void;
}) {
  return (
    <div className="flex h-full min-w-0 flex-col bg-list pt-[env(safe-area-inset-top)]">
      {activeServerId ? (
        <ServerColumn serverId={activeServerId} activeChannelId={activeChannelId} />
      ) : (
        <MessagesColumn activeConversationId={activeConversationId} onSearch={onSearch} />
      )}
    </div>
  );
}

function ColumnHeader({ title, subtitle, action }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-start gap-2 px-5 pt-6 pb-3">
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-[26px] leading-tight font-bold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-0.5 text-[13px] text-muted-foreground">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

function RoundAction({ label, onClick, children }: { label: string; onClick?: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="secondary" size="icon-lg" onClick={onClick} aria-label={label} className="mt-0.5 bg-pill">
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

function MessagesColumn({
  activeConversationId,
  onSearch,
}: {
  activeConversationId?: string;
  onSearch: () => void;
}) {
  return (
    <>
      <ColumnHeader
        title="Messages"
        action={
          <RoundAction label="New Message" onClick={onSearch}>
            <SquarePen className="size-[18px]" />
          </RoundAction>
        }
      />

      <div className="px-4 pb-3">
        <button
          onClick={onSearch}
          aria-keyshortcuts={isMac ? "Meta+K" : "Control+K"}
          className="flex h-10 w-full items-center gap-2 rounded-full bg-pill px-4 text-left text-[14px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/20"
        >
          <Search className="size-4" />
          Search
          <Kbd className="ml-auto hidden bg-transparent md:inline-flex">{shortcut}</Kbd>
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        <ConversationList activeId={activeConversationId} onNewConversation={onSearch} />
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

function ServerColumn({ serverId, activeChannelId }: { serverId: string; activeChannelId?: string }) {
  const server = useServer(serverId);

  if (server.isPending) {
    return (
      <div className="space-y-3 px-5 pt-7" aria-busy="true">
        <Skeleton className="h-7 w-2/3" />
        <Skeleton className="h-3 w-1/4" />
        <div className="space-y-2 pt-6">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-9 w-full rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (server.isError) {
    return (
      <div className="px-5 pt-8 text-sm">
        <p className="text-muted-foreground">This server isn't available.</p>
        <Link to="/" className="mt-2 inline-block text-link hover:underline">
          Back to Messages
        </Link>
      </div>
    );
  }

  return <ServerColumnContent server={server.data} activeChannelId={activeChannelId} />;
}

function ServerColumnContent({ server, activeChannelId }: { server: ServerDetail; activeChannelId?: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const canManage = server.role === "OWNER" || server.role === "ADMIN";

  const leave = useMutation({
    mutationFn: () => api.leaveServer(server.id),
    onSuccess: async () => {
      server.channels.forEach((c) => leaveRoom({ type: "CHANNEL", id: c.id }));
      queryClient.removeQueries({ queryKey: serverKey(server.id) });
      await queryClient.invalidateQueries({ queryKey: serversKey });
      navigate("/", { replace: true });
    },
  });

  return (
    <>
      <ColumnHeader
        title={server.name}
        subtitle={`${server.memberCount} ${server.memberCount === 1 ? "member" : "members"}`}
        action={
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <Button variant="secondary" size="icon-lg" aria-label="Server options" className="mt-0.5 bg-pill">
                    <MoreHorizontal className="size-[18px]" />
                  </Button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent>Options</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end" className="w-52">
              {canManage && (
                <>
                  <DropdownMenuItem onSelect={() => setInviteOpen(true)}>
                    <UserPlus />
                    Invite People…
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setCreateOpen(true)}>
                    <Hash />
                    New Channel…
                  </DropdownMenuItem>
                </>
              )}
              {server.role === "OWNER" ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onSelect={() => setDeleteOpen(true)}>
                    <Trash2 />
                    Delete Server…
                  </DropdownMenuItem>
                </>
              ) : (
                <>
                  {canManage && <DropdownMenuSeparator />}
                  <DropdownMenuItem variant="destructive" onSelect={() => leave.mutate()} disabled={leave.isPending}>
                    <LogOut />
                    Leave Server
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />

      {canManage && (
        <div className="px-4 pb-2">
          <Button variant="secondary" className="h-10 w-full justify-start gap-2 bg-pill px-4" onClick={() => setInviteOpen(true)}>
            <UserPlus className="size-4" />
            Invite People
          </Button>
        </div>
      )}

      <div className="flex items-center justify-between px-5 pt-3 pb-1">
        <h2 className="text-[12px] font-semibold text-subtle-foreground">Channels</h2>
        {canManage && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                className="text-subtle-foreground"
                onClick={() => setCreateOpen(true)}
                aria-label="New Channel"
              >
                <Plus />
              </Button>
            </TooltipTrigger>
            <TooltipContent>New Channel</TooltipContent>
          </Tooltip>
        )}
      </div>

      <nav aria-label={`${server.name} channels`} className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        <ul className="space-y-0.5">
          {server.channels.map((channel) => (
            <li key={channel.id}>
              <ChannelRow
                serverId={server.id}
                channelId={channel.id}
                name={channel.name}
                active={channel.id === activeChannelId}
                canManage={canManage}
              />
            </li>
          ))}
        </ul>
      </nav>

      <InviteDialog server={server} open={inviteOpen} onOpenChange={setInviteOpen} />
      <CreateChannelDialog serverId={server.id} open={createOpen} onOpenChange={setCreateOpen} />
      <DeleteServerDialog server={server} open={deleteOpen} onOpenChange={setDeleteOpen} />
    </>
  );
}

function ChannelRow({
  serverId,
  channelId,
  name,
  active,
  canManage,
}: {
  serverId: string;
  channelId: string;
  name: string;
  active: boolean;
  canManage: boolean;
}) {
  const key = roomKey({ type: "CHANNEL", id: channelId });
  const unread = useUnread(key);
  const typing = useTypists(key).length > 0;
  const [deleteOpen, setDeleteOpen] = useState(false);

  return (
    <div
      className={cn(
        "group/channel relative flex h-10 items-center rounded-xl transition-colors",
        active ? "bg-sidebar-accent" : "hover:bg-black/[0.04] dark:hover:bg-white/[0.05]"
      )}
    >
      <Link
        to={`/s/${serverId}/${channelId}`}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-xl px-3 text-[15px] outline-none",
          "focus-visible:ring-2 focus-visible:ring-ring/30",
          canManage && "group-hover/channel:pr-10 group-focus-within/channel:pr-10",
          active
            ? "font-medium text-foreground"
            : unread
              ? "font-semibold text-foreground"
              : "text-muted-foreground hover:text-foreground"
        )}
      >
        <Hash className="size-4 shrink-0 opacity-70" />
        <span className="truncate">{name}</span>
        {typing && !active ? (
          <span className="ml-auto text-xs font-normal text-subtle-foreground italic">typing…</span>
        ) : (
          unread > 0 && (
            <span className="ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground tabular-nums">
              {unread > 99 ? "99+" : unread}
              <span className="sr-only"> unread</span>
            </span>
          )
        )}
      </Link>

      {canManage && (
        <>
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={`#${name} options`}
              className="absolute right-1.5 grid size-7 place-items-center rounded-full text-subtle-foreground opacity-0 outline-none transition-opacity group-hover/channel:opacity-100 hover:bg-black/[0.06] hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/30 data-[state=open]:opacity-100 dark:hover:bg-white/[0.08]"
            >
              <MoreHorizontal className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem variant="destructive" onSelect={() => setDeleteOpen(true)}>
                <Trash2 />
                Delete Channel…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <DeleteChannelDialog
            serverId={serverId}
            channel={{ id: channelId, name }}
            active={active}
            open={deleteOpen}
            onOpenChange={setDeleteOpen}
          />
        </>
      )}
    </div>
  );
}
