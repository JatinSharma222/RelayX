import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, Navigate } from "react-router";
import { Hash, Users } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useCurrentUser } from "@/features/auth/session";
import { Composer } from "@/features/thread/composer";
import { MessageList, type Sender } from "@/features/thread/message-list";
import { RoomHeader } from "@/features/thread/room-header";
import { roomKey, useMembers, useServer, type Room } from "@/lib/queries";
import { joinRoom } from "@/realtime/sync";
import { useIslandStore } from "@/state/island";
import { useTypists } from "@/state/live";

import { MembersPanel } from "./members-panel";
import { PinsPanel } from "@/features/thread/pins-panel";
import { RoomTabs } from "@/features/thread/room-tabs";
import { useRoomTabs } from "@/features/thread/use-room-tabs";

const MEMBERS_PANEL_KEY = "relayx:members-panel";

function typingLabel(names: string[]): string {
  if (names.length === 1) return `${names[0]} is typing…`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing…`;
  return "Several people are typing…";
}

/** `/s/:serverId` → first channel. */
export function ServerIndex({ serverId }: { serverId: string }) {
  const server = useServer(serverId);
  const first = server.data?.channels[0];

  if (first) return <Navigate to={`/s/${serverId}/${first.id}`} replace />;
  if (server.isPending) return <div className="flex-1" aria-busy="true" />;

  return (
    <div className="grid flex-1 place-items-center p-8 text-center">
      <div>
        <p className="text-2xl font-semibold tracking-tight">No channels yet</p>
        <p className="mt-2 text-muted-foreground">Create one from the server menu.</p>
      </div>
    </div>
  );
}

export function ChannelView({ serverId, channelId }: { serverId: string; channelId: string }) {
  const me = useCurrentUser();
  const server = useServer(serverId);
  const members = useMembers(serverId);
  const setActiveRoom = useIslandStore((state) => state.setActiveRoom);

  const [membersOpen, setMembersOpen] = useState(() => {
    try {
      return localStorage.getItem(MEMBERS_PANEL_KEY) !== "closed";
    } catch {
      return true;
    }
  });
  const [membersSheetOpen, setMembersSheetOpen] = useState(false);

  const room: Room = { type: "CHANNEL", id: channelId };
  const tabs = useRoomTabs(room);
  const key = roomKey(room);
  const typists = useTypists(key);
  const channel = server.data?.channels.find((c) => c.id === channelId);

  useEffect(() => {
    setActiveRoom(key);
    joinRoom({ type: "CHANNEL", id: channelId });
    return () => setActiveRoom(null);
  }, [key, channelId, setActiveRoom]);

  const membersById = useMemo(
    () => new Map((members.data ?? []).map((m) => [m.id, m])),
    [members.data]
  );

  const mentionCandidates = useMemo(
    () =>
      (members.data ?? []).map((m) => ({
        id: m.id,
        username: m.username,
        displayName: m.nickname || m.displayName,
        avatarUrl: m.avatarUrl,
      })),
    [members.data]
  );

  const resolveSender = useCallback(
    (userId: string): Sender => {
      if (userId === me.id) return me;
      const member = membersById.get(userId);
      return member
        ? { ...member, displayName: member.nickname || member.displayName }
        : { id: userId, displayName: "Former member" };
    },
    [me, membersById]
  );

  function toggleMembers() {
    // Wide screens: inline panel. Narrow screens: sheet.
    if (!window.matchMedia("(min-width: 1280px)").matches) {
      setMembersSheetOpen(true);
      return;
    }
    setMembersOpen((open) => {
      try {
        localStorage.setItem(MEMBERS_PANEL_KEY, open ? "closed" : "open");
      } catch {
        /* storage unavailable */
      }
      return !open;
    });
  }

  if (server.isPending) return <div className="flex-1" aria-busy="true" />;

  if (!channel) {
    return (
      <div className="grid flex-1 place-items-center p-6 text-center">
        <div>
          <p className="text-2xl font-semibold tracking-tight">Channel not found</p>
          <p className="mt-2 text-muted-foreground">It may have been removed, or the link is wrong.</p>
          <Button asChild variant="secondary" className="mt-5">
            <Link to={`/s/${serverId}`}>Back to server</Link>
          </Button>
        </div>
      </div>
    );
  }

  const typingNames = typists.filter(Boolean);

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <RoomHeader
          backTo={`/s/${serverId}`}
          leading={
            <span className="grid size-8 place-items-center rounded-lg bg-muted">
              <Hash className="size-4 text-muted-foreground" />
            </span>
          }
          title={channel.name}
          subtitle={typingNames.length ? typingLabel(typingNames) : (channel.topic ?? server.data?.name)}
          subtitleAccent={typingNames.length > 0}
          tabs={<RoomTabs value={tabs.tab} onChange={tabs.setTab} pinCount={tabs.pinCount} />}
          actions={
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={toggleMembers}
                  aria-label={membersOpen ? "Hide members" : "Show members"}
                  aria-pressed={membersOpen}
                  className="xl:aria-pressed:bg-muted"
                >
                  <Users className="size-[18px]" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Members</TooltipContent>
            </Tooltip>
          }
        />

        {tabs.tab === "pins" ? (
          <PinsPanel room={room} resolveSender={resolveSender} onJump={tabs.jump} />
        ) : (
          <>
            <MessageList
              room={room}
              label={`Messages in #${channel.name}`}
              resolveSender={resolveSender}
              typingLabel={typingLabel}
              canModerate={server.data?.role === "OWNER" || server.data?.role === "ADMIN"}
              intro={(isEmpty) => (
                <div>
                  <span className="grid size-14 place-items-center rounded-2xl bg-muted text-muted-foreground">
                    <Hash className="size-7" />
                  </span>
                  <p className="mt-3 text-2xl font-semibold">Welcome to #{channel.name}</p>
                  <p className="mt-1.5 text-muted-foreground">
                    {channel.topic ||
                      (isEmpty
                        ? `This is the very beginning of #${channel.name}. Kick things off.`
                        : `This is the start of #${channel.name}.`)}
                  </p>
                </div>
              )}
            />

            <Composer
              room={room}
              placeholder={`Message #${channel.name}`}
              resolveName={(userId) => resolveSender(userId).displayName}
              mentionCandidates={mentionCandidates}
            />
          </>
        )}
      </div>

      {membersOpen && (
        <aside
          aria-label="Members"
          className="hidden w-64 shrink-0 overflow-y-auto border-l border-border bg-sidebar/40 xl:block"
        >
          <MembersPanel serverId={serverId} />
        </aside>
      )}

      <Sheet open={membersSheetOpen} onOpenChange={setMembersSheetOpen}>
        <SheetContent className="w-full bg-sidebar sm:max-w-xs">
          <SheetHeader>
            <SheetTitle>Members</SheetTitle>
          </SheetHeader>
          <div className="overflow-y-auto">
            <MembersPanel serverId={serverId} />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
