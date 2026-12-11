import { useEffect, useRef, useState } from "react";
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { Search } from "lucide-react";
import { isSearchable } from "@repo/shared";

import { RoomLabel } from "@/components/room-label";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { UserAvatar } from "@/components/user-avatar";
import { MessageLink } from "@/features/thread/message-link";
import { api, type SearchItem } from "@/lib/api";
import { fullTimestamp, shortStamp } from "@/lib/time";
import { useInfiniteScroll } from "@/lib/use-infinite-scroll";
import { cn } from "@/lib/utils";

import { HighlightedText } from "./highlighted-text";

const TYPING_DELAY_MS = 250;

/** `/search?q=…`: every message matching, newest first, across servers and DMs. */
export function SearchView() {
  const [params, setParams] = useSearchParams();
  const query = params.get("q") ?? "";
  const [text, setText] = useState(query);
  const written = useRef(query);

  // The address follows what you type…
  useEffect(() => {
    if (text === written.current) return;
    const timer = setTimeout(() => {
      written.current = text;
      setParams(text ? { q: text } : {}, { replace: true });
    }, TYPING_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text, setParams]);

  // …and the field follows an address change from elsewhere (⌘K, Back).
  useEffect(() => {
    if (query === written.current) return;
    written.current = query;
    setText(query);
  }, [query]);

  const searchable = isSearchable(query);
  const results = useInfiniteQuery({
    queryKey: ["search", query.trim()],
    queryFn: ({ pageParam, signal }) => api.search(query.trim(), pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: searchable,
    placeholderData: keepPreviousData,
  });
  const sentinel = useInfiniteScroll(results);
  const items = searchable ? (results.data?.pages.flatMap((page) => page.items) ?? []) : [];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="shrink-0 border-b border-hairline px-4 py-3 sm:px-8">
        <InputGroup className="mx-auto h-10 max-w-3xl rounded-xl">
          <InputGroupAddon>
            {searchable && results.isFetching && !results.isFetchingNextPage ? <Spinner /> : <Search />}
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            autoFocus
            aria-label="Search messages"
            placeholder="Search messages"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </InputGroup>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl space-y-2 px-4 py-5 sm:px-8">
          {!searchable && <SearchTips onPick={(filter) => setText((current) => `${current.trimEnd()} ${filter}`.trimStart())} />}

          {searchable &&
            results.isPending &&
            Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-24 w-full rounded-2xl" />)}

          {searchable && results.isError && (
            <div className="py-16 text-center">
              <p className="text-muted-foreground">Search isn't available right now.</p>
              <Button variant="secondary" className="mt-3" onClick={() => void results.refetch()}>
                Try again
              </Button>
            </div>
          )}

          {searchable && results.isSuccess && items.length === 0 && (
            <div className="py-16 text-center">
              <p className="font-semibold">No messages found</p>
              <p className="mt-1 text-sm text-muted-foreground">Try fewer words, or just the start of one.</p>
            </div>
          )}

          <div className={cn("space-y-2 transition-opacity", results.isPlaceholderData && "opacity-60")}>
            {items.map((item) => (
              <ResultCard key={item.message.id} item={item} query={query} />
            ))}
          </div>

          <div ref={sentinel} aria-hidden="true" />
          {results.isFetchingNextPage && (
            <div className="flex justify-center py-3">
              <Spinner className="text-subtle-foreground" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const FILTERS = [
  { filter: "from:", example: "from:maya_chen", meaning: "Messages from one person, or from:me" },
  { filter: "in:", example: "in:launch", meaning: "One channel, or your messages with a person" },
];

function SearchTips({ onPick }: { onPick: (filter: string) => void }) {
  return (
    <div className="py-12 text-center">
      <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-foreground/[0.05] text-muted-foreground">
        <Search className="size-5" />
      </span>
      <p className="mt-4 font-semibold">Search your messages</p>
      <p className="mt-1 text-sm text-muted-foreground">Across every channel and direct message you can see.</p>
      <ul className="mx-auto mt-6 max-w-md space-y-1 text-left">
        {FILTERS.map(({ filter, example, meaning }) => (
          <li key={filter}>
            <button
              type="button"
              onClick={() => onPick(filter)}
              className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-3 py-2.5 text-left text-sm outline-none transition-colors hover:bg-row-hover focus-visible:ring-2 focus-visible:ring-ring/30"
            >
              <code className="rounded-md bg-pill px-1.5 py-0.5 font-mono text-[0.8125rem]">{example}</code>
              <span className="text-muted-foreground">{meaning}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ResultCard({ item, query }: { item: SearchItem; query: string }) {
  return (
    <MessageLink
      room={item.room}
      message={item.message}
      className="block rounded-2xl bg-row-active p-4 shadow-[0_1px_2px_rgb(0_0_0/0.05)] ring-1 ring-border outline-none transition-shadow hover:shadow-[0_4px_16px_rgb(0_0_0/0.07)] focus-visible:ring-2 focus-visible:ring-ring/30"
    >
      <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
        <RoomLabel room={item.room} />
        {item.message.threadRootId && <span className="shrink-0">· in a thread</span>}
        <time
          dateTime={item.message.createdAt}
          title={fullTimestamp(item.message.createdAt)}
          className="ml-auto shrink-0 tabular-nums"
        >
          {shortStamp(item.message.createdAt)}
        </time>
      </div>
      <div className="mt-3 flex gap-3">
        <UserAvatar user={item.sender} size="md" />
        <div className="min-w-0 flex-1">
          <p className="text-[0.875rem] font-semibold">{item.sender.displayName}</p>
          <p className="mt-0.5 line-clamp-3 text-[0.9375rem] leading-snug break-words">
            <HighlightedText text={item.message.content} query={query} />
          </p>
        </div>
      </div>
    </MessageLink>
  );
}
