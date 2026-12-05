import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { Search } from "lucide-react";

import { useCurrentUser } from "@/features/auth/session";
import { CommandBar } from "@/features/command-bar/command-bar";
import { Island } from "@/features/island/island";
import { ProfileSheet } from "@/features/profile/profile-sheet";
import { ChannelView, ServerIndex } from "@/features/servers/channel-view";
import { AddServerDialog } from "@/features/servers/server-dialogs";
import { ThreadView } from "@/features/thread/thread-view";
import { cn } from "@/lib/utils";
import { useRealtime } from "@/realtime/use-realtime";

import { ListColumn } from "./list-column";
import { Rail } from "./rail";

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

  // On mobile the navigation and the open room are separate screens.
  const roomOpen = Boolean(conversationId || channelId);

  return (
    // The app floats as a rounded black frame on the backdrop (full-bleed on mobile).
    <div className="h-dvh bg-backdrop md:p-3">
      <div className="flex h-full overflow-hidden bg-chrome md:rounded-[34px] md:shadow-[0_24px_60px_-12px_rgb(0_0_0/0.35)]">
        <Rail
          activeServerId={serverId}
          onSearch={() => setCommandOpen(true)}
          onAddServer={() => setAddServerOpen(true)}
          onEditProfile={() => setProfileOpen(true)}
          className={cn(roomOpen && "hidden md:flex")}
        />

        {/* The panel */}
        <div
          className={cn(
            "flex min-w-0 flex-1 overflow-hidden bg-background",
            roomOpen ? "md:my-1.5 md:mr-1.5 md:rounded-[28px]" : "my-1.5 mr-1.5 rounded-[28px]"
          )}
        >
          <div
            className={cn(
              "w-full shrink-0 border-r border-sidebar-border md:w-72 lg:w-80",
              roomOpen && "hidden md:block"
            )}
          >
            <ListColumn
              activeConversationId={conversationId}
              activeServerId={serverId}
              activeChannelId={channelId}
              onSearch={() => setCommandOpen(true)}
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
              <Home onSearch={() => setCommandOpen(true)} />
            )}
          </main>
        </div>

        <Island />
        <CommandBar open={commandOpen} onOpenChange={setCommandOpen} />
        <ProfileSheet open={profileOpen} onOpenChange={setProfileOpen} />
        <AddServerDialog open={addServerOpen} onOpenChange={setAddServerOpen} />
      </div>
    </div>
  );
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

/** Nothing open: a quiet clock and a way to find someone. */
function Home({ onSearch }: { onSearch: () => void }) {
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
          className="text-[112px] leading-none font-extralight tracking-[-0.04em] tabular-nums"
        >
          {time}
        </time>

        <div className="mt-8 flex items-center gap-3">
          <span className="text-[56px] leading-none font-extralight tabular-nums">{day}</span>
          <span className="text-left text-[11px] leading-tight font-medium tracking-[0.18em] text-muted-foreground uppercase">
            {weekday}
            <br />
            {month}
          </span>
        </div>

        <button
          onClick={onSearch}
          className="group mt-14 flex items-center gap-4 rounded-full px-5 py-3 outline-none transition-colors hover:bg-pill focus-visible:ring-3 focus-visible:ring-ring/20"
        >
          <span className="text-[17px] font-light tracking-[0.3em] text-muted-foreground transition-colors group-hover:text-foreground">
            find someone
          </span>
          <Search className="size-5" strokeWidth={2} />
        </button>
      </div>
    </div>
  );
}
