import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useQueries } from "@tanstack/react-query";
import {
  AtSign,
  BellOff,
  ChevronDown,
  EllipsisVertical,
  Hash,
  Keyboard,
  Layers,
  ListFilter as ListFilterIcon,
  LogOut,
  MessagesSquare,
  Plus,
  SquarePen,
  Ticket,
  Trash2,
  UserPlus,
} from "lucide-react";
import { can } from "@repo/shared";

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PRESENCE_LABEL } from "@/components/presence";
import { UserAvatar } from "@/components/user-avatar";
import { useCurrentUser } from "@/features/auth/session";
import { ConversationList, ConversationRow } from "@/features/conversations/conversation-list";
import { SuggestedPeople } from "@/features/conversations/suggested-people";
import { ServerIcon } from "@/features/servers/server-icon";
import {
  CreateChannelDialog,
  DeleteChannelDialog,
  DeleteServerDialog,
  EditChannelDialog,
  InviteDialog,
  LeaveServerDialog,
} from "@/features/servers/server-dialogs";
import { api, type ServerDetail } from "@/lib/api";
import { roomKey, serverKey, useConversations, useServer } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useIslandStore, useMentionCount, useRoomPrefs, useTotalMentions, useUnread } from "@/state/island";
import { usePresenceStore, useTypists } from "@/state/live";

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
 * the nav list (Threads, Mentions & reactions, Files, More), then sections —
 * Pinned, the server's Channels when a server is open, and Direct messages.
 */
export function ListColumn({
  activeConversationId,
  activeServerId,
  activeChannelId,
  mentionsActive = false,
  threadsActive = false,
  onSearch,
  onEditProfile,
  onShowShortcuts,
  onAddServer,
}: {
  activeConversationId?: string;
  activeServerId?: string;
  activeChannelId?: string;
  /** The Mentions view is open. */
  mentionsActive?: boolean;
  /** The Threads view is open. */
  threadsActive?: boolean;
  onSearch: () => void;
  onEditProfile: () => void;
  onShowShortcuts: () => void;
  onAddServer: (tab: "create" | "join") => void;
}) {
  const [filter, setFilter] = useListFilter();
  const online = useOnlineCount();

  return (
    <div className="flex h-full min-w-0 flex-col bg-list">
      {activeServerId ? (
        <ServerHeader serverId={activeServerId} onSearch={onSearch} />
      ) : (
        <ColumnHeader
          title="Direct messages"
          action={
            <ComposeButton label="New message" onClick={onSearch}>
              <SquarePen />
            </ComposeButton>
          }
        />
      )}

      <nav aria-label="Conversations and channels" className="min-h-0 flex-1 overflow-y-auto px-2.5 pt-3 pb-4 max-md:pt-0">
        {/* Phones reach these from the tab bar, the top bar and the rail's "+". */}
        <ul className="space-y-0.5 max-md:hidden">
          <li>
            <ThreadsRow active={threadsActive} />
          </li>
          <li>
            <MentionsRow active={mentionsActive} />
          </li>
          <li>
            <SoonRow icon={<Layers />} label="Files" />
          </li>
          <li>
            <MoreMenu
              unreadOnly={filter === "unread"}
              onToggleUnread={() => setFilter(filter === "unread" ? "all" : "unread")}
              onShowShortcuts={onShowShortcuts}
              onAddServer={onAddServer}
            />
          </li>
        </ul>

        <div className="-mx-2.5 mt-3 h-px bg-hairline max-md:hidden" aria-hidden="true" />

        {filter === "unread" && (
          <button
            type="button"
            onClick={() => setFilter("all")}
            className="mt-3 flex w-full items-center gap-2 rounded-row bg-pill px-2.5 py-1.5 text-left text-meta text-muted-foreground hover:text-foreground"
          >
            <ListFilterIcon className="size-3.5" />
            Showing unread only
            <span className="ml-auto font-medium text-foreground">Show all</span>
          </button>
        )}

        <PinnedSection
          compact={Boolean(activeServerId)}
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
          meta={online > 0 ? `${online} online` : undefined}
          action={
            <SectionAction label="New message" onClick={onSearch}>
              <Plus />
            </SectionAction>
          }
        >
          <SelfRow onClick={onEditProfile} rich={!activeServerId} />
          <ConversationList
            activeId={activeConversationId}
            onNewConversation={onSearch}
            filter={filter}
            compact={Boolean(activeServerId)}
          />
          <AddRow label="Add people" onClick={onSearch} rich={!activeServerId} />
        </SidebarSection>

        {!activeServerId && filter === "all" && <SuggestedPeople />}
      </nav>
    </div>
  );
}

const NAV_ICON = "shrink-0 text-subtle-foreground [&>svg]:size-icon";

