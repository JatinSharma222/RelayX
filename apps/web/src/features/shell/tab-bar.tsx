import type { ReactNode } from "react";
import { Link } from "react-router";
import { AtSign, MessageCircle, MessagesSquare, Sunrise } from "lucide-react";

import { cn } from "@/lib/utils";
import { useTotalMentions } from "@/state/island";
import { useUnreadDigest } from "@/state/unread-digest";

export type Tab = "chats" | "catch-up" | "threads" | "mentions";

/** Phones only: the four top-level screens. Hidden while a room is open. */
export function TabBar({ active, className }: { active: Tab | undefined; className?: string }) {
  const unread = useUnreadDigest().messages;
  const mentions = useTotalMentions();

  return (
    <nav
      aria-label="Main"
      className={cn("flex shrink-0 border-t border-hairline pb-safe-bottom md:hidden", className)}
    >
      <TabLink to="/" label="Chats" active={active === "chats"} count={unread}>
        <MessageCircle />
      </TabLink>
      <TabLink to="/catch-up" label="Catch up" active={active === "catch-up"}>
        <Sunrise />
      </TabLink>
      <TabLink to="/threads" label="Threads" active={active === "threads"}>
        <MessagesSquare />
      </TabLink>
      <TabLink to="/mentions" label="Mentions" active={active === "mentions"} count={mentions} strong>
        <AtSign />
      </TabLink>
    </nav>
  );
}

function TabLink({
  to,
  label,
  active,
  count = 0,
  strong = false,
  children,
}: {
  to: string;
  label: string;
  active: boolean;
  count?: number;
  strong?: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      to={to}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[0.6875rem] font-medium outline-none transition-colors [&_svg]:size-6",
        "focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:ring-inset",
        active ? "text-foreground" : "text-subtle-foreground"
      )}
    >
      <span className="relative">
        {children}
        {count > 0 && (
          <span
            className={cn(
              "absolute -top-1 left-4 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[0.625rem] leading-none font-semibold tabular-nums",
              strong ? "bg-destructive text-white" : "bg-primary text-primary-foreground"
            )}
          >
            {count > 99 ? "99+" : count}
            <span className="sr-only"> unread, </span>
          </span>
        )}
      </span>
      {label}
    </Link>
  );
}
