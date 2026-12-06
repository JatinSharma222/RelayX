import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { ChevronDown, Hash, LogOut, MoreHorizontal, Plus, Search, Trash2, UserPlus } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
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
  LeaveServerDialog,
} from "@/features/servers/server-dialogs";
import type { ServerDetail } from "@/lib/api";
import { roomKey, useServer } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useUnread } from "@/state/island";
import { useTypists } from "@/state/live";

import {
  CountBadge,
  ListFilterToggle,
  rowClassName,
  SidebarSection,
  useListFilter,
  type ListFilter,
} from "./sidebar";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const shortcut = isMac ? "⌘K" : "Ctrl K";

/**
 * The sidebar inside the glass panel: a big title with a round + button,
 * search, All | Unread, then sections — the server's Channels (when a server
 * is open) and Direct messages (always).
 */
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
  const [filter, setFilter] = useListFilter();

  return (
    <div className="flex h-full min-w-0 flex-col bg-list pt-[env(safe-area-inset-top)]">
      {activeServerId ? (
        <ServerHeader serverId={activeServerId} onSearch={onSearch} />
      ) : (
        <ColumnHeader
          title="Messages"
          action={
            <RoundAction label="New message" onClick={onSearch}>
              <Plus className="size-5" />
            </RoundAction>
          }
        />
      )}

      <div className="space-y-2.5 px-4 pb-2">
        <SearchPill onSearch={onSearch} />
        <ListFilterToggle value={filter} onChange={setFilter} />
      </div>

      <nav aria-label="Conversations and channels" className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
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
            compact={Boolean(activeServerId)}
          />
        </SidebarSection>
      </nav>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Header pieces
// ---------------------------------------------------------------------------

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

/** The round black + (Image 2's compose button). */
function RoundAction({ label, onClick, children }: { label: string; onClick?: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          aria-label={label}
          className="mt-0.5 grid size-10 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground shadow-[0_4px_12px_rgb(0_0_0/0.18)] outline-none transition-transform hover:scale-105 focus-visible:ring-3 focus-visible:ring-ring/30 active:scale-95"
        >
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
          className="grid size-6 place-items-center rounded-full text-subtle-foreground outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30 [&_svg]:size-3.5"
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function SearchPill({ onSearch }: { onSearch: () => void }) {
  return (
    <button
      onClick={onSearch}
      aria-keyshortcuts={isMac ? "Meta+K" : "Control+K"}
      className="flex h-10 w-full items-center gap-2 rounded-full bg-glass-strong px-4 text-left text-[14px] text-muted-foreground shadow-[0_1px_2px_rgb(0_0_0/0.04)] ring-1 ring-border outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/20"
    >
      <Search className="size-4" />
      Search
      <Kbd className="ml-auto hidden bg-transparent md:inline-flex">{shortcut}</Kbd>
    </button>
  );
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

function ServerHeader({ serverId, onSearch }: { serverId: string; onSearch: () => void }) {
  const server = useServer(serverId);

  if (server.isPending) {
    return (
      <div className="space-y-2 px-5 pt-7 pb-3" aria-busy="true">
        <Skeleton className="h-7 w-2/3" />
        <Skeleton className="h-3 w-1/4" />
      </div>
    );
  }

  if (server.isError) {
    return (
      <div className="px-5 pt-8 pb-3 text-sm">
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
            <DropdownMenuTrigger className="group/title -ml-1 flex max-w-full items-center gap-1 rounded-xl px-1 outline-none hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-ring/30">
              <span className="truncate">{server.name}</span>
              <ChevronDown className="size-5 shrink-0 text-subtle-foreground transition-transform group-data-[state=open]/title:rotate-180" />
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
        subtitle={`${server.memberCount} ${server.memberCount === 1 ? "member" : "members"}`}
        action={
          canManage ? (
            <DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger
                    aria-label="Create"
                    className="mt-0.5 grid size-10 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground shadow-[0_4px_12px_rgb(0_0_0/0.18)] outline-none transition-transform hover:scale-105 focus-visible:ring-3 focus-visible:ring-ring/30 data-[state=open]:scale-95"
                  >
                    <Plus className="size-5" />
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
            <RoundAction label="New message" onClick={onSearch}>
              <Plus className="size-5" />
            </RoundAction>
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
  const [createOpen, setCreateOpen] = useState(false);
  const canManage = server.data?.role === "OWNER" || server.data?.role === "ADMIN";

  if (server.isPending) {
    return (
      <div className="space-y-1.5 px-2 pt-3" aria-busy="true">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-9 w-full rounded-xl" />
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
        {server.data.channels.map((channel) => (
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
      <CreateChannelDialog serverId={serverId} open={createOpen} onOpenChange={setCreateOpen} />
    </SidebarSection>
  );
}

function ChannelRow({
  serverId,
  channelId,
  name,
  active,
  canManage,
  filter,
}: {
  serverId: string;
  channelId: string;
  name: string;
  active: boolean;
  canManage: boolean;
  filter: ListFilter;
}) {
  const key = roomKey({ type: "CHANNEL", id: channelId });
  const unread = useUnread(key);
  const typing = useTypists(key).length > 0;
  const [deleteOpen, setDeleteOpen] = useState(false);

  if (filter === "unread" && unread === 0 && !active) return null;

  return (
    <div className={cn("group/channel h-10", rowClassName(active))}>
      <Link
        to={`/s/${serverId}/${channelId}`}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-xl px-3 text-[14px] outline-none",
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
          <CountBadge count={unread} />
        )}
      </Link>

      {canManage && (
        <>
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={`#${name} options`}
              className="absolute right-1.5 grid size-7 place-items-center rounded-full text-subtle-foreground opacity-0 outline-none transition-opacity group-hover/channel:opacity-100 hover:bg-foreground/[0.06] hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/30 data-[state=open]:opacity-100"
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
