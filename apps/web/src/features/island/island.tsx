import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useNavigate } from "react-router";
import { AlertCircle, ArrowRight, ArrowUp, Check, CloudOff, LogIn, Moon, RefreshCw, Reply, Trash2, Undo2, X } from "lucide-react";

import { Spinner } from "@/components/ui/spinner";
import { UserAvatar } from "@/components/user-avatar";
import { cn } from "@/lib/utils";
import { relay } from "@/realtime/relay-client";
import { useCurrentUser } from "@/features/auth/session";
import type { Room } from "@/lib/queries";
import { endFocus, retryAllFailed, runUndo, sendMessageWithUndo, startFocus } from "@/realtime/sync";
import { useFocusRemaining, useFocusStore, type FocusSummary } from "@/state/focus";
import { useIslandStore, type FlashActivity, type IncomingActivity, type UndoActivity } from "@/state/island";
import { nextUnreadPath, useUnreadDigest } from "@/state/unread-digest";
import { useConnection, useOutboxStore } from "@/state/live";

/**
 * The Island: one non-modal place for live state *outside* the thread you're
 * reading — connection health, messages that didn't send, and activity in
 * other conversations. Exactly one activity is shown, chosen by priority.
 */

const INCOMING_MS = 5_000;
const FOCUS_SUMMARY_MS = 15_000;
/** Matches the delay before an undoable delete is sent. */
const UNDO_MS = 5_000;
const RESTORED_MS = 2_500;
const RATE_LIMITED_MS = 3_000;
const KICKED_MS = 10_000;
/** Don't flash "Reconnecting" for blips shorter than this. */
const CONNECTION_GRACE_MS = 1_200;
/** After this many failed attempts we call it "offline". */
const OFFLINE_AFTER_ATTEMPTS = 3;

type Activity =
  | { kind: "rest"; connected: boolean }
  | { kind: "session" }
  | { kind: "offline"; queued: number }
  | { kind: "reconnecting"; queued: number }
  | { kind: "failed"; count: number }
  | { kind: "undo"; undo: UndoActivity }
  | { kind: "incoming"; activity: IncomingActivity }
  | { kind: "flash"; flash: FlashActivity }
  | { kind: "focus-summary"; summary: FocusSummary };

