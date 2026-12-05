import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Hash, LogOut, MoreHorizontal, Plus, Search, SquarePen, UserPlus } from "lucide-react";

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
import { ServerIcon } from "@/features/servers/server-icon";
import { CreateChannelDialog, InviteDialog } from "@/features/servers/server-dialogs";
import { api, type ServerSummary } from "@/lib/api";
import { roomKey, serverKey, serversKey, useServer, useServers } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { leaveRoom } from "@/realtime/sync";
import { useIslandStore, useUnread } from "@/state/island";
import { useTypists } from "@/state/live";

import { YouMenu } from "./you-menu";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const shortcut = isMac ? "⌘K" : "Ctrl K";

// ---------------------------------------------------------------------------
// Persisted disclosure state
// ---------------------------------------------------------------------------

function useDisclosure(key: string, initial: boolean): [boolean, () => void] {
  const storageKey = `relayx:open:${key}`;
  const [open, setOpen] = useState(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      return saved === null ? initial : saved === "1";
    } catch {
      return initial;
    }
  });

  function toggle() {
    setOpen((value) => {
      try {
        localStorage.setItem(storageKey, value ? "0" : "1");
      } catch {
        /* storage unavailable */
      }
      return !value;
    });
  }

  return [open, toggle];
}

// ---------------------------------------------------------------------------
// Sidebar
// ---------------------------------------------------------------------------

export function Sidebar({
  activeConversationId,
  activeServerId,
  activeChannelId,
  onSearch,
  onAddServer,
  onEditProfile,
}: {
  activeConversationId?: string;
  activeServerId?: string;
  activeChannelId?: string;
  onSearch: () => void;
  onAddServer: () => void;
  onEditProfile: () => void;
}) {
  const [serversOpen, toggleServers] = useDisclosure("section:servers", true);
  const [messagesOpen, toggleMessages] = useDisclosure("section:messages", true);

  return (
    <aside
      aria-label="Sidebar"
      className="flex h-full min-w-0 flex-col bg-sidebar pt-[env(safe-area-inset-top)] text-sidebar-foreground"
    >
      {/* Search + compose */}
      <div className="flex items-center gap-1.5 px-3 pt-3 pb-2">
        <button
          onClick={onSearch}
          aria-keyshortcuts={isMac ? "Meta+K" : "Control+K"}
          className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-lg bg-black/[0.05] px-2.5 text-left text-[13px] text-muted-foreground outline-none transition-colors hover:bg-black/[0.07] focus-visible:ring-3 focus-visible:ring-ring/40 dark:bg-white/[0.07] dark:hover:bg-white/[0.1]"
        >
          <Search className="size-3.5 shrink-0" />
          <span className="truncate">Search</span>
          <Kbd className="ml-auto hidden bg-transparent text-[11px] md:inline-flex">{shortcut}</Kbd>
        </button>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              onClick={onSearch}
              aria-label="New message"
              className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-black/[0.05] hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/40 dark:hover:bg-white/[0.07]"
            >
              <SquarePen className="size-[18px]" />
            </button>
          </TooltipTrigger>
          <TooltipContent>New Message</TooltipContent>
        </Tooltip>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <Section
          title="Servers"
          open={serversOpen}
          onToggle={toggleServers}
          action={
            <SectionAction label="Add Server" onClick={onAddServer}>
              <Plus className="size-4" />
            </SectionAction>
          }
        >
          <ServerList activeServerId={activeServerId} activeChannelId={activeChannelId} onAddServer={onAddServer} />
        </Section>

        <Section
          title="Messages"
          open={messagesOpen}
          onToggle={toggleMessages}
          action={
            <SectionAction label="New Message" onClick={onSearch}>
              <Plus className="size-4" />
            </SectionAction>
          }
        >
          <ConversationList activeId={activeConversationId} onNewConversation={onSearch} />
        </Section>
      </div>

      <div className="border-t border-sidebar-border p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <YouMenu onEditProfile={onEditProfile} />
      </div>
    </aside>
  );
}

