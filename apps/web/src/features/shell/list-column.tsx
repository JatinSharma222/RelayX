import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useQueries } from "@tanstack/react-query";
import { AtSign, BellOff, Check, ChevronDown, Hash, ListFilter as ListFilterIcon, LogOut, Plus, SquarePen, Trash2, UserPlus } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ConversationList, ConversationRow } from "@/features/conversations/conversation-list";
import {
  CreateChannelDialog,
  DeleteChannelDialog,
  DeleteServerDialog,
  InviteDialog,
  LeaveServerDialog,
} from "@/features/servers/server-dialogs";
import { api, type ServerDetail } from "@/lib/api";
import { roomKey, serverKey, useConversations, useServer } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useIslandStore, useMentionCount, useRoomPrefs, useTotalMentions, useUnread } from "@/state/island";
import { useTypists } from "@/state/live";

import { RoomContextMenu, RoomMenuButton } from "./room-menu";
import {
  CountBadge,
  rowClassName,
  SidebarSection,
  useListFilter,
  type ListFilter,
} from "./sidebar";

/**
 * The sidebar: the server (or Direct messages) title with a compose button,
 * quick links (Mentions, Unreads only), then sections — Pinned, the server's
 * Channels when a server is open, and Direct messages.
 */
export function ListColumn({
  activeConversationId,
  activeServerId,
  activeChannelId,
  mentionsActive = false,
  onSearch,
}: {
  activeConversationId?: string;
  activeServerId?: string;
  activeChannelId?: string;
  /** The Mentions view is open. */
  mentionsActive?: boolean;
  onSearch: () => void;
}) {
  const [filter, setFilter] = useListFilter();

  return (
    <div className="flex h-full min-w-0 flex-col bg-list">
      {activeServerId ? (
        <ServerHeader serverId={activeServerId} onSearch={onSearch} />
      ) : (
        <ColumnHeader
          title="Direct messages"
          action={
            <ComposeButton label="New message" onClick={onSearch}>
              <SquarePen className="size-4" />
            </ComposeButton>
          }
        />
      )}

      <nav aria-label="Conversations and channels" className="min-h-0 flex-1 overflow-y-auto px-2.5 pt-3 pb-4">
        <MentionsRow active={mentionsActive} />
        <QuickLink
          icon={<ListFilterIcon className="size-4" />}
          label="Unreads only"
          pressed={filter === "unread"}
          onClick={() => setFilter(filter === "unread" ? "all" : "unread")}
        />

        <div className="-mx-2.5 mt-3 h-px bg-border" aria-hidden="true" />

        <PinnedSection
          activeConversationId={activeConversationId}
          activeChannelId={activeChannelId}
          filter={filter}
        />

        {activeServerId && (
          <ChannelsSection serverId={activeServerId} activeChannelId={activeChannelId} filter={filter} />
        )}

        <SidebarSection
          id="direct-messages"
          title="Direct messages"
          action={
            <SectionAction label="New message" onClick={onSearch}>
              <Plus />
            </SectionAction>
          }
        >
          <ConversationList
            activeId={activeConversationId}
            onNewConversation={onSearch}
            filter={filter}
            compact
          />
          <AddRow label="Add people" onClick={onSearch} />
        </SidebarSection>
      </nav>
    </div>
  );
}

function MentionsRow({ active }: { active: boolean }) {
  const total = useTotalMentions();
  return (
    <Link
      to="/mentions"
      aria-current={active ? "page" : undefined}
      className={cn(
        "h-8 px-2.5 text-[14px]",
        rowClassName(active),
        total > 0 || active ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground"
      )}
    >
      <AtSign className="size-4 shrink-0 opacity-80" />
      <span className="flex-1">Mentions</span>
      <CountBadge count={total} strong />
    </Link>
  );
}

function QuickLink({
  icon,
  label,
  pressed,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  pressed: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      className={cn(
        "mt-px h-8 w-full px-2.5 text-left text-[14px]",
        rowClassName(false),
        pressed ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground"
      )}
    >
      <span className="shrink-0 opacity-80">{icon}</span>
      <span className="flex-1">{label}</span>
      {pressed && <Check className="size-4 shrink-0" aria-hidden="true" />}
    </button>
  );
}

