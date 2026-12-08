import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useQueries, useQuery } from "@tanstack/react-query";
import { AtSign, Hash, Pin, Search, Sparkles } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { UserAvatar } from "@/components/user-avatar";
import { useCurrentUser } from "@/features/auth/session";
import { useServerPeople } from "@/features/conversations/use-server-people";
import { useStartConversation } from "@/features/conversations/use-start-conversation";
import { CountBadge } from "@/features/shell/sidebar";
import { ServerIcon } from "@/features/servers/server-icon";
import { api, type ServerDetail } from "@/lib/api";
import { pinsKey, roomKey, serverKey, useConversations, useServers } from "@/lib/queries";
import { plainText } from "@/lib/rich-text";
import { shortStamp } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useIslandStore } from "@/state/island";
import { usePresenceStore } from "@/state/live";

/**
 * Nothing open: a catch-up page. What needs you (unread @mentions and DMs),
 * unread rooms by server, who's online, and recently pinned messages.
 */
export function Home({ onSearch }: { onSearch: () => void }) {
  const me = useCurrentUser();
  const now = useMinuteClock();
  const servers = useServers();
  const details = useQueries({
    queries: (servers.data ?? []).map((server) => ({
      queryKey: serverKey(server.id),
      queryFn: () => api.server(server.id),
      staleTime: 60_000,
    })),
  });
  const serverDetails = details.flatMap((q) => (q.data ? [q.data] : []));

  const time = now.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });
  const date = now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
  const firstName = me.displayName.split(/\s+/)[0];

  return (
    <div className="@container min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-4xl px-6 pt-12 pb-10 max-md:px-4 max-md:pt-7 max-md:pb-6">
        <header className="mb-8">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
            <time dateTime={now.toISOString()} className="text-[3.5rem] leading-none font-extralight tracking-[-0.03em] tabular-nums">
              {time}
            </time>
            <span className="text-[length:max(0.6875rem,10px)] font-medium tracking-[0.18em] text-muted-foreground uppercase">
              {date}
            </span>
          </div>
          <p className="mt-3 text-xl font-light text-muted-foreground">
            {greeting(now)}, <span className="text-foreground">{firstName}</span>
          </p>
        </header>

        <div className="grid gap-4 @2xl:grid-cols-2">
          <NeedsYou servers={serverDetails} />
          <UnreadRooms servers={serverDetails} />
          <OnlineNow onSearch={onSearch} />
          <RecentPins servers={serverDetails} />
        </div>
      </div>
    </div>
  );
}

