import type { PresenceStatus } from "@repo/shared";
import { Crown, ShieldCheck } from "lucide-react";

import { PRESENCE_LABEL } from "@/components/presence";
import { Skeleton } from "@/components/ui/skeleton";
import { UserAvatar } from "@/components/user-avatar";
import type { ServerMember } from "@/lib/api";
import { useMembers } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useConnection, usePresenceStore } from "@/state/live";
import { useCurrentUser } from "@/features/auth/session";

export function MembersPanel({ serverId }: { serverId: string }) {
  const me = useCurrentUser();
  const members = useMembers(serverId);
  const presence = usePresenceStore((state) => state.byUser);
  const self = usePresenceStore((state) => state.self);
  const connection = useConnection();

  if (members.isPending) {
    return (
      <div className="space-y-3 p-4" aria-busy="true">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="flex items-center gap-3">
            <Skeleton className="size-8 rounded-full" />
            <Skeleton className="h-3 flex-1" />
          </div>
        ))}
      </div>
    );
  }

  if (members.isError) {
    return <p className="p-4 text-sm text-muted-foreground">Couldn't load members.</p>;
  }

  const statusOf = (member: ServerMember): PresenceStatus => {
    if (member.id === me.id) return connection.status === "open" ? self : "OFFLINE";
    return presence[member.id]?.status ?? "OFFLINE";
  };

  const online = members.data.filter((m) => statusOf(m) !== "OFFLINE");
  const offline = members.data.filter((m) => statusOf(m) === "OFFLINE");

  return (
    <div className="space-y-5 p-3">
      <MemberGroup title={`Online — ${online.length}`} members={online} statusOf={statusOf} />
      {offline.length > 0 && (
        <MemberGroup title={`Offline — ${offline.length}`} members={offline} statusOf={statusOf} dimmed />
      )}
    </div>
  );
}

function MemberGroup({
  title,
  members,
  statusOf,
  dimmed,
}: {
  title: string;
  members: ServerMember[];
  statusOf: (member: ServerMember) => PresenceStatus;
  dimmed?: boolean;
}) {
  return (
    <section>
      <h3 className="px-2 pb-1.5 text-[length:max(0.6875rem,10px)] font-semibold tracking-wider text-subtle-foreground uppercase">
        {title}
      </h3>
      <ul className="space-y-0.5">
        {members.map((member) => {
          const status = statusOf(member);
          return (
            <li
              key={member.id}
              className={cn("flex items-center gap-3 rounded-lg px-2 py-1.5", dimmed && "opacity-55")}
            >
              <UserAvatar user={member} size="sm" presence={status} presenceRingClassName="ring-presence-ring" />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-medium">{member.nickname || member.displayName}</span>
                  {member.role === "OWNER" && (
                    <Crown className="size-3.5 shrink-0 text-status-idle" aria-label="Owner" />
                  )}
                  {member.role === "ADMIN" && (
                    <ShieldCheck className="size-3.5 shrink-0 text-link" aria-label="Admin" />
                  )}
                </span>
                <span className="block truncate text-[length:max(0.6875rem,10px)] text-subtle-foreground">
                  {status === "OFFLINE" ? `@${member.username}` : PRESENCE_LABEL[status]}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
