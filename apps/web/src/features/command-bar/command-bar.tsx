import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import { CornerDownLeft, Hash, Search } from "lucide-react";
import { isSearchable } from "@repo/shared";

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
import { ServerIcon } from "@/features/servers/server-icon";
import { serverKey, useConversations, useServers } from "@/lib/queries";
import { HighlightedText } from "@/features/search/highlighted-text";
import { useOpenMessage } from "@/features/thread/use-open-message";
import { useStartConversation } from "@/features/conversations/use-start-conversation";
import { shortStamp } from "@/lib/time";
import { usePresenceStore } from "@/state/live";

function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/** Messages shown here; the rest are on the search page. */
const MESSAGE_PREVIEWS = 4;

export function CommandBar({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate();
  const conversations = useConversations();
  const presence = usePresenceStore((state) => state.byUser);
  const servers = useServers();
  const serverDetails = useQueries({
    queries: (servers.data ?? []).map((server) => ({
      queryKey: serverKey(server.id),
      queryFn: () => api.server(server.id),
      enabled: open,
      staleTime: 60_000,
    })),
  });

  const [query, setQuery] = useState("");
  const term = query.trim().replace(/^@/, "");
  const debounced = useDebounced(term, 200);

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const people = useQuery({
    queryKey: ["user-search", debounced],
    queryFn: ({ signal }) => api.searchUsers(debounced, signal),
    enabled: open && debounced.length > 0 && !debounced.startsWith("#"),
    staleTime: 30_000,
  });

  const messageQuery = useDebounced(query.trim(), 200);
  const messagesEnabled = messageQuery.length > 1 && isSearchable(messageQuery);
  const messages = useQuery({
    queryKey: ["search-preview", messageQuery],
    queryFn: ({ signal }) => api.search(messageQuery, undefined, signal),
    enabled: open && messagesEnabled,
    placeholderData: keepPreviousData,
  });
  const matchingMessages = (messagesEnabled && term && messages.data?.items.slice(0, MESSAGE_PREVIEWS)) || [];
  const openMessage = useOpenMessage();

  const startConversation = useStartConversation(() => onOpenChange(false));

  const matchingConversations = useMemo(() => {
    const list = conversations.data ?? [];
    if (!term) return list.slice(0, 8);
    const needle = term.toLowerCase();
    if (needle.startsWith("#")) return [];
    return list.filter(
      (c) =>
        c.participant.displayName.toLowerCase().includes(needle) ||
        c.participant.username.toLowerCase().includes(needle)
    );
  }, [conversations.data, term]);

  const needle = term.toLowerCase();

  const matchingServers = useMemo(
    () => (needle ? (servers.data ?? []).filter((s) => s.name.toLowerCase().includes(needle)).slice(0, 5) : []),
    [servers.data, needle]
  );

  const matchingChannels = useMemo(() => {
    if (!needle) return [];
    const channelNeedle = needle.replace(/^#/, "");
    return serverDetails
      .flatMap((query) =>
        (query.data?.channels ?? []).map((channel) => ({ channel, server: query.data! }))
      )
      .filter(({ channel }) => channel.name.toLowerCase().includes(channelNeedle))
      .slice(0, 8);
  }, [serverDetails, needle]);

  function go(path: string) {
    onOpenChange(false);
    navigate(path);
  }

  // People you already talk to appear under "Conversations"; don't list them twice.
  const existingPartnerIds = new Set((conversations.data ?? []).map((c) => c.participant.id));
  const newPeople = (people.data ?? []).filter((person) => !existingPartnerIds.has(person.id));
  const searching = !term.startsWith("#") && (debounced !== term || people.isFetching);

  function openConversation(id: string) {
    onOpenChange(false);
    navigate(`/c/${id}`);
  }

  const error = startConversation.error instanceof ApiError ? startConversation.error.message : null;

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Search RelayX"
      description="Find messages, jump to a conversation, channel or server, or find someone by username."
      className="sm:max-w-lg"
    >
      <Command shouldFilter={false} loop>
        <CommandInput
          value={query}
          onValueChange={setQuery}
          placeholder="Search messages, people and channels…"
        />
        <CommandList className="max-h-[min(24rem,60vh)] max-md:max-h-[calc(var(--app-height,100dvh)-6rem)]">
          {!searching &&
            matchingConversations.length === 0 &&
            newPeople.length === 0 &&
            matchingChannels.length === 0 &&
            matchingServers.length === 0 &&
            matchingMessages.length === 0 &&
            !(messagesEnabled && messages.isFetching) && (
            <CommandEmpty>
              {term ? (
                <>Nothing matches “{term}”.</>
              ) : (
                <>Type a message, name, @username or #channel.</>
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

          {matchingChannels.length > 0 && (
            <CommandGroup heading="Channels">
              {matchingChannels.map(({ channel, server }) => (
                <CommandItem
                  key={channel.id}
                  value={`channel-${channel.id}`}
                  onSelect={() => go(`/s/${server.id}/${channel.id}`)}
                  className="gap-3 py-2"
                >
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted">
                    <Hash className="size-4 text-muted-foreground" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{channel.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{server.name}</span>
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}

          {matchingServers.length > 0 && (
            <CommandGroup heading="Servers">
              {matchingServers.map((server) => (
                <CommandItem
                  key={server.id}
                  value={`server-${server.id}`}
                  onSelect={() => go(`/s/${server.id}`)}
                  className="gap-3 py-2"
                >
                  <ServerIcon server={server} className="size-8 rounded-lg text-xs" />
                  <span className="min-w-0 flex-1 truncate">{server.name}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}

          {matchingMessages.length > 0 && (
            <CommandGroup heading="Messages">
              {matchingMessages.map(({ message, sender, room }) => (
                <CommandItem
                  key={message.id}
                  value={`message-${message.id}`}
                  onSelect={() => {
                    onOpenChange(false);
                    void openMessage(room, message);
                  }}
                  className="gap-3 py-2"
                >
                  <UserAvatar user={sender} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">
                      <HighlightedText text={message.content} query={messageQuery} />
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {sender.displayName} · {room.type === "CHANNEL" ? `#${room.name}` : "Direct message"} ·{" "}
                      {shortStamp(message.createdAt)}
                    </span>
                  </span>
                </CommandItem>
              ))}
              <CommandItem
                value="all-messages"
                onSelect={() => go(`/search?q=${encodeURIComponent(query.trim())}`)}
                className="gap-3 py-2 text-muted-foreground"
              >
                <span className="grid size-8 shrink-0 place-items-center">
                  <Search className="size-4" />
                </span>
                See all messages for “{query.trim()}”
              </CommandItem>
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
