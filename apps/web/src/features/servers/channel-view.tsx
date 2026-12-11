import { useCallback, useEffect, useMemo } from "react";
import { Link, Navigate } from "react-router";
import { Hash, Pin } from "lucide-react";
import { can } from "@repo/shared";

import { Button } from "@/components/ui/button";
import { useCurrentUser } from "@/features/auth/session";
import { Composer } from "@/features/thread/composer";
import { MessageList, type Sender } from "@/features/thread/message-list";
import { AvatarStack, HeaderAction, RoomHeader } from "@/features/thread/room-header";
import { jumpFromPanel, SidePanelFrame, ThreadPanel } from "@/features/thread/side-panel";
import { usePanelHistory } from "@/features/thread/use-panel-history";
import { roomKey, useMembers, usePins, useServer, type Room } from "@/lib/queries";
import { PHONE, useMediaQuery } from "@/lib/use-media-query";
import { joinRoom } from "@/realtime/sync";
import { useIslandStore } from "@/state/island";
import { useSidePanel, useSidePanelStore } from "@/state/side-panel";
import { useTypists } from "@/state/live";

import { MembersPanel } from "./members-panel";
import { PinsPanel } from "@/features/thread/pins-panel";

function typingLabel(names: string[]): string {
  if (names.length === 1) return `${names[0]} is typing…`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing…`;
  return "Several people are typing…";
}

/** `/s/:serverId` → first channel. On phones it stays put: that route is the channel list. */
export function ServerIndex({ serverId }: { serverId: string }) {
  const server = useServer(serverId);
  const first = server.data?.channels[0];
  const phone = useMediaQuery(PHONE);

  if (phone) return null;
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

  const room: Room = { type: "CHANNEL", id: channelId };
  const key = roomKey(room);
  const panel = useSidePanel(key);
  usePanelHistory(key);
  const togglePanel = useSidePanelStore((state) => state.toggle);
  const pins = usePins(room);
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
  const canModerate = can(server.data?.role, "MODERATE_MESSAGES");
  const pinCount = pins.data?.length ?? 0;

  return (
    <div className="@container/room relative flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <RoomHeader
          backTo={`/s/${serverId}`}
          title={`# ${channel.name}`}
          subtitle={typingNames.length ? typingLabel(typingNames) : undefined}
          subtitleAccent={typingNames.length > 0}
          actions={
            <>
              <HeaderAction
                label={`Members (${server.data?.memberCount ?? 0})`}
                pressed={panel?.kind === "members"}
                onClick={() => togglePanel(key, { kind: "members" })}
              >
                <AvatarStack people={members.data ?? []} total={server.data?.memberCount ?? 0} />
              </HeaderAction>
              <HeaderAction
                label="Pinned messages"
                pressed={panel?.kind === "pins"}
                onClick={() => togglePanel(key, { kind: "pins" })}
              >
                <Pin />
                {pinCount > 0 && pinCount}
              </HeaderAction>
            </>
          }
        />

        <MessageList
          room={room}
          label={`Messages in #${channel.name}`}
          resolveSender={resolveSender}
          typingLabel={typingLabel}
          canModerate={canModerate}
          intro={(isEmpty) => (
            <div>
              <span className="grid size-11 place-items-center rounded-xl bg-pill text-muted-foreground">
                <Hash className="size-5" />
              </span>
              <p className="mt-3 text-xl font-semibold">Welcome to #{channel.name}</p>
              <p className="mt-1 text-[0.875rem] text-muted-foreground">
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
          mentionCandidates={mentionCandidates}
        />
      </div>

      {panel?.kind === "thread" ? (
        <ThreadPanel
          key={panel.rootId}
          room={room}
          rootId={panel.rootId}
          roomLabel={`#${channel.name}`}
          resolveSender={resolveSender}
          mentionCandidates={mentionCandidates}
          canModerate={canModerate}
        />
      ) : panel?.kind === "pins" ? (
        <SidePanelFrame room={room} title="Pinned" subtitle={`#${channel.name}`}>
          <PinsPanel room={room} resolveSender={resolveSender} onJump={(id) => jumpFromPanel(room, id)} />
        </SidePanelFrame>
      ) : panel?.kind === "members" ? (
        <SidePanelFrame room={room} title="Members" subtitle={server.data?.name}>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {server.data && <MembersPanel server={server.data} />}
          </div>
        </SidePanelFrame>
      ) : null}
    </div>
  );
}
