import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { Search, SquarePen } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useCurrentUser } from "@/features/auth/session";
import { CommandBar } from "@/features/command-bar/command-bar";
import { ConversationList } from "@/features/conversations/conversation-list";
import { Island } from "@/features/island/island";
import { ProfileSheet } from "@/features/profile/profile-sheet";
import { ChannelView, ServerIndex } from "@/features/servers/channel-view";
import { AddServerDialog } from "@/features/servers/server-dialogs";
import { ServerRail } from "@/features/servers/server-rail";
import { ServerSidebar } from "@/features/servers/server-sidebar";
import { ThreadView } from "@/features/thread/thread-view";
import { cn } from "@/lib/utils";
import { useRealtime } from "@/realtime/use-realtime";

import { YouMenu } from "./you-menu";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const shortcut = isMac ? "⌘K" : "Ctrl K";

export function AppShell() {
  const me = useCurrentUser();
  const { conversationId, serverId, channelId } = useParams();
  const [commandOpen, setCommandOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [addServerOpen, setAddServerOpen] = useState(false);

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

  // On mobile the navigation and the open room are separate screens.
  const roomOpen = Boolean(conversationId || channelId);

  return (
    <div className="grain flex h-dvh overflow-hidden bg-chrome">
      {/* Navigation: server rail + sidebar */}
      <div className={cn("flex w-full min-w-0 md:w-auto", roomOpen && "hidden md:flex")}>
        <ServerRail activeServerId={serverId} onAddServer={() => setAddServerOpen(true)} />

        <aside
          aria-label="Sidebar"
          className="flex min-w-0 flex-1 flex-col pt-[env(safe-area-inset-top)] md:w-64 md:flex-none lg:w-72"
        >
          {serverId ? (
            <ServerSidebar serverId={serverId} activeChannelId={channelId} />
          ) : (
            <HomeSidebar activeConversationId={conversationId} onOpenCommand={() => setCommandOpen(true)} />
          )}

          <div className="mt-auto p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
            <YouMenu onEditProfile={() => setProfileOpen(true)} />
          </div>
        </aside>
      </div>

      {/* Main panel: inset on desktop, full-bleed on mobile */}
      <main
        className={cn(
          "relative flex min-w-0 flex-1 flex-col overflow-hidden bg-background",
          "md:my-2 md:mr-2 md:rounded-2xl md:border md:border-border md:shadow-[0_8px_30px_rgb(0_0_0/0.25)]",
          !roomOpen && "hidden md:flex"
        )}
      >
        {conversationId ? (
          <ThreadView key={conversationId} conversationId={conversationId} />
        ) : serverId && channelId ? (
          <ChannelView key={channelId} serverId={serverId} channelId={channelId} />
        ) : serverId ? (
          <ServerIndex serverId={serverId} />
        ) : (
          <EmptyHome onStart={() => setCommandOpen(true)} onAddServer={() => setAddServerOpen(true)} />
        )}
      </main>

      <Island />
      <CommandBar open={commandOpen} onOpenChange={setCommandOpen} />
      <ProfileSheet open={profileOpen} onOpenChange={setProfileOpen} />
      <AddServerDialog open={addServerOpen} onOpenChange={setAddServerOpen} />
    </div>
  );
}

function HomeSidebar({
  activeConversationId,
  onOpenCommand,
}: {
  activeConversationId: string | undefined;
  onOpenCommand: () => void;
}) {
  return (
    <>
      <div className="flex h-14 items-center gap-1 px-4 pt-2">
        <h1 className="flex-1 text-lg font-semibold tracking-tight">Messages</h1>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="hover:bg-sidebar-accent"
              onClick={onOpenCommand}
              aria-label="New message"
              aria-keyshortcuts={isMac ? "Meta+K" : "Control+K"}
            >
              <SquarePen className="size-[18px]" />
            </Button>
          </TooltipTrigger>
          <TooltipContent className="flex items-center gap-2">
            New message <Kbd>{shortcut}</Kbd>
          </TooltipContent>
        </Tooltip>
      </div>

      <button
        onClick={onOpenCommand}
        className="mx-3 mt-1 mb-3 flex h-9 items-center gap-2 rounded-xl bg-sidebar-accent px-3 text-left text-sm text-subtle-foreground outline-none transition-colors hover:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <Search className="size-4" />
        Search people & chats
        <Kbd className="ml-auto hidden md:inline-flex">{shortcut}</Kbd>
      </button>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <ConversationList activeId={activeConversationId} onNewConversation={onOpenCommand} />
      </div>
    </>
  );
}

function EmptyHome({ onStart, onAddServer }: { onStart: () => void; onAddServer: () => void }) {
  return (
    <div className="grid flex-1 place-items-center p-8">
      <div className="max-w-sm text-center">
        <span className="mx-auto grid size-16 place-items-center rounded-3xl bg-brand text-brand-foreground">
          <SquarePen className="size-7" />
        </span>
        <h2 className="mt-6 text-3xl font-semibold tracking-tight">Pick up a thread</h2>
        <p className="mt-2 text-muted-foreground">
          Open a conversation, message someone new, or bring your people together in a server.
        </p>
        <div className="mt-7 flex flex-wrap justify-center gap-2">
          <Button onClick={onStart} className="h-10 bg-brand px-4 text-brand-foreground hover:opacity-90">
            New message
            <Kbd className="bg-black/10 text-brand-foreground dark:bg-black/20">{shortcut}</Kbd>
          </Button>
          <Button variant="secondary" className="h-10 px-4" onClick={onAddServer}>
            Create a server
          </Button>
        </div>
      </div>
    </div>
  );
}
