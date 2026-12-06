import { useQueries } from "@tanstack/react-query";

import { PRESENCE_LABEL } from "@/components/presence";
import { UserAvatar } from "@/components/user-avatar";
import { useCurrentUser } from "@/features/auth/session";
import { rowClassName, SidebarSection } from "@/features/shell/sidebar";
import { api, type ServerMember } from "@/lib/api";
import { membersKey, useConversations, useServers } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { usePresenceStore } from "@/state/live";

import { useStartConversation } from "./use-start-conversation";

const MAX_PEOPLE = 6;

/**
 * Teammates from your servers you haven't messaged yet, online first, so the
 * DM home suggests who to talk to. Clicking one opens a new DM.
 */
export function SuggestedPeople() {
  const me = useCurrentUser();
  const servers = useServers();
  const conversations = useConversations();
  const byUser = usePresenceStore((state) => state.byUser);
  const start = useStartConversation();
  const members = useQueries({
    queries: (servers.data ?? []).map((server) => ({
      queryKey: membersKey(server.id),
      queryFn: () => api.members(server.id),
      staleTime: 60_000,
    })),
  });

  if (!conversations.data) return null;
  const talkedTo = new Set(conversations.data.map((c) => c.participant.id));

  const people = new Map<string, { member: ServerMember; serverName: string }>();
  for (const [index, query] of members.entries()) {
    const serverName = servers.data?.[index]?.name ?? "";
    for (const member of query.data ?? []) {
      if (member.id === me.id || talkedTo.has(member.id) || people.has(member.id)) continue;
      people.set(member.id, { member, serverName });
    }
  }

  const isOnline = (id: string) => {
    const status = byUser[id]?.status;
    return status !== undefined && status !== "OFFLINE";
  };
  const suggested = [...people.values()]
    .sort(
      (a, b) =>
        Number(isOnline(b.member.id)) - Number(isOnline(a.member.id)) ||
        a.member.displayName.localeCompare(b.member.displayName)
    )
    .slice(0, MAX_PEOPLE);

  if (suggested.length === 0) return null;

  return (
    <SidebarSection id="people" title="People">
      <ul className="space-y-0.5">
        {suggested.map(({ member, serverName }) => {
          const status = byUser[member.id]?.status;
          const pending = start.isPending && start.variables === member.id;
          return (
            <li key={member.id}>
              <button
                type="button"
                onClick={() => start.mutate(member.id)}
                disabled={start.isPending}
                title={`Message ${member.displayName}`}
                className={cn(
                  rowClassName(false),
                  "h-auto w-full gap-2.5 py-1.5 text-left text-muted-foreground hover:text-foreground disabled:cursor-default",
                  pending && "opacity-60"
                )}
              >
                <UserAvatar
                  user={member}
                  size="sm"
                  presence={status === "OFFLINE" ? undefined : status}
                  presenceRingClassName="ring-presence-ring"
                />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate">{member.displayName}</span>
                  <span className="truncate text-meta text-subtle-foreground">
                    {status && status !== "OFFLINE" ? `${PRESENCE_LABEL[status]} · ` : ""}
                    {serverName}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </SidebarSection>
  );
}
