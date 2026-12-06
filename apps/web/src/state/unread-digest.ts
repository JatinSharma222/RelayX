import { useIslandStore } from "./island";

type DigestState = Pick<
  ReturnType<typeof useIslandStore.getState>,
  "unread" | "mentions" | "prefs" | "channelServers" | "activeRoom"
>;

/** Where a room lives in the app, if we know enough to link to it. */
function pathOf(key: string, channelServers: Record<string, string>): string | null {
  const [type, id] = key.split(":");
  if (type === "CONVERSATION") return `/c/${id}`;
  const serverId = channelServers[key];
  return serverId ? `/s/${serverId}/${id}` : null;
}

/**
 * The next room worth opening: rooms that @mention you first, then unmuted
 * DMs, then unmuted channels — never the room you're in.
 */
export function nextUnreadPath(state: DigestState): string | null {
  const candidates = Object.entries(state.unread)
    .filter(([key, count]) => count > 0 && key !== state.activeRoom)
    .filter(([key]) => !state.prefs[key]?.muted || (state.mentions[key] ?? 0) > 0)
    .map(([key]) => key)
    .sort((a, b) => {
      const rank = (key: string) =>
        (state.mentions[key] ?? 0) > 0 ? 0 : key.startsWith("CONVERSATION:") ? 1 : 2;
      return rank(a) - rank(b);
    });

  for (const key of candidates) {
    const path = pathOf(key, state.channelServers);
    if (path) return path;
  }
  return null;
}

export type UnreadDigest = { rooms: number; messages: number; mentions: number };

/** Totals for the Island's resting state (muted rooms only count if they mention you). */
export function useUnreadDigest(): UnreadDigest {
  const unread = useIslandStore((s) => s.unread);
  const mentions = useIslandStore((s) => s.mentions);
  const prefs = useIslandStore((s) => s.prefs);
  const activeRoom = useIslandStore((s) => s.activeRoom);

  let rooms = 0;
  let messages = 0;
  let mentionTotal = 0;
  for (const [key, count] of Object.entries(unread)) {
    if (count <= 0 || key === activeRoom) continue;
    const mentioned = mentions[key] ?? 0;
    if (prefs[key]?.muted && mentioned === 0) continue;
    rooms += 1;
    messages += count;
    mentionTotal += mentioned;
  }
  return { rooms, messages, mentions: mentionTotal };
}
