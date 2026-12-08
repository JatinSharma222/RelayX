import { useCallback, useEffect } from "react";
import { Link } from "react-router";
import { Info, Pin } from "lucide-react";

import { presenceDescription, PresenceDot } from "@/components/presence";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/user-avatar";
import { useCurrentUser } from "@/features/auth/session";
import { roomKey, useConversation, usePins, type Room } from "@/lib/queries";
import { joinRoom } from "@/realtime/sync";
import { useIslandStore } from "@/state/island";
import { useSidePanel, useSidePanelStore } from "@/state/side-panel";
import { usePresence, useTypists } from "@/state/live";

import { Composer } from "./composer";
import { MessageList, type Sender } from "./message-list";
import { PinsPanel } from "./pins-panel";
import { HeaderAction, RoomHeader } from "./room-header";
import { jumpFromPanel, SidePanelFrame, ThreadPanel } from "./side-panel";
import { usePanelHistory } from "./use-panel-history";

export function ThreadView({ conversationId }: { conversationId: string }) {
  const me = useCurrentUser();
  const { conversation, isPending, isError } = useConversation(conversationId);
  const setActiveRoom = useIslandStore((state) => state.setActiveRoom);

  const room: Room = { type: "CONVERSATION", id: conversationId };
  const key = roomKey(room);
  const panel = useSidePanel(key);
  usePanelHistory(key);
  const openPanel = useSidePanelStore((state) => state.open);
  const togglePanel = useSidePanelStore((state) => state.toggle);
  const pins = usePins(room);
  const person = conversation?.participant;
  const presence = usePresence(person?.id);
  const typing = useTypists(key).length > 0;
  const peerReadAt = useIslandStore((state) => state.peerReads[key]?.lastReadAt ?? null);

  useEffect(() => {
    setActiveRoom(key);
    joinRoom({ type: "CONVERSATION", id: conversationId });
    return () => setActiveRoom(null);
  }, [key, conversationId, setActiveRoom]);

  const resolveSender = useCallback(
    (userId: string): Sender =>
      userId === me.id ? me : (person ?? { id: userId, displayName: "Unknown" }),
    [me, person]
  );

  if (isPending) return <div className="flex-1" aria-busy="true" />;

  if (isError || !conversation || !person) {
    return (
      <div className="grid flex-1 place-items-center p-6 text-center">
        <div>
          <p className="text-2xl font-semibold tracking-tight">Conversation not found</p>
          <p className="mt-2 text-muted-foreground">It may have been removed, or the link is wrong.</p>
          <Button asChild variant="secondary" className="mt-5">
            <Link to="/">Back to messages</Link>
          </Button>
        </div>
      </div>
    );
  }

  const pinCount = pins.data?.length ?? 0;

  return (
    <div className="@container/room relative flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <RoomHeader
          backTo="/"
          onTitleClick={() => openPanel(key, { kind: "details" })}
          leading={<UserAvatar user={person} presence={presence?.status} presenceRingClassName="ring-presence-ring" />}
          title={person.displayName}
          subtitle={typing ? "typing…" : (presenceDescription(presence) ?? `@${person.username}`)}
          subtitleAccent={typing}
          actions={
            <>
              <HeaderAction
                label="Pinned messages"
                pressed={panel?.kind === "pins"}
                onClick={() => togglePanel(key, { kind: "pins" })}
              >
                <Pin />
                {pinCount > 0 && pinCount}
              </HeaderAction>
              <HeaderAction
                label="Conversation details"
                pressed={panel?.kind === "details"}
                onClick={() => togglePanel(key, { kind: "details" })}
              >
                <Info />
              </HeaderAction>
            </>
          }
        />

        <MessageList
          room={room}
          label={`Messages with ${person.displayName}`}
          peerReadAt={peerReadAt}
          resolveSender={resolveSender}
          typingLabel={() => `${person.displayName} is typing…`}
          intro={(isEmpty) => (
            <div className="flex flex-col items-center text-center">
              <UserAvatar user={person} size="xl" />
              <p className="mt-4 text-2xl font-semibold tracking-tight">{person.displayName}</p>
              <p className="text-sm text-muted-foreground">@{person.username}</p>
              <p className="mt-3 max-w-sm text-sm text-muted-foreground">
                {isEmpty
                  ? "This is the start of your conversation. Say hello 👋"
                  : "This is the beginning of your direct messages."}
              </p>
            </div>
          )}
        />

        <Composer
          room={room}
          placeholder={`Message ${person.displayName}`}
          mentionCandidates={[person]}
        />
      </div>

      {panel?.kind === "thread" ? (
        <ThreadPanel
          key={panel.rootId}
          room={room}
          rootId={panel.rootId}
          roomLabel={person.displayName}
          resolveSender={resolveSender}
          mentionCandidates={[person]}
        />
      ) : panel?.kind === "pins" ? (
        <SidePanelFrame room={room} title="Pinned" subtitle={person.displayName}>
          <PinsPanel room={room} resolveSender={resolveSender} onJump={(id) => jumpFromPanel(room, id)} />
        </SidePanelFrame>
      ) : panel?.kind === "details" ? (
        <SidePanelFrame room={room} title="Details">
          <div className="min-h-0 flex-1 overflow-y-auto pb-6">
            <div className="flex flex-col items-center px-5 pt-8 text-center">
              <UserAvatar user={person} size="xl" />
              <p className="mt-3 text-xl font-semibold tracking-tight">{person.displayName}</p>
              <p className="text-sm text-muted-foreground">@{person.username}</p>
            </div>
            <dl className="mx-4 mt-6 space-y-5 rounded-xl bg-glass-strong p-4 text-sm ring-1 ring-border">
              <div>
                <dt className="text-xs font-medium tracking-wide text-subtle-foreground uppercase">Status</dt>
                <dd className="mt-1.5 flex items-center gap-2">
                  <PresenceDot status={presence?.status ?? "OFFLINE"} ringClassName="ring-transparent" />
                  {presenceDescription(presence) ?? "Unknown"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium tracking-wide text-subtle-foreground uppercase">Bio</dt>
                <dd className="mt-1.5 whitespace-pre-wrap">
                  {person.bio || <span className="text-muted-foreground">No bio yet.</span>}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium tracking-wide text-subtle-foreground uppercase">
                  Conversation started
                </dt>
                <dd className="mt-1.5">
                  {new Date(conversation.createdAt).toLocaleDateString(undefined, {
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                  })}
                </dd>
              </div>
            </dl>
          </div>
        </SidePanelFrame>
      ) : null}
    </div>
  );
}
