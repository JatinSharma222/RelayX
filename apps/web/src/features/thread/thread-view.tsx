import { useEffect, useState } from "react";
import { Link } from "react-router";
import { ChevronLeft, Info } from "lucide-react";

import { presenceDescription, PresenceDot } from "@/components/presence";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { UserAvatar } from "@/components/user-avatar";
import type { ConversationSummary } from "@/lib/api";
import { useConversation } from "@/lib/queries";
import { joinConversation } from "@/realtime/sync";
import { useIslandStore } from "@/state/island";
import { usePresence, useTypists } from "@/state/live";

import { Composer } from "./composer";
import { MessageList } from "./message-list";

export function ThreadView({ conversationId }: { conversationId: string }) {
  const { conversation, isPending, isError } = useConversation(conversationId);
  const setActive = useIslandStore((state) => state.setActiveConversation);

  useEffect(() => {
    setActive(conversationId);
    joinConversation(conversationId);
    return () => setActive(null);
  }, [conversationId, setActive]);

  if (isPending) return <div className="flex-1" aria-busy="true" />;

  if (isError || !conversation) {
    return (
      <div className="grid flex-1 place-items-center p-6 text-center">
        <div>
          <p className="font-serif text-3xl">Conversation not found</p>
          <p className="mt-2 text-muted-foreground">It may have been removed, or the link is wrong.</p>
          <Button asChild variant="secondary" className="mt-5">
            <Link to="/">Back to conversations</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ThreadHeader conversation={conversation} />
      <MessageList conversation={conversation} />
      <Composer conversationId={conversation.id} recipientName={conversation.participant.displayName} />
    </div>
  );
}

function ThreadHeader({ conversation }: { conversation: ConversationSummary }) {
  const person = conversation.participant;
  const presence = usePresence(person.id);
  const typing = useTypists(conversation.id).length > 0;
  const [infoOpen, setInfoOpen] = useState(false);

  const subtitle = typing ? "typing…" : (presenceDescription(presence) ?? `@${person.username}`);

  return (
    <header className="flex h-16 shrink-0 items-center gap-2 px-3 sm:px-6">
      <Button asChild variant="ghost" size="icon" className="md:hidden" aria-label="Back to conversations">
        <Link to="/">
          <ChevronLeft className="size-5" />
        </Link>
      </Button>

      <button
        className="flex min-w-0 items-center gap-3 rounded-lg p-1 pr-2 text-left outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50"
        onClick={() => setInfoOpen(true)}
      >
        <UserAvatar user={person} presence={presence?.status} presenceRingClassName="ring-background" />
        <span className="min-w-0">
          <span className="block truncate font-medium">{person.displayName}</span>
          <span
            className={typing ? "block truncate text-xs text-primary" : "block truncate text-xs text-muted-foreground"}
            aria-live="polite"
          >
            {subtitle}
          </span>
        </span>
      </button>

      <div className="ml-auto">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" onClick={() => setInfoOpen(true)} aria-label="Conversation details">
              <Info className="size-[18px]" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Details</TooltipContent>
        </Tooltip>
      </div>

      <Sheet open={infoOpen} onOpenChange={setInfoOpen}>
        <SheetContent className="w-full bg-sidebar sm:max-w-sm">
          <SheetHeader className="items-center pt-12 text-center">
            <UserAvatar user={person} size="xl" />
            <SheetTitle className="mt-3 font-serif text-3xl font-normal">{person.displayName}</SheetTitle>
            <SheetDescription>@{person.username}</SheetDescription>
          </SheetHeader>
          <dl className="mx-4 space-y-5 rounded-xl bg-background/60 p-4 text-sm">
            <div>
              <dt className="text-xs text-subtle-foreground">Status</dt>
              <dd className="mt-1 flex items-center gap-2">
                <PresenceDot status={presence?.status ?? "OFFLINE"} ringClassName="ring-transparent" />
                {presenceDescription(presence) ?? "Unknown"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-subtle-foreground">Bio</dt>
              <dd className="mt-1 whitespace-pre-wrap">
                {person.bio || <span className="text-muted-foreground">No bio yet.</span>}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-subtle-foreground">Conversation started</dt>
              <dd className="mt-1">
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
    </header>
  );
}