function ThreadsRow({ active }: { active: boolean }) {
  return (
    <Link
      to="/threads"
      aria-current={active ? "page" : undefined}
      className={cn(
        rowClassName(active),
        active ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground"
      )}
    >
      <span className={NAV_ICON}>
        <MessagesSquare />
      </span>
      <span className="flex-1 truncate">Threads</span>
    </Link>
  );
}

function MentionsRow({ active }: { active: boolean }) {
  const total = useTotalMentions();
  return (
    <Link
      to="/mentions"
      aria-current={active ? "page" : undefined}
      className={cn(
        rowClassName(active),
        total > 0 || active ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground"
      )}
    >
      <span className={NAV_ICON}>
        <AtSign />
      </span>
      <span className="flex-1 truncate">Mentions & reactions</span>
      <CountBadge count={total} strong />
    </Link>
  );
}

/** A nav entry for a feature that isn't built yet: visible, but inert. */
function SoonRow({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div
          role="link"
          aria-disabled="true"
          tabIndex={0}
          className={cn(rowClassName(false), "cursor-default text-muted-foreground hover:bg-transparent")}
        >
          <span className={NAV_ICON}>{icon}</span>
          <span className="flex-1 truncate">{label}</span>
        </div>
      </TooltipTrigger>
      <TooltipContent side="right">{label} are coming soon</TooltipContent>
    </Tooltip>
  );
}

function MoreMenu({
  unreadOnly,
  onToggleUnread,
  onShowShortcuts,
  onAddServer,
}: {
  unreadOnly: boolean;
  onToggleUnread: () => void;
  onShowShortcuts: () => void;
  onAddServer: (tab: "create" | "join") => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          rowClassName(false),
          "w-full text-left text-muted-foreground hover:text-foreground data-[state=open]:bg-row-active data-[state=open]:text-foreground"
        )}
      >
        <span className={NAV_ICON}>
          <EllipsisVertical />
        </span>
        <span className="flex-1">More</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="start" className="w-56">
        <DropdownMenuCheckboxItem checked={unreadOnly} onCheckedChange={onToggleUnread}>
          Unread rooms only
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => onAddServer("create")}>
          <Plus />
          Create a server…
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAddServer("join")}>
          <Ticket />
          Join a server…
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onShowShortcuts}>
          <Keyboard />
          Keyboard shortcuts
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** DM partners who are around right now. */
function useOnlineCount(): number {
  const conversations = useConversations();
  const byUser = usePresenceStore((state) => state.byUser);
  const online = (conversations.data ?? []).filter((c) => {
    const status = byUser[c.participant.id]?.status;
    return status !== undefined && status !== "OFFLINE";
  }).length;
  return online;
}

/** You, at the top of Direct messages ("Name (you)"); opens your profile. */
function SelfRow({ onClick, rich }: { onClick: () => void; rich: boolean }) {
  const me = useCurrentUser();
  const selfStatus = usePresenceStore((state) => state.self);
  const name = (
    <span className="min-w-0 truncate">
      {me.displayName} <span className="text-subtle-foreground">(you)</span>
    </span>
  );
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(rowClassName(false), rich && "h-auto gap-2.5 py-1.5", "w-full text-left text-muted-foreground hover:text-foreground")}
    >
      <UserAvatar user={me} size={rich ? "sm" : "tiny"} presence={selfStatus} presenceRingClassName="ring-presence-ring" />
      {rich ? (
        <span className="flex min-w-0 flex-col">
          {name}
          <span className="truncate text-meta text-subtle-foreground">{PRESENCE_LABEL[selfStatus]}</span>
        </span>
      ) : (
        name
      )}
    </button>
  );
}

/** "+ Add channels" / "+ Add people" at the end of a section. */
function AddRow({ label, onClick, rich = false }: { label: string; onClick: () => void; rich?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(rowClassName(false), "w-full text-left text-muted-foreground hover:text-foreground")}
    >
      <span className={cn("grid shrink-0 place-items-center bg-pill", rich ? "size-7 rounded-avatar" : "size-avatar-sm rounded-[0.3125rem]")}>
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
    <div className="flex h-pane-header shrink-0 items-center gap-2 border-b border-hairline pr-3 pl-4">
      <h1 className="min-w-0 flex-1 truncate text-[0.9375rem] font-semibold tracking-tight">{title}</h1>
      {action}
    </div>
  );
}

const COMPOSE_BUTTON = cn(
  "grid size-control shrink-0 place-items-center rounded-full bg-pill text-muted-foreground outline-none transition-colors [&_svg]:size-3.5 touch:[&_svg]:size-icon",
  "hover:bg-row-active hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30 data-[state=open]:bg-row-active"
);