function Section({
  title,
  open,
  onToggle,
  action,
  children,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="mt-3 first:mt-1">
      <div className="group/section flex h-7 items-center pr-1 pl-2">
        <button
          onClick={onToggle}
          aria-expanded={open}
          className="flex flex-1 items-center gap-1 text-[11px] font-semibold text-subtle-foreground outline-none focus-visible:text-foreground"
        >
          {title}
          <ChevronRight
            className={cn(
              "size-3 opacity-0 transition-[opacity,transform] duration-150 group-hover/section:opacity-100",
              open && "rotate-90"
            )}
          />
        </button>
        <span className="opacity-0 transition-opacity group-focus-within/section:opacity-100 group-hover/section:opacity-100">
          {action}
        </span>
      </div>
      {open && children}
    </section>
  );
}

function SectionAction({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          onClick={onClick}
          aria-label={label}
          className="grid size-6 place-items-center rounded-md text-subtle-foreground outline-none hover:bg-black/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 dark:hover:bg-white/[0.08]"
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

// ---------------------------------------------------------------------------
// Servers
// ---------------------------------------------------------------------------

/** Shared row styling for the source list. */
export function rowClass(active: boolean) {
  return cn(
    "flex h-8 items-center gap-2 rounded-md px-2 text-[14px] outline-none transition-colors",
    "focus-visible:ring-2 focus-visible:ring-ring/40",
    active ? "bg-sidebar-accent text-foreground" : "hover:bg-black/[0.04] dark:hover:bg-white/[0.05]"
  );
}

function ServerList({
  activeServerId,
  activeChannelId,
  onAddServer,
}: {
  activeServerId?: string;
  activeChannelId?: string;
  onAddServer: () => void;
}) {
  const servers = useServers();

  if (servers.isPending) {
    return (
      <div className="space-y-1.5 px-2 py-1" aria-busy="true">
        <Skeleton className="h-6 w-3/4" />
        <Skeleton className="h-6 w-2/3" />
      </div>
    );
  }

  if (servers.isError) {
    return <p className="px-2 py-1 text-[13px] text-muted-foreground">Couldn't load servers.</p>;
  }

  if (servers.data.length === 0) {
    return (
      <button onClick={onAddServer} className={cn(rowClass(false), "w-full text-muted-foreground")}>
        <span className="grid size-6 place-items-center rounded-md border border-dashed border-input">
          <Plus className="size-3.5" />
        </span>
        Create or join a server
      </button>
    );
  }

  return (
    <ul className="space-y-px">
      {servers.data.map((server) => (
        <li key={server.id}>
          <ServerGroup
            server={server}
            active={server.id === activeServerId}
            activeChannelId={server.id === activeServerId ? activeChannelId : undefined}
          />
        </li>
      ))}
    </ul>
  );
}

function ServerGroup({
  server,
  active,
  activeChannelId,
}: {
  server: ServerSummary;
  active: boolean;
  activeChannelId?: string;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const detail = useServer(server.id);
  const [open, toggle] = useDisclosure(`server:${server.id}`, true);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  const channels = detail.data?.channels ?? [];
  const canManage = server.role === "OWNER" || server.role === "ADMIN";
  const hasUnread = useIslandStore((state) =>
    channels.some((c) => (state.unread[roomKey({ type: "CHANNEL", id: c.id })] ?? 0) > 0)
  );

  const leave = useMutation({
    mutationFn: () => api.leaveServer(server.id),
    onSuccess: async () => {
      channels.forEach((c) => leaveRoom({ type: "CHANNEL", id: c.id }));
      queryClient.removeQueries({ queryKey: serverKey(server.id) });
      await queryClient.invalidateQueries({ queryKey: serversKey });
      if (active) navigate("/", { replace: true });
    },
  });

  // Children show when expanded, or always for the channel you're in.
  const showChannels = open || active;

  return (
    <div>
      <div className={cn("group/server", rowClass(false), "pr-1 pl-1")}>
        <button
          onClick={toggle}
          aria-expanded={showChannels}
          aria-label={`${showChannels ? "Collapse" : "Expand"} ${server.name}`}
          className="grid size-5 shrink-0 place-items-center rounded text-subtle-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          <ChevronRight className={cn("size-3.5 transition-transform duration-150", showChannels && "rotate-90")} />
        </button>
        <Link
          to={`/s/${server.id}`}
          className="flex min-w-0 flex-1 items-center gap-2 outline-none focus-visible:underline"
        >
          <ServerIcon server={server} />
          <span className={cn("truncate", hasUnread && !showChannels && "font-semibold")}>{server.name}</span>
          {hasUnread && !showChannels && (
            <span className="ml-auto size-2 shrink-0 rounded-full bg-primary" aria-label="Unread messages" />
          )}
        </Link>

        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={`${server.name} options`}
            className="grid size-6 shrink-0 place-items-center rounded-md text-subtle-foreground opacity-0 outline-none transition-opacity group-hover/server:opacity-100 hover:bg-black/[0.06] focus-visible:opacity-100 data-[state=open]:opacity-100 dark:hover:bg-white/[0.08]"
          >
            <MoreHorizontal className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-52">
            {canManage && (
              <>
                <DropdownMenuItem onSelect={() => setInviteOpen(true)} disabled={!detail.data}>
                  <UserPlus />
                  Invite People…
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setCreateOpen(true)}>
                  <Hash />
                  New Channel…
                </DropdownMenuItem>
              </>
            )}
            {server.role !== "OWNER" && (
              <>
                {canManage && <DropdownMenuSeparator />}
                <DropdownMenuItem variant="destructive" onSelect={() => leave.mutate()} disabled={leave.isPending}>
                  <LogOut />
                  Leave Server
                </DropdownMenuItem>
              </>
            )}
            {server.role === "OWNER" && (
              <>
                <DropdownMenuSeparator />
                <p className="px-2 py-1.5 text-xs text-muted-foreground">You own this server.</p>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {showChannels && (
        <ul className="mt-px space-y-px">
          {detail.isPending && (
            <li className="py-1 pl-10">
              <Skeleton className="h-5 w-1/2" />
            </li>
          )}
          {channels.map((channel) => (
            <li key={channel.id}>
              <ChannelRow
                serverId={server.id}
                channelId={channel.id}
                name={channel.name}
                active={channel.id === activeChannelId}
              />
            </li>
          ))}
        </ul>
      )}

      {detail.data && <InviteDialog server={detail.data} open={inviteOpen} onOpenChange={setInviteOpen} />}
      <CreateChannelDialog serverId={server.id} open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}

function ChannelRow({
  serverId,
  channelId,
  name,
  active,
}: {
  serverId: string;
  channelId: string;
  name: string;
  active: boolean;
}) {
  const key = roomKey({ type: "CHANNEL", id: channelId });
  const unread = useUnread(key);
  const typing = useTypists(key).length > 0;

  return (
    <Link
      to={`/s/${serverId}/${channelId}`}
      aria-current={active ? "page" : undefined}
      className={cn(rowClass(active), "pl-9", !active && !unread && "text-muted-foreground")}
    >
      <Hash className={cn("size-4 shrink-0", active ? "text-primary" : "text-subtle-foreground")} />
      <span className={cn("truncate", unread > 0 && !active && "font-semibold text-foreground")}>{name}</span>
      {typing && !active ? (
        <span className="ml-auto text-xs text-subtle-foreground">typing…</span>
      ) : (
        unread > 0 && (
          <span className="ml-auto text-xs font-medium text-subtle-foreground tabular-nums">
            {unread > 99 ? "99+" : unread}
            <span className="sr-only"> unread</span>
          </span>
        )
      )}
    </Link>
  );
}