function useDelayedTrue(value: boolean, delay: number): boolean {
  const [delayed, setDelayed] = useState(false);
  useEffect(() => {
    if (!value) {
      setDelayed(false);
      return;
    }
    const timer = setTimeout(() => setDelayed(true), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return delayed;
}

function useActivity(): Activity {
  const connection = useConnection();
  const incoming = useIslandStore((s) => s.incoming);
  const flash = useIslandStore((s) => s.flash);
  const undo = useIslandStore((s) => s.undo);
  const focusSummary = useFocusStore((s) => s.summary);
  const outbox = useOutboxStore((s) => s.items);

  const items = Object.values(outbox);
  const failed = items.filter((i) => i.status === "failed").length;
  const queued = items.filter((i) => i.status !== "failed").length;

  const disconnected = connection.status === "reconnecting" || connection.status === "connecting";
  const showDisconnected = useDelayedTrue(disconnected, CONNECTION_GRACE_MS);

  if (connection.status === "unauthorized") return { kind: "session" };
  if (connection.status === "offline" || (disconnected && connection.attempt > OFFLINE_AFTER_ATTEMPTS)) {
    return { kind: "offline", queued };
  }
  if (disconnected && showDisconnected) return { kind: "reconnecting", queued };
  if (failed > 0) return { kind: "failed", count: failed };
  if (undo) return { kind: "undo", undo };
  if (flash?.kind === "restored") return { kind: "flash", flash };
  if (incoming) return { kind: "incoming", activity: incoming };
  if (flash) return { kind: "flash", flash };
  if (focusSummary) return { kind: "focus-summary", summary: focusSummary };
  return { kind: "rest", connected: connection.status === "open" };
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** Text mirrored into the live region (the Island is never the only source). */
function describe(activity: Activity): string {
  switch (activity.kind) {
    case "rest":
      return "";
    case "session":
      return "Your session has expired. Sign in again.";
    case "offline":
      return activity.queued
        ? `You're offline. ${plural(activity.queued, "message")} will send when you reconnect.`
        : "You're offline.";
    case "reconnecting":
      return "Connection lost. Reconnecting.";
    case "failed":
      return `${plural(activity.count, "message")} didn't send.`;
    case "focus-summary":
      return `Focus ended. ${plural(activity.summary.messages, "message")} arrived in ${plural(activity.summary.rooms, "room")}.`;
    case "undo":
      return `${activity.undo.label}. Undo is available for a few seconds.`;
    case "incoming":
      return `New message from ${activity.activity.senderName}: ${activity.activity.preview}`;
    case "flash":
      if (activity.flash.kind === "notice") return `${activity.flash.text}.`;
      if (activity.flash.kind === "kicked") return `You were removed from ${activity.flash.serverName}.`;
      return activity.flash.kind === "restored"
        ? activity.flash.sent
          ? `Back online. Sent ${plural(activity.flash.sent, "message")}.`
          : "Back online."
        : "You're sending messages too quickly. Wait a moment.";
  }
}

/**
 * Horizontal centre of `anchor` (the content panel), tracked as it resizes;
 * falls back to the viewport centre when the anchor is hidden (mobile lists).
 */
function useAnchorCenter(anchor: RefObject<HTMLElement | null>): number | null {
  const [center, setCenter] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = anchor.current;
    const measure = () => {
      const rect = el?.getBoundingClientRect();
      setCenter(rect && rect.width > 0 ? rect.left + rect.width / 2 : null);
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (el) observer.observe(el);
    observer.observe(document.documentElement);
    return () => observer.disconnect();
  }, [anchor]);

  return center;
}

export function Island({ anchorRef }: { anchorRef: RefObject<HTMLElement | null> }) {
  const activity = useActivity();
  const center = useAnchorCenter(anchorRef);
  const digest = useUnreadDigest();
  const focusing = useFocusStore((s) => s.session !== null);
  const navigate = useNavigate();
  const clearIncoming = useIslandStore((s) => s.clearIncoming);
  const clearFlash = useIslandStore((s) => s.clearFlash);
  const clearUndo = useIslandStore((s) => s.clearUndo);

  const [paused, setPaused] = useState(false);
  const [hoverRest, setHoverRest] = useState(false);
  // Quick reply: frozen to the message you chose, so a newer arrival can't redirect it.
  const [replyTarget, setReplyTarget] = useState<IncomingActivity | null>(null);
  const replying =
    replyTarget !== null && (activity.kind === "rest" || activity.kind === "incoming" || activity.kind === "flash");

  // Auto-dismiss transient activities; hovering or focusing pauses the timer.
  const transientKey =
    activity.kind === "incoming"
      ? `incoming-${activity.activity.version}`
      : activity.kind === "flash"
        ? `flash-${activity.flash.version}`
        : activity.kind === "undo"
          ? `undo-${activity.undo.version}`
          : activity.kind === "focus-summary"
            ? `focus-${activity.summary.version}`
            : null;

  useEffect(() => {
    if (!transientKey || paused || replying) return;
    const duration =
      activity.kind === "focus-summary"
        ? FOCUS_SUMMARY_MS
        : activity.kind === "undo"
        ? UNDO_MS
        : activity.kind === "incoming"
        ? INCOMING_MS
        : activity.kind === "flash" && activity.flash.kind === "restored"
          ? RESTORED_MS
          : activity.kind === "flash" && activity.flash.kind === "kicked"
            ? KICKED_MS
            : RATE_LIMITED_MS;
    const timer = setTimeout(() => {
      if (activity.kind === "incoming") clearIncoming();
      else if (activity.kind === "undo") clearUndo(activity.undo.token);
      else if (activity.kind === "focus-summary") useFocusStore.getState().clearSummary();
      else clearFlash();
    }, duration);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transientKey, paused]);

  const dismissible = activity.kind === "incoming" || activity.kind === "flash" || activity.kind === "focus-summary";

  function dismiss() {
    if (activity.kind === "incoming") clearIncoming();
    if (activity.kind === "flash") clearFlash();
    if (activity.kind === "focus-summary") useFocusStore.getState().clearSummary();
  }

  const description = describe(activity);
  const urgent = activity.kind === "offline" || activity.kind === "session";
  const resting = activity.kind === "rest" && !replying;

  return (
    <>
      <div className="sr-only" role="status" aria-live="polite">
        {!urgent ? description : ""}
      </div>
      <div className="sr-only" role="alert" aria-live="assertive">
        {urgent ? description : ""}
      </div>

      <div
        // Phones: just below the header, and only when there's something to say (the tabs show unread counts).
        className={cn(
          "pointer-events-none fixed top-[calc(env(safe-area-inset-top,0px)+var(--rx-pane-header-h)+0.5rem)] left-1/2 z-40 flex -translate-x-1/2 justify-center md:top-[calc((var(--rx-topbar-h)-2rem)/2)]",
          resting && "max-md:hidden"
        )}
        style={center !== null ? { left: center } : undefined}
      >
        <Morph
          className={cn(
            "pointer-events-auto bg-island text-island-foreground",
            replying ? "rounded-[1.625rem]" : "rounded-full",
            resting ? "opacity-90 shadow-sm" : "shadow-[0_10px_30px_rgb(0_0_0/0.22),0_1px_3px_rgb(0_0_0/0.18)]"
          )}
          onMouseEnter={() => {
            setPaused(true);
            setHoverRest(true);
          }}
          onMouseLeave={() => {
            setPaused(false);
            setHoverRest(false);
          }}
          onFocusCapture={() => setPaused(true)}
          onBlurCapture={() => setPaused(false)}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            if (replying) setReplyTarget(null);
            else if (dismissible) dismiss();
          }}
          contentKey={
            replying
              ? `reply-${replyTarget.roomKey}`
              : activity.kind === "rest"
              ? focusing
                ? "rest-focus"
                : digest.messages > 0
                ? "rest-digest" // stays mounted on hover so clicks land
                : `rest-${hoverRest}`
              : (transientKey ?? activity.kind)
          }
        >
          {replying && (
            <QuickReply
              target={replyTarget}
              onClose={() => setReplyTarget(null)}
              onSent={() => {
                setReplyTarget(null);
                clearIncoming();
              }}
            />
          )}

          {!replying && activity.kind === "rest" && <Rest connected={activity.connected} expanded={hoverRest} />}

          {activity.kind === "session" && (
            <Row icon={<LogIn className="size-4 text-island-muted" />}>
              <span>Session expired</span>
              <IslandAction onClick={() => navigate("/signin?expired=1")}>Sign in</IslandAction>
            </Row>
          )}

          {activity.kind === "offline" && (
            <Row icon={<CloudOff className="size-4 text-island-muted" />}>
              <span>
                Offline
                {activity.queued > 0 && (
                  <span className="text-island-muted"> · {activity.queued} queued</span>
                )}
              </span>
              <IslandAction onClick={() => relay.retryNow()}>Retry</IslandAction>
            </Row>
          )}

          {activity.kind === "reconnecting" && (
            <Row icon={<Spinner className="size-4 text-island-muted" />}>
              <span>
                Reconnecting
                {activity.queued > 0 && (
                  <span className="text-island-muted"> · {activity.queued} queued</span>
                )}
              </span>
              <IslandAction onClick={() => relay.retryNow()}>Retry now</IslandAction>
            </Row>
          )}

          {activity.kind === "failed" && (
            <Row icon={<AlertCircle className="size-4 text-status-dnd" />}>
              <span>{activity.count === 1 ? "1 message didn't send" : `${activity.count} messages didn't send`}</span>
              <IslandAction onClick={retryAllFailed}>
                <RefreshCw className="size-3.5" />
                Retry
              </IslandAction>
            </Row>
          )}

          {activity.kind === "focus-summary" && (
            <Row icon={<Moon className="size-4 text-island-muted" />}>
              <span>
                Focus ended
                <span className="text-island-muted">
                  {" "}
                  · {plural(activity.summary.messages, "message")} in {plural(activity.summary.rooms, "room")}
                </span>
              </span>
              <IslandAction
                onClick={() => {
                  useFocusStore.getState().clearSummary();
                  const path = nextUnreadPath(useIslandStore.getState());
                  if (path) navigate(path);
                }}
              >
                Show
              </IslandAction>
            </Row>
          )}

          {activity.kind === "undo" && (
            <Row
              icon={
                activity.undo.kind === "deleted" ? (
                  <Trash2 className="size-4 text-island-muted" />
                ) : (
                  <Check className="size-4 text-island-muted" />
                )
              }
            >
              <span className="max-w-56 truncate">{activity.undo.label}</span>
              <IslandAction onClick={() => runUndo(activity.undo.token)}>
                <Undo2 className="size-3.5" />
                Undo
              </IslandAction>
            </Row>
          )}

          {!replying && activity.kind === "incoming" && (
            <IncomingCard
              onReply={() => setReplyTarget(activity.activity)}
              activity={activity.activity}
              onOpen={() => {
                clearIncoming();
                navigate(activity.activity.path);
              }}
              onDismiss={clearIncoming}
            />
          )}

          {!replying && activity.kind === "flash" && (
            <Row
              icon={
                <span
                  className={cn(
                    "size-2 rounded-full",
                    activity.flash.kind === "restored" ? "bg-status-online" : "bg-status-idle"
                  )}
                />
              }
            >
              <span>
                {activity.flash.kind === "restored" ? (
                  <>
                    Back online
                    {activity.flash.sent > 0 && (
                      <span className="text-island-muted"> · sent {activity.flash.sent}</span>
                    )}
                  </>
                ) : activity.flash.kind === "notice" ? (
                  activity.flash.text
                ) : activity.flash.kind === "kicked" ? (
                  <>
                    You were removed from <span className="font-medium">{activity.flash.serverName}</span>
                  </>
                ) : (
                  "Slow down a moment"
                )}
              </span>
            </Row>
          )}
        </Morph>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

/** Animates its own size to fit the current content; content cross-fades. */
function Morph({
  children,
  className,
  contentKey,
  ...handlers
}: {
  children: ReactNode;
  className?: string;
  contentKey: string;
} & Pick<
  React.HTMLAttributes<HTMLDivElement>,
  "onMouseEnter" | "onMouseLeave" | "onFocusCapture" | "onBlurCapture" | "onKeyDown"
>) {
  const innerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);

  useLayoutEffect(() => {
    const inner = innerRef.current;
    if (!inner) return;
    const measure = () => setSize({ width: inner.offsetWidth, height: inner.offsetHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(inner);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      className={cn(
        "overflow-hidden transition-[width,height,box-shadow,opacity] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none",
        className
      )}
      style={size ? { width: size.width, height: size.height } : undefined}
      {...handlers}
    >
      <div ref={innerRef} className="w-max">
        <div
          key={contentKey}
          className="animate-in fade-in duration-200 delay-75 fill-mode-backwards motion-reduce:delay-0"
        >
          {children}
        </div>
      </div>
    </div>
  );
}

function Rest({ connected, expanded }: { connected: boolean; expanded: boolean }) {
  const digest = useUnreadDigest();
  const navigate = useNavigate();
  const focus = useFocusStore((s) => s.session);
  const remaining = useFocusRemaining(focus?.until);

  // Focus mode: a quiet countdown, how much has piled up, and a way out.
  if (focus) {
    return (
      <div className="flex h-8 items-center gap-2 pr-1 pl-3 text-xs">
        <Moon className="size-3.5 text-island-muted" />
        <span className="font-medium">Focus</span>
        <span className="text-island-muted tabular-nums">{remaining}</span>
        {focus.messages > 0 && (
          <span className="rounded-full bg-island-foreground/15 px-1.5 py-px text-[length:max(0.6875rem,10px)] tabular-nums">
            +{focus.messages}
          </span>
        )}
        <button
          type="button"
          onClick={endFocus}
          className={cn(
            "h-6 overflow-hidden rounded-full bg-island-foreground/12 text-[length:max(0.6875rem,10px)] font-medium outline-none transition-all hover:bg-island-foreground/20 focus-visible:ring-2 focus-visible:ring-island-muted",
            expanded ? "w-11 opacity-100" : "w-0 opacity-0 focus-visible:w-11 focus-visible:opacity-100"
          )}
        >
          End
        </button>
      </div>
    );
  }

  // Something to catch up on: say how much, and jump to it on click.
  if (digest.messages > 0) {
    return (
      <button
        type="button"
        onClick={() => {
          const path = nextUnreadPath(useIslandStore.getState());
          if (path) navigate(path);
        }}
        aria-label={`${plural(digest.messages, "unread message")}${digest.mentions ? `, ${plural(digest.mentions, "mention")}` : ""}. Open the next one.`}
        className="flex h-8 items-center gap-2 rounded-full px-3 text-xs outline-none focus-visible:ring-2 focus-visible:ring-island-muted"
      >
        <span className={cn("size-1.5 rounded-full", connected ? "bg-status-online" : "bg-status-offline")} />
        <span className="font-medium tabular-nums">{digest.messages > 99 ? "99+" : digest.messages} unread</span>
        {digest.mentions > 0 && (
          <span className="flex items-center gap-0.5 rounded-full bg-island-foreground px-1.5 py-px text-[length:max(0.6875rem,10px)] font-semibold text-island tabular-nums">
            @{digest.mentions}
          </span>
        )}
        <ArrowRight className={cn("size-3.5 text-island-muted transition-all", expanded ? "w-3.5 opacity-100" : "w-0 opacity-0")} />
      </button>
    );
  }

  return (
    <div className="flex h-7 items-center gap-2 px-3 text-xs">
      <span
        className={cn(
          "size-1.5 rounded-full transition-colors",
          connected ? "bg-status-online" : "bg-status-offline"
        )}
      />
      {expanded ? (
        <>
          <span className="text-island-muted">{connected ? "Connected" : "Connecting…"}</span>
          <button
            type="button"
            onClick={() => startFocus("30m")}
            className="-mr-2 flex h-5 items-center gap-1 rounded-full bg-island-foreground/12 px-2 text-[length:max(0.6875rem,10px)] font-medium outline-none hover:bg-island-foreground/20 focus-visible:ring-2 focus-visible:ring-island-muted"
          >
            <Moon className="size-3" />
            Focus 30m
          </button>
        </>
      ) : (
        <span className="h-1 w-6 rounded-full bg-island-foreground/15" aria-hidden="true" />
      )}
    </div>
  );
}

function Row({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-10 max-w-[calc(100vw-1rem)] items-center gap-2.5 pr-1.5 pl-4 text-sm touch:h-12 [&>svg]:shrink-0">
      {icon}
      <div className="flex min-w-0 items-center gap-3 whitespace-nowrap [&>span]:truncate">{children}</div>
    </div>
  );
}

function IslandAction({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="flex h-7 shrink-0 items-center gap-1.5 rounded-full bg-island-foreground/12 px-3 touch:h-9 text-xs font-medium outline-none transition-colors hover:bg-island-foreground/20 focus-visible:ring-2 focus-visible:ring-island-muted"
    >
      {children}
    </button>
  );
}

function IncomingCard({
  activity,
  onOpen,
  onReply,
  onDismiss,
}: {
  activity: IncomingActivity;
  onOpen: () => void;
  onReply: () => void;
  onDismiss: () => void;
}) {
  const more = activity.count - 1;

  return (
    <div className="flex w-[min(24rem,calc(100vw-2rem))] items-center gap-1 p-1.5">
      <button
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-full py-0.5 pr-2 pl-0.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-island-muted"
        aria-label={
          activity.context
            ? `Open message from ${activity.senderName} ${activity.context}`
            : `Open conversation with ${activity.senderName}`
        }
      >
        <UserAvatar
          user={{ id: activity.senderId, displayName: activity.senderName, avatarUrl: activity.senderAvatarUrl }}
          size="md"
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2 text-sm">
            <span className="truncate font-medium max-md:max-w-[75%] max-md:shrink-0">{activity.senderName}</span>
            {activity.context && <span className="shrink-0 truncate text-xs text-island-muted max-md:min-w-0 max-md:shrink">{activity.context}</span>}
            {more > 0 && <span className="shrink-0 text-xs text-island-muted">+{more} more</span>}
          </span>
          <span className="block truncate text-[0.8125rem] text-island-muted">{activity.preview}</span>
        </span>
      </button>
      <IslandAction onClick={onReply}>
        <Reply className="size-3.5 max-md:size-4" />
        <span className="max-md:sr-only">Reply</span>
      </IslandAction>
      <button
        onClick={onDismiss}
        className="grid size-8 touch:size-9 shrink-0 place-items-center rounded-full text-island-muted outline-none hover:bg-island-foreground/12 hover:text-island-foreground focus-visible:ring-2 focus-visible:ring-island-muted"
        aria-label="Dismiss"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}

/** Answer an incoming message from the Island without leaving the room you're in. */
function QuickReply({
  target,
  onClose,
  onSent,
}: {
  target: IncomingActivity;
  onClose: () => void;
  onSent: () => void;
}) {
  const me = useCurrentUser();
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => inputRef.current?.focus(), []);

  function send() {
    const content = text.trim();
    if (!content) return;
    const [type, id] = target.roomKey.split(":") as [Room["type"], string];
    sendMessageWithUndo({ type, id }, me.id, content, `Sent to ${target.senderName}`);
    onSent();
  }

  return (
    <div className="w-[min(26rem,calc(100vw-2rem))] p-2">
      <div className="flex items-center gap-2.5 px-1 pb-2">
        <UserAvatar
          user={{ id: target.senderId, displayName: target.senderName, avatarUrl: target.senderAvatarUrl }}
          size="sm"
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.8125rem] font-medium">
            {target.senderName} {target.context && <span className="font-normal text-island-muted">{target.context}</span>}
          </span>
          <span className="block truncate text-xs text-island-muted">{target.preview}</span>
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close reply"
          className="grid size-7 touch:size-9 shrink-0 place-items-center rounded-full text-island-muted outline-none hover:bg-island-foreground/12 hover:text-island-foreground focus-visible:ring-2 focus-visible:ring-island-muted"
        >
          <X className="size-4" />
        </button>
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
        className="flex items-center gap-1.5 rounded-full bg-island-foreground/10 py-1 pr-1 pl-4"
      >
        <input
          ref={inputRef}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={`Reply to ${target.senderName}…`}
          aria-label={`Reply to ${target.senderName}`}
          maxLength={4000}
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-island-muted"
        />
        <button
          type="submit"
          disabled={!text.trim()}
          aria-label="Send reply"
          className="grid size-8 touch:size-9 shrink-0 place-items-center rounded-full bg-island-foreground text-island outline-none transition-opacity disabled:opacity-30 focus-visible:ring-2 focus-visible:ring-island-muted"
        >
          <ArrowUp className="size-4" strokeWidth={2.5} />
        </button>
      </form>
    </div>
  );
}