/** "+ Add channels" / "+ Add people" at the end of a section. */
function AddRow({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn("h-8 w-full px-2.5 text-left text-[14px] text-muted-foreground hover:text-foreground", rowClassName(false))}
    >
      <span className="grid size-5 shrink-0 place-items-center rounded-md bg-pill">
        <Plus className="size-3.5" />
      </span>
      {label}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Header pieces
// ---------------------------------------------------------------------------

function ColumnHeader({ title, action }: { title: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex h-15 shrink-0 items-center gap-2 border-b border-border pr-3 pl-4">
      <h1 className="min-w-0 flex-1 truncate text-[17px] font-semibold tracking-tight">{title}</h1>
      {action}
    </div>
  );
}

const COMPOSE_BUTTON = cn(
  "grid size-8 shrink-0 place-items-center rounded-[10px] text-muted-foreground ring-1 ring-border outline-none transition-colors",
  "hover:bg-row-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30 data-[state=open]:bg-row-active"
);

/** The square compose button beside the sidebar title. */
function ComposeButton({ label, onClick, children }: { label: string; onClick?: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" onClick={onClick} aria-label={label} className={COMPOSE_BUTTON}>
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function SectionAction({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          aria-label={label}
          className="grid size-6 place-items-center rounded-md text-subtle-foreground opacity-0 outline-none transition-opacity group-hover/heading:opacity-100 hover:bg-row-hover hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/30 [&_svg]:size-3.5"
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

function ServerHeader({ serverId, onSearch }: { serverId: string; onSearch: () => void }) {
  const server = useServer(serverId);

  if (server.isPending) {
    return (
      <div className="flex h-15 shrink-0 items-center border-b border-border px-4" aria-busy="true">
        <Skeleton className="h-5 w-2/3" />
      </div>
    );
  }

  if (server.isError) {
    return (
      <div className="border-b border-border px-4 py-4 text-sm">
        <p className="text-muted-foreground">This server isn't available.</p>
        <Link to="/" className="mt-2 inline-block text-link hover:underline">
          Back to Messages
        </Link>
      </div>
    );
  }

  return <ServerHeaderContent server={server.data} onSearch={onSearch} />;
}

function ServerHeaderContent({ server, onSearch }: { server: ServerDetail; onSearch: () => void }) {
  const [inviteOpen, setInviteOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const canManage = server.role === "OWNER" || server.role === "ADMIN";

  return (
    <>
      <ColumnHeader
        title={
          <DropdownMenu>
            <DropdownMenuTrigger className="group/title -ml-1.5 flex max-w-full items-center gap-1 rounded-lg px-1.5 py-1 outline-none hover:bg-row-hover focus-visible:ring-2 focus-visible:ring-ring/30">
              <span className="truncate">{server.name}</span>
              <ChevronDown className="size-4 shrink-0 text-subtle-foreground transition-transform group-data-[state=open]/title:rotate-180" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
              <DropdownMenuLabel className="font-normal text-muted-foreground">
                {server.memberCount} {server.memberCount === 1 ? "member" : "members"}
              </DropdownMenuLabel>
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
              <DropdownMenuSeparator />
              {server.role === "OWNER" ? (
                <DropdownMenuItem variant="destructive" onSelect={() => setDeleteOpen(true)}>
                  <Trash2 />
                  Delete Server…
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem variant="destructive" onSelect={() => setLeaveOpen(true)}>
                  <LogOut />
                  Leave Server…
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        }
        action={
          canManage ? (
            <DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger aria-label="Create" className={COMPOSE_BUTTON}>
                    <SquarePen className="size-4" />
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent>Create</TooltipContent>
              </Tooltip>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem onSelect={() => setCreateOpen(true)}>
                  <Hash />
                  New Channel…
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setInviteOpen(true)}>
                  <UserPlus />
                  Invite People…
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={onSearch}>
                  <Plus />
                  New Message
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <ComposeButton label="New message" onClick={onSearch}>
              <SquarePen className="size-4" />
            </ComposeButton>
          )
        }
      />

      <InviteDialog server={server} open={inviteOpen} onOpenChange={setInviteOpen} />
      <CreateChannelDialog serverId={server.id} open={createOpen} onOpenChange={setCreateOpen} />
      <DeleteServerDialog server={server} open={deleteOpen} onOpenChange={setDeleteOpen} />
      <LeaveServerDialog server={server} open={leaveOpen} onOpenChange={setLeaveOpen} />
    </>
  );
}

function ChannelsSection({
  serverId,
  activeChannelId,
  filter,
}: {
  serverId: string;
  activeChannelId?: string;
  filter: ListFilter;
}) {
  const server = useServer(serverId);
  const prefs = useIslandStore((state) => state.prefs);
  const [createOpen, setCreateOpen] = useState(false);
  const canManage = server.data?.role === "OWNER" || server.data?.role === "ADMIN";

  if (server.isPending) {
    return (
      <div className="space-y-1.5 px-1 pt-5" aria-busy="true">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-7 w-full rounded-lg" />
        ))}
      </div>
    );
  }
  if (!server.data) return null;

  return (
    <SidebarSection
      id="channels"
      title="Channels"
      action={
        canManage && (
          <SectionAction label="New channel" onClick={() => setCreateOpen(true)}>
            <Plus />
          </SectionAction>
        )
      }
    >
      <ul className="space-y-px">
        {server.data.channels
          .filter((channel) => !prefs[roomKey({ type: "CHANNEL", id: channel.id })]?.pinnedAt)
          .map((channel) => (
          <li key={channel.id}>
            <ChannelRow
              serverId={serverId}
              channelId={channel.id}
              name={channel.name}
              active={channel.id === activeChannelId}
              canManage={canManage}
              filter={filter}
            />
          </li>
        ))}
      </ul>
      {canManage && <AddRow label="Add channels" onClick={() => setCreateOpen(true)} />}
      <CreateChannelDialog serverId={serverId} open={createOpen} onOpenChange={setCreateOpen} />
    </SidebarSection>
  );
}

export function ChannelRow({
  serverId,
  channelId,
  name,
  active,
  canManage,
  filter,
  serverName,
}: {
  serverId: string;
  channelId: string;
  name: string;
  active: boolean;
  canManage: boolean;
  filter: ListFilter;
  /** Shown after the name (in the Pinned section, where servers mix). */
  serverName?: string;
}) {
  const room = { type: "CHANNEL" as const, id: channelId };
  const key = roomKey(room);
  const unread = useUnread(key);
  const { muted } = useRoomPrefs(key);
  const mentionCount = useMentionCount(key);
  const typing = useTypists(key).length > 0;
  const [deleteOpen, setDeleteOpen] = useState(false);

  if (filter === "unread" && unread === 0 && !active) return null;
  const emphasize = unread > 0 && (!muted || mentionCount > 0);

  return (
    <>
      <RoomContextMenu
        room={room}
        onDelete={canManage ? () => setDeleteOpen(true) : undefined}
        deleteLabel="Delete Channel…"
      >
        <div className="group/row relative">
          <Link
            to={`/s/${serverId}/${channelId}`}
            aria-current={active ? "page" : undefined}
            className={cn(
              "h-8 px-2.5 text-[14px] group-hover/row:pr-9",
              rowClassName(active),
              muted && !active && "opacity-60",
              active ? "font-medium text-foreground" : emphasize ? "font-semibold text-foreground" : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Hash className="size-4 shrink-0 text-subtle-foreground" />
            <span className="min-w-0 truncate">{name}</span>
            {serverName && <span className="min-w-0 truncate text-xs font-normal text-subtle-foreground">{serverName}</span>}
            <span className="ml-auto flex shrink-0 items-center">
              {typing && !active ? (
                <span className="text-xs font-normal text-subtle-foreground italic">typing…</span>
              ) : muted && mentionCount === 0 ? (
                <BellOff className="size-3.5 text-subtle-foreground" aria-label="Muted" />
              ) : (
                <CountBadge count={unread} strong={mentionCount > 0} />
              )}
            </span>
          </Link>
          <RoomMenuButton
            room={room}
            label={`#${name}`}
            onDelete={canManage ? () => setDeleteOpen(true) : undefined}
            deleteLabel="Delete Channel…"
            className="absolute top-1 right-1"
          />
        </div>
      </RoomContextMenu>
      {canManage && (
        <DeleteChannelDialog
          serverId={serverId}
          channel={{ id: channelId, name }}
          active={active}
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
        />
      )}
    </>
  );
}

/** Pinned DMs and channels (from any server), oldest pin first. */
function PinnedSection({
  activeConversationId,
  activeChannelId,
  filter,
}: {
  activeConversationId?: string;
  activeChannelId?: string;
  filter: ListFilter;
}) {
  const prefs = useIslandStore((state) => state.prefs);
  const channelServers = useIslandStore((state) => state.channelServers);
  const conversations = useConversations();

  const pinned = Object.entries(prefs)
    .filter(([, p]) => p.pinnedAt)
    .sort(([, a], [, b]) => a.pinnedAt!.localeCompare(b.pinnedAt!))
    .map(([key]) => key);

  const serverIds = [...new Set(pinned.flatMap((key) => (channelServers[key] ? [channelServers[key]] : [])))];
  const servers = useQueries({
    queries: serverIds.map((id) => ({ queryKey: serverKey(id), queryFn: () => api.server(id), staleTime: 60_000 })),
  });

  if (pinned.length === 0) return null;

  const rows = pinned.flatMap((key) => {
    const [type, id] = key.split(":") as ["CONVERSATION" | "CHANNEL", string];
    if (type === "CONVERSATION") {
      const conversation = conversations.data?.find((c) => c.id === id);
      return conversation ? [{ key, node: <ConversationRow conversation={conversation} active={id === activeConversationId} compact /> }] : [];
    }
    const server = servers.find((q) => q.data?.channels.some((c) => c.id === id))?.data;
    const channel = server?.channels.find((c) => c.id === id);
    if (!server || !channel) return [];
    return [
      {
        key,
        node: (
          <ChannelRow
            serverId={server.id}
            channelId={id}
            name={channel.name}
            active={id === activeChannelId}
            canManage={server.role === "OWNER" || server.role === "ADMIN"}
            filter={filter}
            serverName={server.name}
          />
        ),
      },
    ];
  });

  return (
    <SidebarSection id="pinned" title="Pinned">
      <ul className="space-y-px">
        {rows.map((row) => (
          <li key={row.key}>{row.node}</li>
        ))}
      </ul>
    </SidebarSection>
  );
}
