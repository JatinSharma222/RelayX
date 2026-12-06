import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { Info } from "lucide-react";

import { presenceDescription, PresenceDot } from "@/components/presence";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { UserAvatar } from "@/components/user-avatar";
import { useCurrentUser } from "@/features/auth/session";
import { roomKey, useConversation, type Room } from "@/lib/queries";
import { joinRoom } from "@/realtime/sync";
import { useIslandStore } from "@/state/island";
import { usePresence, useTypists } from "@/state/live";

import { Composer } from "./composer";
import { MessageList, type Sender } from "./message-list";
import { PinsPanel } from "./pins-panel";
import { RoomHeader } from "./room-header";
import { RoomTabs } from "./room-tabs";
import { useRoomTabs } from "./use-room-tabs";

export function ThreadView({ conversationId }: { conversationId: string }) {
  const me = useCurrentUser();
  const { conversation, isPending, isError } = useConversation(conversationId);
  const setActiveRoom = useIslandStore((state) => state.setActiveRoom);
  const [infoOpen, setInfoOpen] = useState(false);

  const room: Room = { type: "CONVERSATION", id: conversationId };
  const tabs = useRoomTabs(room);
  const key = roomKey(room);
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

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <RoomHeader
        backTo="/"
        onTitleClick={() => setInfoOpen(true)}
        leading={<UserAvatar user={person} presence={presence?.status} presenceRingClassName="ring-presence-ring" />}
        title={person.displayName}
        subtitle={typing ? "typing…" : (presenceDescription(presence) ?? `@${person.username}`)}
        subtitleAccent={typing}
        tabs={<RoomTabs value={tabs.tab} onChange={tabs.setTab} pinCount={tabs.pinCount} />}
        actions={
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon" onClick={() => setInfoOpen(true)} aria-label="Conversation details">
                <Info className="size-[18px]" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Details</TooltipContent>
          </Tooltip>
        }
      />

      {tabs.tab === "pins" ? (
        <PinsPanel room={room} resolveSender={resolveSender} onJump={tabs.jump} />
      ) : (
        <>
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
            resolveName={(userId) => resolveSender(userId).displayName}
            mentionCandidates={[person]}
          />
        </>
      )}

      <Sheet open={infoOpen} onOpenChange={setInfoOpen}>
        <SheetContent className="w-full sm:max-w-sm">
          <SheetHeader className="items-center pt-12 text-center">
            <UserAvatar user={person} size="xl" />
            <SheetTitle className="mt-3 text-2xl font-semibold tracking-tight">{person.displayName}</SheetTitle>
            <SheetDescription>@{person.username}</SheetDescription>
          </SheetHeader>
          <dl className="mx-4 space-y-5 rounded-2xl bg-muted/60 p-4 text-sm">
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
        </SheetContent>
      </Sheet>
    </div>
  );
}
