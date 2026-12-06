import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Hash, Link2, Sparkles } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FormField } from "@/features/auth/form-field";
import { api, ApiError, type ServerDetail } from "@/lib/api";
import { membersKey, messagesKey, serverKey, serversKey } from "@/lib/queries";
import { joinRoom, leaveRoom } from "@/realtime/sync";

function errorMessage(error: unknown): string | null {
  if (!error) return null;
  if (error instanceof ApiError) {
    return Object.values(error.fieldErrors)[0] ?? error.message;
  }
  return "Something went wrong.";
}

// ---------------------------------------------------------------------------
// Create or join a server
// ---------------------------------------------------------------------------

export function AddServerDialog({
  open,
  onOpenChange,
  initialTab = "create",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTab?: "create" | "join";
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"create" | "join">(initialTab);
  const [name, setName] = useState("");
  const [inviteCode, setInviteCode] = useState("");

  const create = useMutation({
    mutationFn: () => api.createServer({ name: name.trim() }),
    onSuccess: async (server) => {
      queryClient.setQueryData(serverKey(server.id), server);
      await queryClient.invalidateQueries({ queryKey: serversKey });
      server.channels.forEach((c) => joinRoom({ type: "CHANNEL", id: c.id }));
      onOpenChange(false);
      navigate(`/s/${server.id}`);
    },
  });

  const join = useMutation({
    mutationFn: () => api.joinServer(inviteCode.trim()),
    onSuccess: async ({ server }) => {
      await queryClient.invalidateQueries({ queryKey: serversKey });
      const detail = await queryClient.fetchQuery({
        queryKey: serverKey(server.id),
        queryFn: () => api.server(server.id),
      });
      detail.channels.forEach((c) => joinRoom({ type: "CHANNEL", id: c.id }));
      onOpenChange(false);
      navigate(`/s/${server.id}`);
    },
  });

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      return;
    }
    setName("");
    setInviteCode("");
    create.reset();
    join.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const nameValid = name.trim().length >= 2 && name.trim().length <= 64;
  const codeValid = inviteCode.trim().length === 8;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg">Add a Server</DialogTitle>
          <DialogDescription>Start a space for your people, or join one with an invite code.</DialogDescription>
        </DialogHeader>

        <Tabs value={tab} onValueChange={(value) => setTab(value as typeof tab)}>
          <TabsList className="w-full">
            <TabsTrigger value="create">
              <Sparkles />
              Create
            </TabsTrigger>
            <TabsTrigger value="join">
              <Link2 />
              Join
            </TabsTrigger>
          </TabsList>

          <TabsContent value="create">
            <form
              className="mt-3 grid gap-4"
              onSubmit={(event: FormEvent) => {
                event.preventDefault();
                if (nameValid) create.mutate();
              }}
            >
              {create.error && (
                <Alert variant="destructive">
                  <AlertDescription>{errorMessage(create.error)}</AlertDescription>
                </Alert>
              )}
              <FormField
                label="Server name"
                autoFocus
                placeholder="Design Club"
                value={name}
                maxLength={64}
                onChange={(e) => setName(e.target.value)}
                hint="You can invite people once it's created. A #general channel is added for you."
              />
              <DialogFooter>
                <Button type="submit" disabled={!nameValid || create.isPending}>
                  {create.isPending && <Spinner />}
                  Create server
                </Button>
              </DialogFooter>
            </form>
          </TabsContent>

          <TabsContent value="join">
            <form
              className="mt-3 grid gap-4"
              onSubmit={(event: FormEvent) => {
                event.preventDefault();
                if (codeValid) join.mutate();
              }}
            >
              {join.error && (
                <Alert variant="destructive">
                  <AlertDescription>{errorMessage(join.error)}</AlertDescription>
                </Alert>
              )}
              <FormField
                label="Invite code"
                autoFocus
                placeholder="K7Q2MX9P"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={8}
                className="h-9 bg-background font-mono tracking-[0.3em] uppercase"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
                hint="8 characters — ask a server owner or admin for one."
              />
              <DialogFooter>
                <Button type="submit" disabled={!codeValid || join.isPending}>
                  {join.isPending && <Spinner />}
                  Join server
                </Button>
              </DialogFooter>
            </form>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Create a channel
// ---------------------------------------------------------------------------

export function CreateChannelDialog({
  serverId,
  open,
  onOpenChange,
}: {
  serverId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [topic, setTopic] = useState("");

  // Preview the normalised name the server will store.
  const slug = name.trim().toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-_]/g, "");

  const create = useMutation({
    mutationFn: () => api.createChannel(serverId, { name: slug, topic: topic.trim() || undefined }),
    onSuccess: (channel) => {
      queryClient.setQueryData<ServerDetail>(serverKey(serverId), (server) =>
        server ? { ...server, channels: [...server.channels, channel] } : server
      );
      joinRoom({ type: "CHANNEL", id: channel.id });
      onOpenChange(false);
      navigate(`/s/${serverId}/${channel.id}`);
    },
  });

  useEffect(() => {
    if (open) return;
    setName("");
    setTopic("");
    create.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg">New Channel</DialogTitle>
          <DialogDescription>Channels are where your server's conversations happen.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (slug) create.mutate();
          }}
        >
          {create.error && (
            <Alert variant="destructive">
              <AlertDescription>{errorMessage(create.error)}</AlertDescription>
            </Alert>
          )}
          <div className="grid gap-2">
            <FormField
              label="Channel name"
              autoFocus
              placeholder="new-channel"
              value={name}
              maxLength={64}
              onChange={(e) => setName(e.target.value)}
            />
            {slug && (
              <p className="flex items-center gap-1 text-[0.8125rem] text-subtle-foreground">
                Will appear as <Hash className="size-3.5" />
                <span className="font-medium text-foreground">{slug}</span>
              </p>
            )}
          </div>
          <FormField
            label="Topic"
            placeholder="What's this channel about?"
            value={topic}
            maxLength={512}
            onChange={(e) => setTopic(e.target.value)}
            hint="Optional."
          />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" className="" disabled={!slug || create.isPending}>
              {create.isPending && <Spinner />}
              Create channel
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Invite people
// ---------------------------------------------------------------------------

export function InviteDialog({
  server,
  open,
  onOpenChange,
}: {
  server: ServerDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy() {
    if (!server.inviteCode) return;
    try {
      await navigator.clipboard.writeText(server.inviteCode);
      setCopied(true);
    } catch {
      /* clipboard unavailable — the code is still visible to copy manually */
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg">Invite people to {server.name}</DialogTitle>
          <DialogDescription>
            Share this code. Anyone with it can join from <b>Add a server → Join</b>.
          </DialogDescription>
        </DialogHeader>

        {server.inviteCode ? (
          <div className="flex items-center gap-2 rounded-2xl bg-muted p-2 pl-4">
            <code className="flex-1 font-mono text-xl font-semibold tracking-[0.3em]">{server.inviteCode}</code>
            <Button onClick={copy} className="" aria-live="polite">
              {copied ? <Check /> : <Copy />}
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Only owners and admins can share invite codes.</p>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Delete confirmations
// ---------------------------------------------------------------------------

function ConfirmDeleteDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  pending,
  error,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  pending: boolean;
  error: unknown;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="sm:max-w-sm">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {Boolean(error) && <p className="text-sm text-destructive">{errorMessage(error)}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button variant="destructive" onClick={onConfirm} disabled={pending}>
            {pending && <Spinner />}
            {confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function DeleteServerDialog({
  server,
  open,
  onOpenChange,
}: {
  server: ServerDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const remove = useMutation({
    mutationFn: () => api.deleteServer(server.id),
    onSuccess: async () => {
      server.channels.forEach((c) => {
        leaveRoom({ type: "CHANNEL", id: c.id });
        queryClient.removeQueries({ queryKey: messagesKey({ type: "CHANNEL", id: c.id }) });
      });
      onOpenChange(false);
      navigate("/", { replace: true });
      queryClient.removeQueries({ queryKey: serverKey(server.id) });
      queryClient.removeQueries({ queryKey: membersKey(server.id) });
      await queryClient.invalidateQueries({ queryKey: serversKey });
    },
  });

  useEffect(() => {
    if (!open) remove.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <ConfirmDeleteDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Delete “${server.name}”?`}
      description="All of its channels and messages will be permanently deleted for everyone. This can't be undone."
      confirmLabel="Delete Server"
      pending={remove.isPending}
      error={remove.error}
      onConfirm={() => remove.mutate()}
    />
  );
}

export function LeaveServerDialog({
  server,
  open,
  onOpenChange,
}: {
  server: ServerDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const leave = useMutation({
    mutationFn: () => api.leaveServer(server.id),
    onSuccess: async () => {
      server.channels.forEach((c) => {
        leaveRoom({ type: "CHANNEL", id: c.id });
        queryClient.removeQueries({ queryKey: messagesKey({ type: "CHANNEL", id: c.id }) });
      });
      onOpenChange(false);
      navigate("/", { replace: true });
      queryClient.removeQueries({ queryKey: serverKey(server.id) });
      queryClient.removeQueries({ queryKey: membersKey(server.id) });
      await queryClient.invalidateQueries({ queryKey: serversKey });
    },
  });

  useEffect(() => {
    if (!open) leave.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <ConfirmDeleteDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Leave “${server.name}”?`}
      description="You'll lose access to its channels. To come back you'll need a new invite."
      confirmLabel="Leave Server"
      pending={leave.isPending}
      error={leave.error}
      onConfirm={() => leave.mutate()}
    />
  );
}

export function DeleteChannelDialog({
  serverId,
  channel,
  active,
  open,
  onOpenChange,
}: {
  serverId: string;
  channel: { id: string; name: string };
  /** Whether this channel is the one currently open. */
  active: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const remove = useMutation({
    mutationFn: () => api.deleteChannel(serverId, channel.id),
    onSuccess: () => {
      leaveRoom({ type: "CHANNEL", id: channel.id });
      onOpenChange(false);
      if (active) navigate(`/s/${serverId}`, { replace: true });
      queryClient.setQueryData<ServerDetail>(serverKey(serverId), (server) =>
        server ? { ...server, channels: server.channels.filter((c) => c.id !== channel.id) } : server
      );
      queryClient.removeQueries({ queryKey: messagesKey({ type: "CHANNEL", id: channel.id }) });
    },
  });

  useEffect(() => {
    if (!open) remove.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <ConfirmDeleteDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Delete #${channel.name}?`}
      description="All messages in this channel will be permanently deleted for everyone. This can't be undone."
      confirmLabel="Delete Channel"
      pending={remove.isPending}
      error={remove.error}
      onConfirm={() => remove.mutate()}
    />
  );
}
