import { useEffect, useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { api, type ServerDetail, type ServerMember } from "@/lib/api";
import { membersKey, serverKey, setMemberRole } from "@/lib/queries";

import { ConfirmDialog } from "./server-dialogs";

export type MemberAction = "promote" | "demote" | "transfer" | "kick";

const COPY: Record<MemberAction, (name: string, server: string) => { title: string; description: string; confirm: string }> = {
  promote: (name) => ({
    title: `Make ${name} an admin?`,
    description: "Admins can manage channels, share and reset the invite code, delete messages and remove members.",
    confirm: "Make Admin",
  }),
  demote: (name) => ({
    title: `Remove ${name} as an admin?`,
    description: "They'll stay in the server as a regular member.",
    confirm: "Remove as Admin",
  }),
  transfer: (name, server) => ({
    title: `Make ${name} the owner?`,
    description: `They'll have full control of “${server}”, including deleting it. You'll become an admin, and only they can give it back.`,
    confirm: "Transfer Ownership",
  }),
  kick: (name, server) => ({
    title: `Remove ${name}?`,
    description: `They'll lose access to “${server}” right away. Their messages stay.`,
    confirm: "Remove",
  }),
};

/** Confirms and runs one moderation action on a member. */
export function MemberActionDialog({
  server,
  member,
  action,
  open,
  onOpenChange,
}: {
  server: ServerDetail;
  member: ServerMember;
  action: MemberAction;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const checkboxId = useId();
  const [resetInvite, setResetInvite] = useState(true);
  const copy = COPY[action](member.nickname || member.displayName, server.name);

  const run = useMutation({
    mutationFn: async () => {
      if (action === "kick") await api.kickMember(server.id, member.id, resetInvite);
      else if (action === "transfer") await api.transferOwnership(server.id, member.id);
      else await api.updateMember(server.id, member.id, action === "promote" ? "ADMIN" : "MEMBER");
    },
    onSuccess: () => {
      onOpenChange(false);
      // The gateway announces these too; don't depend on it for your own action.
      if (action === "promote" || action === "demote") {
        setMemberRole(queryClient, server.id, member.id, action === "promote" ? "ADMIN" : "MEMBER");
        return;
      }
      void queryClient.invalidateQueries({ queryKey: membersKey(server.id) });
      void queryClient.invalidateQueries({ queryKey: serverKey(server.id) });
    },
  });

  useEffect(() => {
    if (open) return;
    run.reset();
    setResetInvite(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={copy.title}
      description={copy.description}
      confirmLabel={copy.confirm}
      destructive={action === "kick" || action === "transfer"}
      pending={run.isPending}
      error={run.error}
      onConfirm={() => run.mutate()}
    >
      {action === "kick" && (
        <div className="flex items-start gap-2.5">
          <Checkbox
            id={checkboxId}
            checked={resetInvite}
            onCheckedChange={(checked) => setResetInvite(checked === true)}
            className="mt-0.5"
          />
          <Label htmlFor={checkboxId} className="block leading-snug font-normal">
            Also reset the invite code
            <span className="block text-muted-foreground">Otherwise they can rejoin with the current one.</span>
          </Label>
        </div>
      )}
    </ConfirmDialog>
  );
}