/** The round compose button beside the sidebar title. */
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
          className="grid size-6 pointer-coarse:size-10 pointer-coarse:opacity-100 pointer-coarse:[&_svg]:size-icon place-items-center rounded-md text-subtle-foreground opacity-0 outline-none transition-opacity group-hover/heading:opacity-100 hover:bg-row-hover hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/30 [&_svg]:size-3.5"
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
      <div className="flex h-pane-header shrink-0 items-center border-b border-hairline px-4" aria-busy="true">
        <Skeleton className="h-5 w-2/3" />
      </div>
    );
  }

  if (server.isError) {
    return (
      <div className="border-b border-hairline px-4 py-4 text-sm">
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
  const canManageChannels = can(server.role, "MANAGE_CHANNELS");
  const canInvite = can(server.role, "MANAGE_INVITES");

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
              {canInvite && (
                <DropdownMenuItem onSelect={() => setInviteOpen(true)}>
                  <UserPlus />
                  Invite People…
                </DropdownMenuItem>
              )}
              {canManageChannels && (
                <DropdownMenuItem onSelect={() => setCreateOpen(true)}>
                  <Hash />
                  New Channel…
                </DropdownMenuItem>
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
          canManageChannels ? (
            <DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger aria-label="Create" className={COMPOSE_BUTTON}>
                    <SquarePen />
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
              <SquarePen />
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
  const canManage = can(server.data?.role, "MANAGE_CHANNELS");

  if (server.isPending) {
    return (
      <div className="space-y-1.5 px-1 pt-5" aria-busy="true">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-row w-full rounded-row" />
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
      <ul className="space-y-0.5">
        {server.data.channels
          .filter((channel) => !prefs[roomKey({ type: "CHANNEL", id: channel.id })]?.pinnedAt)
          .map((channel) => (
          <li key={channel.id}>
            <ChannelRow
              serverId={serverId}
              channel={channel}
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
  channel,
  active,
  canManage,
  filter,
  server,
}: {
  serverId: string;
  channel: { id: string; name: string; topic: string | null };
  active: boolean;
  canManage: boolean;
  filter: ListFilter;
  /** Its server, shown as a small tile after the name (in the Pinned section, where servers mix). */
  server?: { id: string; name: string; iconUrl?: string | null };
}) {
  const { id: channelId, name } = channel;
  const room = { type: "CHANNEL" as const, id: channelId };
  const key = roomKey(room);
  const unread = useUnread(key);
  const { muted } = useRoomPrefs(key);
  const mentionCount = useMentionCount(key);
  const typing = useTypists(key).length > 0;
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  if (filter === "unread" && unread === 0 && !active) return null;
  const emphasize = unread > 0 && (!muted || mentionCount > 0);

  return (
    <>
      <RoomContextMenu
        room={room}
        onEdit={canManage ? () => setEditOpen(true) : undefined}
        onDelete={canManage ? () => setDeleteOpen(true) : undefined}
        deleteLabel="Delete Channel…"
      >
        <div className="group/row relative">
          <Link
            to={`/s/${serverId}/${channelId}`}
            aria-current={active ? "page" : undefined}
            className={cn(
              rowClassName(active),
              "group-hover/row:pr-9",
              muted && !active && "opacity-60",
              active ? "font-medium text-foreground" : emphasize ? "font-semibold text-foreground" : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Hash className="size-4 shrink-0 text-subtle-foreground" />
            <span className="min-w-0 truncate">{name}</span>
            {server && (
              <>
                <ServerIcon server={server} className="size-4 rounded-[0.25rem] text-[0.4375rem] opacity-80" />
                <span className="sr-only">in {server.name}</span>
              </>
            )}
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
            onEdit={canManage ? () => setEditOpen(true) : undefined}
            onDelete={canManage ? () => setDeleteOpen(true) : undefined}
            deleteLabel="Delete Channel…"
            className="absolute top-1 right-1"
          />
        </div>
      </RoomContextMenu>
      {canManage && (
        <>
          <EditChannelDialog serverId={serverId} channel={channel} open={editOpen} onOpenChange={setEditOpen} />
          <DeleteChannelDialog
            serverId={serverId}
            channel={channel}
            active={active}
            open={deleteOpen}
            onOpenChange={setDeleteOpen}
          />
        </>
      )}
    </>
  );
}

/** Pinned DMs and channels (from any server), oldest pin first. */
function PinnedSection({
  compact,
  activeConversationId,
  activeChannelId,
  filter,
}: {
  /** One-line DM rows (inside a server). */
  compact: boolean;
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
      return conversation ? [{ key, node: <ConversationRow conversation={conversation} active={id === activeConversationId} compact={compact} /> }] : [];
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
            channel={channel}
            active={id === activeChannelId}
            canManage={can(server.role, "MANAGE_CHANNELS")}
            filter={filter}
            server={server}
          />
        ),
      },
    ];
  });

  return (
    <SidebarSection id="pinned" title="Pinned">
      <ul className="space-y-0.5">
        {rows.map((row) => (
          <li key={row.key}>{row.node}</li>
        ))}
      </ul>
    </SidebarSection>
  );
}