function greeting(now: Date): string {
  const hour = now.getHours();
  if (hour < 5) return "Working late";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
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

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

function HomeCard({ title, icon, children, className }: { title: string; icon: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card size="sm" className={cn("gap-2 bg-row-hover ring-foreground/8 backdrop-blur-sm", className)}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-meta font-medium tracking-[0.08em] text-muted-foreground uppercase [&>svg]:size-3.5">
          {icon}
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="px-1.5">{children}</CardContent>
    </Card>
  );
}

const ITEM = "flex touch:min-h-11 items-center gap-2.5 rounded-row px-2 py-1.5 text-nav outline-none transition-colors hover:bg-row-hover focus-visible:ring-2 focus-visible:ring-ring/30";

function Quiet({ children }: { children: ReactNode }) {
  return <p className="px-2 py-1.5 text-nav text-subtle-foreground">{children}</p>;
}

type ChannelInfo = { server: ServerDetail; name: string };

function channelLookup(servers: ServerDetail[]): Map<string, ChannelInfo> {
  const map = new Map<string, ChannelInfo>();
  for (const server of servers) for (const channel of server.channels) map.set(channel.id, { server, name: channel.name });
  return map;
}

/** Unread @mentions (newest per room) and unread DMs. */
function NeedsYou({ servers }: { servers: ServerDetail[] }) {
  const conversations = useConversations();
  const unread = useIslandStore((state) => state.unread);
  const mentionCounts = useIslandStore((state) => state.mentions);
  const prefs = useIslandStore((state) => state.prefs);
  const totalMentions = Object.values(mentionCounts).reduce((sum, n) => sum + n, 0);
  const mentions = useQuery({
    queryKey: ["mentions", "home", totalMentions],
    queryFn: () => api.mentions(),
    enabled: totalMentions > 0,
    staleTime: 30_000,
  });
  const channels = channelLookup(servers);

  type Item = { key: string; to: string; avatar: ReactNode; title: ReactNode; preview: string; at: string; count: number; strong: boolean };
  const items: Item[] = [];
  const seen = new Set<string>();

  for (const mention of mentions.data?.items ?? []) {
    const key = roomKey(mention.room);
    if (seen.has(key) || (mentionCounts[key] ?? 0) === 0) continue;
    seen.add(key);
    const channel = mention.room.type === "CHANNEL" ? channels.get(mention.room.id) : undefined;
    items.push({
      key,
      to: mention.room.type === "CHANNEL" ? `/s/${mention.room.serverId}/${mention.room.id}` : `/c/${mention.room.id}`,
      avatar: <UserAvatar user={mention.sender} size="sm" />,
      title: (
        <>
          {mention.sender.displayName}
          {mention.room.type === "CHANNEL" && (
            <span className="font-normal text-subtle-foreground"> in #{channel?.name ?? mention.room.name}</span>
          )}
        </>
      ),
      preview: plainText(mention.message.content),
      at: mention.message.createdAt,
      count: mentionCounts[key] ?? 0,
      strong: true,
    });
  }

  for (const conversation of conversations.data ?? []) {
    const key = roomKey({ type: "CONVERSATION", id: conversation.id });
    const count = unread[key] ?? 0;
    if (seen.has(key) || count === 0 || prefs[key]?.muted || !conversation.lastMessage) continue;
    items.push({
      key,
      to: `/c/${conversation.id}`,
      avatar: <UserAvatar user={conversation.participant} size="sm" />,
      title: conversation.participant.displayName,
      preview: plainText(conversation.lastMessage.content),
      at: conversation.lastMessage.createdAt,
      count,
      strong: false,
    });
  }

  items.sort((a, b) => Number(b.strong) - Number(a.strong) || b.at.localeCompare(a.at));

  return (
    <HomeCard title="Needs you" icon={<AtSign />}>
      {items.length === 0 ? (
        <Quiet>You're all caught up ✨</Quiet>
      ) : (
        <ul>
          {items.slice(0, 6).map((item) => (
            <li key={item.key}>
              <Link to={item.to} className={ITEM}>
                {item.avatar}
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="truncate font-semibold">{item.title}</span>
                    <time dateTime={item.at} className="ml-auto shrink-0 text-meta text-subtle-foreground tabular-nums">
                      {shortStamp(item.at)}
                    </time>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-meta text-muted-foreground">{item.preview}</span>
                    <CountBadge count={item.count} strong={item.strong} />
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </HomeCard>
  );
}

/** Channels with unread messages, grouped by server (muted ones only if they mention you). */
function UnreadRooms({ servers }: { servers: ServerDetail[] }) {
  const unread = useIslandStore((state) => state.unread);
  const mentions = useIslandStore((state) => state.mentions);
  const prefs = useIslandStore((state) => state.prefs);

  const groups = servers
    .map((server) => ({
      server,
      channels: server.channels.flatMap((channel) => {
        const key = roomKey({ type: "CHANNEL", id: channel.id });
        const count = unread[key] ?? 0;
        const mentionCount = mentions[key] ?? 0;
        if (count === 0 || (prefs[key]?.muted && mentionCount === 0)) return [];
        return [{ channel, count, mentionCount }];
      }),
    }))
    .filter((group) => group.channels.length > 0);

  return (
    <HomeCard title="Unread" icon={<Hash />}>
      {groups.length === 0 ? (
        <Quiet>No unread channels.</Quiet>
      ) : (
        <div className="space-y-2">
          {groups.map(({ server, channels }) => (
            <div key={server.id}>
              <p className="flex items-center gap-2 px-2 pt-0.5 pb-1 text-meta font-medium text-muted-foreground">
                <ServerIcon server={server} className="size-4 rounded-[0.25rem] text-[0.4375rem]" />
                {server.name}
              </p>
              <ul>
                {channels.slice(0, 5).map(({ channel, count, mentionCount }) => (
                  <li key={channel.id}>
                    <Link to={`/s/${server.id}/${channel.id}`} className={cn(ITEM, "py-1")}>
                      <Hash className="size-4 shrink-0 text-subtle-foreground" />
                      <span className="min-w-0 flex-1 truncate font-semibold">{channel.name}</span>
                      <CountBadge count={count} strong={mentionCount > 0} />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </HomeCard>
  );
}

/** Online teammates first, then the rest; click to message. */
function OnlineNow({ onSearch }: { onSearch: () => void }) {
  const people = useServerPeople();
  const byUser = usePresenceStore((state) => state.byUser);
  const start = useStartConversation();
  const conversations = useConversations();
  const online = people.filter((person) => person.online);
  const shown = (online.length > 0 ? online : people).slice(0, 8);

  return (
    <HomeCard title={online.length > 0 ? `Online now · ${online.length}` : "Your people"} icon={<Sparkles />}>
      {online.length === 0 && people.length > 0 && <Quiet>Nobody else is online right now.</Quiet>}
      <div className="flex flex-wrap gap-1 px-1">
        {shown.map(({ member }) => {
          const status = byUser[member.id]?.status;
          const existing = conversations.data?.find((c) => c.participant.id === member.id);
          const avatar = (
            <>
              <UserAvatar
                user={member}
                size="lg"
                presence={status === "OFFLINE" ? undefined : status}
                presenceRingClassName="ring-presence-ring"
              />
              <span className="w-16 truncate text-center text-meta text-muted-foreground group-hover:text-foreground">
                {member.displayName.split(/\s+/)[0]}
              </span>
            </>
          );
          const className = "group flex flex-col items-center gap-1.5 rounded-row p-2 outline-none transition-colors hover:bg-row-hover focus-visible:ring-2 focus-visible:ring-ring/30";
          return existing ? (
            <Link key={member.id} to={`/c/${existing.id}`} title={`Message ${member.displayName}`} className={className}>
              {avatar}
            </Link>
          ) : (
            <button key={member.id} type="button" onClick={() => start.mutate(member.id)} disabled={start.isPending} title={`Message ${member.displayName}`} className={className}>
              {avatar}
            </button>
          );
        })}
        <button
          type="button"
          onClick={onSearch}
          className="group flex flex-col items-center gap-1.5 rounded-row p-2 outline-none transition-colors hover:bg-row-hover focus-visible:ring-2 focus-visible:ring-ring/30"
        >
          <span className="grid size-10 place-items-center rounded-[calc(var(--rx-avatar-radius)*1.3)] bg-pill text-muted-foreground group-hover:text-foreground">
            <Search className="size-4" />
          </span>
          <span className="w-16 truncate text-center text-meta text-muted-foreground group-hover:text-foreground">Find</span>
        </button>
      </div>
    </HomeCard>
  );
}

const PIN_ROOMS_MAX = 12;

/** The newest pinned messages across your channels. */
function RecentPins({ servers }: { servers: ServerDetail[] }) {
  const channels = servers.flatMap((server) => server.channels.map((channel) => ({ server, channel }))).slice(0, PIN_ROOMS_MAX);
  const pins = useQueries({
    queries: channels.map(({ channel }) => ({
      queryKey: pinsKey({ type: "CHANNEL", id: channel.id }),
      queryFn: () => api.pins("CHANNEL", channel.id),
      staleTime: 5 * 60_000,
    })),
  });
  const conversations = useConversations();
  const people = useServerPeople();
  const me = useCurrentUser();
  const nameOf = (id: string) =>
    id === me.id ? me : people.find((p) => p.member.id === id)?.member ?? conversations.data?.find((c) => c.participant.id === id)?.participant;

  const recent = pins
    .flatMap((query, index) => (query.data ?? []).map((pin) => ({ pin, ...channels[index]! })))
    .sort((a, b) => b.pin.pinnedAt.localeCompare(a.pin.pinnedAt))
    .slice(0, 4);

  return (
    <HomeCard title="Pinned" icon={<Pin />}>
      {recent.length === 0 ? (
        <Quiet>Nothing pinned yet. Pin a message to keep it handy.</Quiet>
      ) : (
        <ul>
          {recent.map(({ pin, server, channel }) => {
            const sender = nameOf(pin.senderId);
            return (
              <li key={pin.id}>
                <Link to={`/s/${server.id}/${channel.id}`} className={cn(ITEM, "items-start")}>
                  {sender ? <UserAvatar user={sender} size="sm" /> : <span className="size-7 shrink-0" />}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-1.5 text-meta">
                      <span className="truncate font-semibold text-foreground">{sender?.displayName ?? "Someone"}</span>
                      <span className="shrink-0 text-subtle-foreground">in #{channel.name}</span>
                    </span>
                    <span className="line-clamp-2 text-meta leading-snug text-muted-foreground">{plainText(pin.content)}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </HomeCard>
  );
}
