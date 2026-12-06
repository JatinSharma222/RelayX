import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useMatch, useParams } from "react-router";
import { ChevronRight, MessageCirclePlus, Plus, Search, Ticket } from "lucide-react";

import { BrandGlyph } from "@/components/brand";
import { Kbd } from "@/components/ui/kbd";

import { useCurrentUser } from "@/features/auth/session";
import { CommandBar } from "@/features/command-bar/command-bar";
import { Island } from "@/features/island/island";
import { ProfileSheet } from "@/features/profile/profile-sheet";
import { ChannelView, ServerIndex } from "@/features/servers/channel-view";
import { AddServerDialog } from "@/features/servers/server-dialogs";
import { MentionsView } from "@/features/mentions/mentions-view";
import { ThreadView } from "@/features/thread/thread-view";
import { useConversations, useServers } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useUnreadTitle } from "@/lib/use-unread-title";
import { useRealtime } from "@/realtime/use-realtime";

import { ShortcutsDialog, useRoomShortcuts } from "./keyboard";
import { ListColumn } from "./list-column";
import { Rail } from "./rail";
import { TopBar } from "./top-bar";

export function AppShell() {
  const me = useCurrentUser();
  const { conversationId, serverId, channelId } = useParams();
  const mentionsOpen = useMatch("/mentions") !== null;
  const [commandOpen, setCommandOpen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const showShortcuts = useCallback(() => setShortcutsOpen(true), []);
  const [profileOpen, setProfileOpen] = useState(false);
  const [addServer, setAddServer] = useState<"create" | "join" | null>(null);

  useRealtime(me);
  useUnreadTitle();
  useRoomShortcuts({ serverId, activeId: conversationId ?? channelId, onShowHelp: showShortcuts });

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

  // On mobile the navigation and the open room are separate screens.
  const roomOpen = Boolean(conversationId || channelId || mentionsOpen);
  const [sidebarOpen, toggleSidebar] = useSidebarOpen();

  return (
    // One full-window glass surface over the warm ambient backdrop; columns split by hairlines.
    <div className="h-dvh">
      <div className="flex h-full flex-col overflow-hidden bg-glass backdrop-blur-2xl backdrop-saturate-150">
        <TopBar
          sidebarOpen={sidebarOpen}
          onToggleSidebar={toggleSidebar}
          onSearch={() => setCommandOpen(true)}
          onShowShortcuts={showShortcuts}
          onEditProfile={() => setProfileOpen(true)}
          className={cn(roomOpen && "max-md:hidden")}
        />

        <div className="flex min-h-0 flex-1">
          <Rail
            activeServerId={serverId}
            onAddServer={() => setAddServer("create")}
            className={cn(roomOpen && "max-md:hidden", !sidebarOpen && "md:hidden")}
          />

          <div
            className={cn(
              "min-w-0 flex-1 border-r border-hairline md:w-sidebar md:flex-none",
              roomOpen && "max-md:hidden",
              !sidebarOpen && "md:hidden"
            )}
          >
            <ListColumn
              activeConversationId={conversationId}
              activeServerId={serverId}
              activeChannelId={channelId}
              mentionsActive={mentionsOpen}
              onSearch={() => setCommandOpen(true)}
              onEditProfile={() => setProfileOpen(true)}
              onShowShortcuts={showShortcuts}
              onAddServer={setAddServer}
            />
          </div>

          <main ref={mainRef} className={cn("relative flex min-w-0 flex-1 flex-col", !roomOpen && "max-md:hidden")}>
            {mentionsOpen ? (
              <MentionsView />
            ) : conversationId ? (
              <ThreadView key={conversationId} conversationId={conversationId} />
            ) : serverId && channelId ? (
              <ChannelView key={channelId} serverId={serverId} channelId={channelId} />
            ) : serverId ? (
              <ServerIndex serverId={serverId} />
            ) : (
              <Home
                onSearch={() => setCommandOpen(true)}
                onCreateServer={() => setAddServer("create")}
                onJoinServer={() => setAddServer("join")}
              />
            )}
          </main>
        </div>
      </div>

      <Island anchorRef={mainRef} />
      <CommandBar open={commandOpen} onOpenChange={setCommandOpen} />
      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
      <ProfileSheet open={profileOpen} onOpenChange={setProfileOpen} />
      <AddServerDialog
        open={addServer !== null}
        onOpenChange={(open) => !open && setAddServer(null)}
        initialTab={addServer ?? "create"}
      />
    </div>
  );
}

const SIDEBAR_KEY = "relayx:sidebar";

/** Desktop sidebar (rail + list) shown or hidden, remembered across visits. */
function useSidebarOpen(): [boolean, () => void] {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) !== "hidden";
    } catch {
      return true;
    }
  });
  const toggle = useCallback(() => {
    setOpen((current) => {
      try {
        localStorage.setItem(SIDEBAR_KEY, current ? "hidden" : "shown");
      } catch {
        /* storage unavailable */
      }
      return !current;
    });
  }, []);
  return [open, toggle];
}

