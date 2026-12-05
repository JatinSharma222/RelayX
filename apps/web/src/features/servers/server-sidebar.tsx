import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Hash, LogOut, Plus, UserPlus } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api, type Channel, type ServerDetail } from "@/lib/api";
import { roomKey, serverKey, serversKey, useServer } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { leaveRoom } from "@/realtime/sync";
import { useUnread } from "@/state/island";
import { useTypists } from "@/state/live";

import { CreateChannelDialog, InviteDialog } from "./server-dialogs";

export function ServerSidebar({ serverId, activeChannelId }: { serverId: string; activeChannelId?: string }) {
  const server = useServer(serverId);

  if (server.isPending) {
    return (
      <div className="space-y-3 p-4" aria-busy="true">
        <Skeleton className="h-6 w-2/3" />
        <Skeleton className="mt-6 h-3 w-1/3" />
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-7 w-full" />
        ))}
      </div>
    );
  }

  if (server.isError) {
    return (
      <div className="p-6 text-center text-sm">
        <p className="text-muted-foreground">This server isn't available.</p>
        <Button asChild variant="ghost" size="sm" className="mt-2">
          <Link to="/">Back to messages</Link>
        </Button>
      </div>
    );
  }

  return <ServerSidebarContent server={server.data} activeChannelId={activeChannelId} />;
}

function ServerSidebarContent({ server, activeChannelId }: { server: ServerDetail; activeChannelId?: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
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
      <DropdownMenu>
        <DropdownMenuTrigger className="group mx-2 mt-2 flex h-12 items-center gap-2 rounded-xl px-3 text-left outline-none transition-colors hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/50 data-[state=open]:bg-sidebar-accent">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-semibold tracking-tight">{server.name}</span>
            <span className="block text-[11px] text-subtle-foreground">
              {server.memberCount} {server.memberCount === 1 ? "member" : "members"}
            </span>
          </span>
          <ChevronDown className="size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-60">
          {canManage && (
            <>
              <DropdownMenuItem onSelect={() => setInviteOpen(true)} className="text-brand-text focus:text-brand-text">
                <UserPlus />
                Invite people
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setCreateOpen(true)}>
                <Plus />
                Create channel
              </DropdownMenuItem>
            </>
          )}
          {server.role !== "OWNER" && (
            <>
              {canManage && <DropdownMenuSeparator />}
              <DropdownMenuItem variant="destructive" onSelect={() => leave.mutate()} disabled={leave.isPending}>
                <LogOut />
                Leave server
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {canManage && (
        <button
          onClick={() => setInviteOpen(true)}
          className="mx-3 mt-2 flex h-9 items-center gap-2 rounded-xl px-3 text-sm font-medium text-brand-text outline-none ring-1 ring-inset ring-border transition-colors hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <UserPlus className="size-4" />
          Invite people
        </button>
      )}

      <div className="mt-4 flex items-center justify-between px-4 pb-1">
        <h2 className="text-[11px] font-semibold tracking-wider text-subtle-foreground uppercase">Text channels</h2>
        {canManage && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                className="text-subtle-foreground hover:bg-sidebar-accent hover:text-foreground"
                onClick={() => setCreateOpen(true)}
                aria-label="Create channel"
              >
                <Plus />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Create channel</TooltipContent>
          </Tooltip>
        )}
      </div>

      <nav aria-label={`${server.name} channels`} className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        <ul className="space-y-0.5">
          {server.channels.map((channel) => (
            <li key={channel.id}>
              <ChannelRow serverId={server.id} channel={channel} active={channel.id === activeChannelId} />
            </li>
          ))}
        </ul>
      </nav>

      <InviteDialog server={server} open={inviteOpen} onOpenChange={setInviteOpen} />
      <CreateChannelDialog serverId={server.id} open={createOpen} onOpenChange={setCreateOpen} />
    </>
  );
}

function ChannelRow({ serverId, channel, active }: { serverId: string; channel: Channel; active: boolean }) {
  const key = roomKey({ type: "CHANNEL", id: channel.id });
  const unread = useUnread(key);
  const typing = useTypists(key).length > 0;

  return (
    <Link
      to={`/s/${serverId}/${channel.id}`}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group flex h-9 items-center gap-2 rounded-lg px-2.5 text-[15px] outline-none transition-colors",
        "focus-visible:ring-3 focus-visible:ring-ring/50",
        active
          ? "bg-sidebar-accent font-medium text-foreground"
          : unread
            ? "font-semibold text-foreground hover:bg-sidebar-accent"
            : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
      )}
    >
      <Hash className={cn("size-4 shrink-0", active ? "text-brand-text" : "text-subtle-foreground")} />
      <span className="truncate">{channel.name}</span>
      {typing && !active && (
        <span className="ml-auto flex gap-0.5" aria-label="Someone is typing">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="size-1 animate-pulse rounded-full bg-muted-foreground motion-reduce:animate-none"
              style={{ animationDelay: `${i * 150}ms` }}
            />
          ))}
        </span>
      )}
      {unread > 0 && !typing && (
        <span className="ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-brand px-1.5 text-[11px] font-semibold text-brand-foreground tabular-nums">
          {unread > 99 ? "99+" : unread}
          <span className="sr-only"> unread</span>
        </span>
      )}
    </Link>
  );
}
