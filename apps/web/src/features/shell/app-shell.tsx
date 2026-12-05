import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { MessagesSquare } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useCurrentUser } from "@/features/auth/session";
import { CommandBar } from "@/features/command-bar/command-bar";
import { Island } from "@/features/island/island";
import { ProfileSheet } from "@/features/profile/profile-sheet";
import { ChannelView, ServerIndex } from "@/features/servers/channel-view";
import { AddServerDialog } from "@/features/servers/server-dialogs";
import { ThreadView } from "@/features/thread/thread-view";
import { cn } from "@/lib/utils";
import { useRealtime } from "@/realtime/use-realtime";

import { Sidebar } from "./sidebar";

export function AppShell() {
  const me = useCurrentUser();
  const { conversationId, serverId, channelId } = useParams();
  const [commandOpen, setCommandOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [addServerOpen, setAddServerOpen] = useState(false);

  useRealtime(me.id);

  // ⌘K / Ctrl+K opens search from anywhere.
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

  // On mobile the sidebar and the open room are separate screens.
  const roomOpen = Boolean(conversationId || channelId);

  return (
    <div className="flex h-dvh overflow-hidden bg-background">
      <div
        className={cn(
          "w-full shrink-0 border-r border-sidebar-border md:w-72 lg:w-80",
          roomOpen && "hidden md:block"
        )}
      >
        <Sidebar
          activeConversationId={conversationId}
          activeServerId={serverId}
          activeChannelId={channelId}
          onSearch={() => setCommandOpen(true)}
          onAddServer={() => setAddServerOpen(true)}
          onEditProfile={() => setProfileOpen(true)}
        />
      </div>

      <main className={cn("relative flex min-w-0 flex-1 flex-col", !roomOpen && "hidden md:flex")}>
        {conversationId ? (
          <ThreadView key={conversationId} conversationId={conversationId} />
        ) : serverId && channelId ? (
          <ChannelView key={channelId} serverId={serverId} channelId={channelId} />
        ) : serverId ? (
          <ServerIndex serverId={serverId} />
        ) : (
          <EmptyState onNewMessage={() => setCommandOpen(true)} />
        )}
      </main>

      <Island />
      <CommandBar open={commandOpen} onOpenChange={setCommandOpen} />
      <ProfileSheet open={profileOpen} onOpenChange={setProfileOpen} />
      <AddServerDialog open={addServerOpen} onOpenChange={setAddServerOpen} />
    </div>
  );
}

function EmptyState({ onNewMessage }: { onNewMessage: () => void }) {
  return (
    <div className="grid flex-1 place-items-center p-8">
      <div className="max-w-xs text-center">
        <MessagesSquare className="mx-auto size-12 text-subtle-foreground/70" strokeWidth={1.25} />
        <h2 className="mt-4 text-xl font-semibold">No Conversation Selected</h2>
        <p className="mt-1 text-[14px] text-muted-foreground">
          Choose a conversation or channel from the sidebar, or start a new one.
        </p>
        <Button className="mt-5" onClick={onNewMessage}>
          New Message
        </Button>
      </div>
    </div>
  );
}