function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    // Tick on the minute boundary, then every minute.
    let interval: ReturnType<typeof setInterval> | undefined;
    const timeout = setTimeout(() => {
      setNow(new Date());
      interval = setInterval(() => setNow(new Date()), 60_000);
    }, 60_000 - (Date.now() % 60_000));
    return () => {
      clearTimeout(timeout);
      if (interval) clearInterval(interval);
    };
  }, []);
  return now;
}

function Home({
  onSearch,
  onCreateServer,
  onJoinServer,
}: {
  onSearch: () => void;
  onCreateServer: () => void;
  onJoinServer: () => void;
}) {
  const conversations = useConversations();
  const servers = useServers();
  const isNew = conversations.data?.length === 0 && servers.data?.length === 0;

  if (isNew) return <Welcome onSearch={onSearch} onCreateServer={onCreateServer} onJoinServer={onJoinServer} />;
  return <Clock onSearch={onSearch} />;
}

/** First run: nothing to show yet, so offer the three ways in. */
function Welcome({
  onSearch,
  onCreateServer,
  onJoinServer,
}: {
  onSearch: () => void;
  onCreateServer: () => void;
  onJoinServer: () => void;
}) {
  const me = useCurrentUser();
  const firstName = me.displayName.split(/\s+/)[0];

  return (
    <div className="grid flex-1 place-items-center overflow-y-auto p-8">
      <div className="w-full max-w-md">
        <BrandGlyph className="size-10" />
        <h2 className="mt-6 text-3xl font-semibold tracking-tight">Welcome, {firstName}</h2>
        <p className="mt-2 text-muted-foreground">RelayX is quiet until you bring people in. Pick a way to start.</p>

        <div className="mt-8 space-y-2">
          <WelcomeAction
            icon={<MessageCirclePlus className="size-5" />}
            title="Message someone"
            description="Find a person by name or @username."
            onClick={onSearch}
          />
          <WelcomeAction
            icon={<Ticket className="size-5" />}
            title="Join a server"
            description="Got an invite code? Jump straight in."
            onClick={onJoinServer}
          />
          <WelcomeAction
            icon={<Plus className="size-5" />}
            title="Create a server"
            description="A shared space with channels for your group."
            onClick={onCreateServer}
          />
        </div>

        <p className="mt-8 text-sm text-subtle-foreground">
          Tip: press <Kbd>{isMac ? "⌘K" : "Ctrl K"}</Kbd> anytime to search.
        </p>
      </div>
    </div>
  );
}

function WelcomeAction({
  icon,
  title,
  description,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex w-full items-center gap-4 rounded-2xl bg-pill p-4 text-left outline-none transition-colors hover:bg-foreground/[0.07] focus-visible:ring-3 focus-visible:ring-ring/20"
    >
      <span className="grid size-11 shrink-0 place-items-center rounded-full bg-background text-foreground shadow-sm">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{title}</span>
        <span className="block text-sm text-muted-foreground">{description}</span>
      </span>
      <ChevronRight className="size-4 text-subtle-foreground transition-transform group-hover:translate-x-0.5" />
    </button>
  );
}

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** Nothing open: a quiet clock and a way to find someone. */
function Clock({ onSearch }: { onSearch: () => void }) {
  const now = useMinuteClock();
  const time = now.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });
  const day = now.getDate();
  const weekday = now.toLocaleDateString(undefined, { weekday: "long" });
  const month = now.toLocaleDateString(undefined, { month: "long" });

  return (
    <div className="grid flex-1 place-items-center p-8">
      <div className="flex flex-col items-center">
        <time
          dateTime={now.toISOString()}
          className="text-[7rem] leading-none font-extralight tracking-[-0.04em] tabular-nums"
        >
          {time}
        </time>

        <div className="mt-8 flex items-center gap-3">
          <span className="text-[3.5rem] leading-none font-extralight tabular-nums">{day}</span>
          <span className="text-left text-[length:max(0.6875rem,10px)] leading-tight font-medium tracking-[0.18em] text-muted-foreground uppercase">
            {weekday}
            <br />
            {month}
          </span>
        </div>

        <button
          onClick={onSearch}
          className="group mt-14 flex items-center gap-4 rounded-full px-5 py-3 outline-none transition-colors hover:bg-pill focus-visible:ring-3 focus-visible:ring-ring/20"
        >
          <span className="text-[1.0625rem] font-light tracking-[0.3em] text-muted-foreground transition-colors group-hover:text-foreground">
            find someone
          </span>
          <Search className="size-5" strokeWidth={2} />
        </button>
      </div>
    </div>
  );
}
