import { useState } from "react";
import { can, kickableRoles, type PresenceStatus } from "@repo/shared";
import { Crown, MoreHorizontal, ShieldCheck, ShieldOff, UserMinus } from "lucide-react";

import { PRESENCE_LABEL } from "@/components/presence";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { UserAvatar } from "@/components/user-avatar";
import type { ServerDetail, ServerMember } from "@/lib/api";
import { useMembers } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useConnection, usePresenceStore } from "@/state/live";
import { useCurrentUser } from "@/features/auth/session";

import { MemberActionDialog, type MemberAction } from "./member-dialogs";

export function MembersPanel({ server }: { server: ServerDetail }) {
  const me = useCurrentUser();
  const members = useMembers(server.id);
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
      <MemberGroup server={server} title={`Online — ${online.length}`} members={online} statusOf={statusOf} />
      {offline.length > 0 && (
        <MemberGroup
          server={server}
          title={`Offline — ${offline.length}`}
          members={offline}
          statusOf={statusOf}
          dimmed
        />
      )}
    </div>
  );
}

function MemberGroup({
  server,
  title,
  members,
  statusOf,
  dimmed,
}: {
  server: ServerDetail;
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
              className="group/member flex items-center gap-3 rounded-lg px-2 py-1.5"
            >
              <UserAvatar
                user={member}
                size="sm"
                presence={status}
                presenceRingClassName="ring-presence-ring"
                className={cn(dimmed && "opacity-55")}
              />
              <span className={cn("min-w-0 flex-1", dimmed && "opacity-55")}>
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
              <MemberMenu server={server} member={member} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** What your role lets you do to this member, behind a "…"; nothing if that's nothing. */
function MemberMenu({ server, member }: { server: ServerDetail; member: ServerMember }) {
  const me = useCurrentUser();
  const [action, setAction] = useState<MemberAction>("kick");
  const [open, setOpen] = useState(false);

  const canChangeRole = can(server.role, "MANAGE_ROLES") && member.role !== "OWNER";
  const canKick = kickableRoles(server.role).includes(member.role);
  if (member.id === me.id || (!canChangeRole && !canKick)) return null;

  const choose = (next: MemberAction) => () => {
    setAction(next);
    setOpen(true);
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={`Manage ${member.nickname || member.displayName}`}
          className="grid size-7 shrink-0 place-items-center rounded-md text-subtle-foreground opacity-0 outline-none transition-opacity group-hover/member:opacity-100 hover:bg-foreground/[0.06] hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/30 data-[state=open]:opacity-100 pointer-coarse:size-10 pointer-coarse:opacity-100"
        >
          <MoreHorizontal className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          {canChangeRole && (
            <>
              <DropdownMenuItem onSelect={choose(member.role === "ADMIN" ? "demote" : "promote")}>
                {member.role === "ADMIN" ? <ShieldOff /> : <ShieldCheck />}
                {member.role === "ADMIN" ? "Remove as Admin…" : "Make Admin…"}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={choose("transfer")}>
                <Crown />
                Transfer Ownership…
              </DropdownMenuItem>
            </>
          )}
          {canChangeRole && canKick && <DropdownMenuSeparator />}
          {canKick && (
            <DropdownMenuItem variant="destructive" onSelect={choose("kick")}>
              <UserMinus />
              Remove from Server…
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <MemberActionDialog server={server} member={member} action={action} open={open} onOpenChange={setOpen} />
    </>
  );
}
