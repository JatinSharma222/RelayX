import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { SquarePen } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useCurrentUser } from "@/features/auth/session";
import { CommandBar } from "@/features/command-bar/command-bar";
import { ConversationList } from "@/features/conversations/conversation-list";
import { Island } from "@/features/island/island";
import { ProfileSheet } from "@/features/profile/profile-sheet";
import { ThreadView } from "@/features/thread/thread-view";
import { cn } from "@/lib/utils";
import { useRealtime } from "@/realtime/use-realtime";

import { YouMenu } from "./you-menu";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

export function AppShell() {
  const me = useCurrentUser();
  const { conversationId } = useParams();
  const [commandOpen, setCommandOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  useRealtime(me.id);

  // ⌘K / Ctrl+K opens the command bar from anywhere.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen((open) => !open);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="flex h-dvh overflow-hidden">
      {/* Sidebar: full width on mobile when no conversation is open */}
      <aside
        className={cn(
          "flex w-full shrink-0 flex-col bg-sidebar text-sidebar-foreground md:w-76 lg:w-80",
          conversationId && "hidden md:flex"
        )}
        aria-label="Sidebar"
      >
        <div className="flex items-center gap-1 px-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2">
          <YouMenu onEditProfile={() => setProfileOpen(true)} />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-lg"
                className="hover:bg-sidebar-accent"
                onClick={() => setCommandOpen(true)}
                aria-label="New conversation"
                aria-keyshortcuts={isMac ? "Meta+K" : "Control+K"}
              >
                <SquarePen className="size-[18px]" />
              </Button>
            </TooltipTrigger>
            <TooltipContent className="flex items-center gap-2">
              Find or start a conversation <Kbd>{isMac ? "⌘" : "Ctrl"} K</Kbd>
            </TooltipContent>
          </Tooltip>
        </div>

        <button
          onClick={() => setCommandOpen(true)}
          className="mx-3 mb-3 flex h-9 items-center gap-2 rounded-lg bg-sidebar-accent/70 px-3 text-left text-sm text-muted-foreground outline-none transition-colors hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          Search
          <Kbd className="ml-auto hidden md:inline-flex">{isMac ? "⌘" : "Ctrl"} K</Kbd>
        </button>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <ConversationList activeId={conversationId} onNewConversation={() => setCommandOpen(true)} />
        </div>
      </aside>

      {/* Main */}
      <main className={cn("relative flex min-w-0 flex-1 flex-col", !conversationId && "hidden md:flex")}>
        {conversationId ? (
          <ThreadView key={conversationId} conversationId={conversationId} />
        ) : (
          <EmptyThread onStart={() => setCommandOpen(true)} />
        )}
      </main>

      <Island />
      <CommandBar open={commandOpen} onOpenChange={setCommandOpen} />
      <ProfileSheet open={profileOpen} onOpenChange={setProfileOpen} />
    </div>
  );
}

function EmptyThread({ onStart }: { onStart: () => void }) {
  return (
    <div className="grid flex-1 place-items-center p-8">
      <div className="max-w-sm text-center">
        <p className="font-serif text-4xl">Pick up a thread</p>
        <p className="mt-3 text-muted-foreground">
          Choose a conversation on the left, or start a new one with anyone on RelayX.
        </p>
        <Button variant="secondary" className="mt-6" onClick={onStart}>
          <SquarePen />
          New conversation
          <Kbd className="ml-1">{isMac ? "⌘" : "Ctrl"} K</Kbd>
        </Button>
      </div>
    </div>
  );
}
