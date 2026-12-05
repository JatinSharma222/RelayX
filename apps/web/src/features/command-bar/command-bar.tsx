import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CornerDownLeft } from "lucide-react";

import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Spinner } from "@/components/ui/spinner";
import { UserAvatar } from "@/components/user-avatar";
import { api, ApiError } from "@/lib/api";
import { conversationsKey, useConversations } from "@/lib/queries";
import { joinRoom } from "@/realtime/sync";
import { usePresenceStore } from "@/state/live";

function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export function CommandBar({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const conversations = useConversations();
  const presence = usePresenceStore((state) => state.byUser);

  const [query, setQuery] = useState("");
  const term = query.trim().replace(/^@/, "");
  const debounced = useDebounced(term, 200);

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const people = useQuery({
    queryKey: ["user-search", debounced],
    queryFn: ({ signal }) => api.searchUsers(debounced, signal),
    enabled: open && debounced.length > 0,
    staleTime: 30_000,
  });

  const startConversation = useMutation({
    mutationFn: (userId: string) => api.createConversation(userId),
    onSuccess: async (conversation) => {
      await queryClient.invalidateQueries({ queryKey: conversationsKey });
      joinRoom({ type: "CONVERSATION", id: conversation.id });
      onOpenChange(false);
      navigate(`/c/${conversation.id}`);
    },
  });

  const matchingConversations = useMemo(() => {
    const list = conversations.data ?? [];
    if (!term) return list.slice(0, 8);
    const needle = term.toLowerCase();
    return list.filter(
      (c) =>
        c.participant.displayName.toLowerCase().includes(needle) ||
        c.participant.username.toLowerCase().includes(needle)
    );
  }, [conversations.data, term]);

  // People you already talk to appear under "Conversations"; don't list them twice.
  const existingPartnerIds = new Set((conversations.data ?? []).map((c) => c.participant.id));
  const newPeople = (people.data ?? []).filter((person) => !existingPartnerIds.has(person.id));
  const searching = debounced !== term || people.isFetching;

  function openConversation(id: string) {
    onOpenChange(false);
    navigate(`/c/${id}`);
  }

  const error = startConversation.error instanceof ApiError ? startConversation.error.message : null;

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Find or start a conversation"
      description="Search your conversations, or find someone by username."
      className="sm:max-w-lg"
    >
      <Command shouldFilter={false} loop>
        <CommandInput
          value={query}
          onValueChange={setQuery}
          placeholder="Search people and conversations…"
        />
        <CommandList className="max-h-[min(24rem,60vh)]">
          {!searching && matchingConversations.length === 0 && newPeople.length === 0 && (
            <CommandEmpty>
              {term ? (
                <>No one matches “{term}”.</>
              ) : (
                <>Type a name or @username to find someone.</>
              )}
            </CommandEmpty>
          )}

          {matchingConversations.length > 0 && (
            <CommandGroup heading={term ? "Conversations" : "Recent"}>
              {matchingConversations.map((c) => (
                <CommandItem
                  key={c.id}
                  value={`conversation-${c.id}`}
                  onSelect={() => openConversation(c.id)}
                  className="gap-3 py-2"
                >
                  <UserAvatar
                    user={c.participant}
                    size="sm"
                    presence={presence[c.participant.id]?.status}
                    presenceRingClassName="ring-popover"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{c.participant.displayName}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      @{c.participant.username}
                    </span>
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}

          {term && (newPeople.length > 0 || searching) && (
            <CommandGroup heading="Start a new conversation">
              {searching && newPeople.length === 0 && (
                <div className="flex items-center gap-2 px-2 py-3 text-sm text-muted-foreground">
                  <Spinner /> Searching…
                </div>
              )}
              {newPeople.map((person) => {
                const pending = startConversation.isPending && startConversation.variables === person.id;
                return (
                  <CommandItem
                    key={person.id}
                    value={`person-${person.id}`}
                    onSelect={() => startConversation.mutate(person.id)}
                    disabled={startConversation.isPending}
                    className="gap-3 py-2"
                  >
                    <UserAvatar user={person} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{person.displayName}</span>
                      <span className="block truncate text-xs text-muted-foreground">@{person.username}</span>
                    </span>
                    {pending ? (
                      <Spinner />
                    ) : (
                      <span className="flex items-center gap-1 text-xs text-subtle-foreground">
                        Message <CornerDownLeft className="size-3" />
                      </span>
                    )}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          )}

          {people.isError && (
            <p className="px-3 py-2 text-sm text-destructive">Search isn't available right now.</p>
          )}
          {error && <p className="px-3 py-2 text-sm text-destructive">{error}</p>}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
