import { useQueries } from "@tanstack/react-query";

import { useCurrentUser } from "@/features/auth/session";
import { api, type ServerMember } from "@/lib/api";
import { membersKey, useServers } from "@/lib/queries";
import { usePresenceStore } from "@/state/live";

export type ServerPerson = { member: ServerMember; serverName: string; online: boolean };

/** Everyone you share a server with (not you), deduped, online first then by name. */
export function useServerPeople(): ServerPerson[] {
  const me = useCurrentUser();
  const servers = useServers();
  const byUser = usePresenceStore((state) => state.byUser);
  const members = useQueries({
    queries: (servers.data ?? []).map((server) => ({
      queryKey: membersKey(server.id),
      queryFn: () => api.members(server.id),
      staleTime: 60_000,
    })),
  });

  const people = new Map<string, ServerPerson>();
  for (const [index, query] of members.entries()) {
    const serverName = servers.data?.[index]?.name ?? "";
    for (const member of query.data ?? []) {
      if (member.id === me.id || people.has(member.id)) continue;
      const status = byUser[member.id]?.status;
      people.set(member.id, { member, serverName, online: status !== undefined && status !== "OFFLINE" });
    }
  }

  return [...people.values()].sort(
    (a, b) => Number(b.online) - Number(a.online) || a.member.displayName.localeCompare(b.member.displayName)
  );
}
