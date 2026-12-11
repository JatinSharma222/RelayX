import { useRef, useState } from "react";
import { Bell, BellOff, Check, ChevronLeft, ChevronRight, Keyboard, KeyRound, LogOut, Monitor, MonitorSmartphone, Moon, MoonStar, Sun, UserRound } from "lucide-react";

import { PRESENCE_LABEL, PresenceDot } from "@/components/presence";
import { UserAvatar } from "@/components/user-avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ChangePasswordDialog } from "@/features/auth/change-password-dialog";
import { DevicesDialog } from "@/features/auth/devices-dialog";
import { useCurrentUser, useLogout } from "@/features/auth/session";
import { setNotificationsEnabled, useNotificationSetting } from "@/realtime/notifications";
import { endFocus, setSelfStatus, startFocus } from "@/realtime/sync";
import { useFocusRemaining, useFocusStore } from "@/state/focus";
import { useConnection, usePresenceStore, type SelfStatus } from "@/state/live";
import { useTheme, type ThemePreference } from "@/lib/theme";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";

type Page = "main" | "focus" | "appearance";

const STATUSES: SelfStatus[] = ["ONLINE", "IDLE", "DND"];

const STATUS_HINT: Record<SelfStatus, string> = {
  ONLINE: "Visible and notified",
  IDLE: "Shown as away",
  DND: "Island stays quiet for new messages",
};

const THEMES: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
  { value: "system", label: "System", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
];

export function YouMenu({
  onEditProfile,
  onShowShortcuts,
  compact = false,
}: {
  onEditProfile: () => void;
  onShowShortcuts?: () => void;
  /** Avatar-only trigger (for the top bar). */
  compact?: boolean;
}) {
  const me = useCurrentUser();
  const self = usePresenceStore((state) => state.self);
  const connection = useConnection();
  const logout = useLogout();
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const { preference, setPreference } = useTheme();
  const notifications = useNotificationSetting();
  const focus = useFocusStore((state) => state.session);
  const focusLeft = useFocusRemaining(focus?.until);

  // Before the gateway confirms us, show ourselves as offline rather than lie.
  const shownStatus = connection.status === "open" ? self : "OFFLINE";

  // Narrow screens: no flyouts. A submenu slides in over the menu's contents (iOS-style).
  const narrow = useMediaQuery("(max-width: 767.98px)");
  const [page, setPage] = useState<Page>("main");
  const [cameBack, setCameBack] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const showPage = (next: Page) => {
    setCameBack(next === "main");
    setPage(next);
    // The focused row just unmounted; put keyboard focus on the new first row.
    requestAnimationFrame(() =>
      contentRef.current?.querySelector<HTMLElement>('[role^="menuitem"]:not([data-disabled])')?.focus()
    );
  };
  const drillIn = (target: Page) => (event: Event) => {
    event.preventDefault(); // keep the menu open
    showPage(target);
  };

  const focusItems = (
    <>
        <DropdownMenuItem onSelect={() => startFocus("30m")}>For 30 minutes</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => startFocus("1h")}>For 1 hour</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => startFocus("2h")}>For 2 hours</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => startFocus("tomorrow")}>Until tomorrow, 9:00</DropdownMenuItem>
        {focus && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={endFocus}>End focus now</DropdownMenuItem>
          </>
        )}
        <DropdownMenuSeparator />
        <p className="px-1.5 py-1 text-xs text-muted-foreground">Do Not Disturb, then back to your status</p>
      </>
    );

    const appearanceItems = THEMES.map(({ value, label, icon: Icon }) => (
      <DropdownMenuItem key={value} onSelect={() => setPreference(value)}>
        <Icon />
        {label}
        {preference === value && <Check className="ml-auto" />}
      </DropdownMenuItem>
    ));

    const focusRow = (
      <>
        <MoonStar />
        <span className="flex-1">Focus</span>
        {focus && <span className="text-xs text-muted-foreground tabular-nums">{focusLeft}</span>}
      </>
    );
    const appearanceRow = (
      <>
        {preference === "dark" ? <Moon /> : preference === "light" ? <Sun /> : <Monitor />}
        <span className="flex-1">Appearance</span>
      </>
    );

    return (
      <>
      <DropdownMenu
        onOpenChange={(open) => {
          if (open) return;
          setPage("main");
          setCameBack(false);
        }}
      >
        {compact ? (
          <DropdownMenuTrigger
            aria-label={`Account: ${me.displayName}, ${PRESENCE_LABEL[shownStatus]}`}
            className="grid size-9 place-items-center rounded-full outline-none transition-colors hover:bg-row-hover focus-visible:ring-2 focus-visible:ring-ring/30 data-[state=open]:bg-row-active"
          >
            <UserAvatar user={me} size="sm" presence={shownStatus} presenceRingClassName="ring-presence-ring" />
          </DropdownMenuTrigger>
        ) : (
          <DropdownMenuTrigger className="flex w-full min-w-0 items-center gap-2.5 rounded-xl p-1.5 text-left outline-none transition-colors hover:bg-black/[0.04] focus-visible:ring-2 focus-visible:ring-ring/40 data-[state=open]:bg-sidebar-accent dark:hover:bg-white/[0.05]">
            <UserAvatar user={me} size="sm" presence={shownStatus} presenceRingClassName="ring-presence-ring" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[0.8125rem] font-semibold">{me.displayName}</span>
              <span className="block truncate text-xs text-muted-foreground">{PRESENCE_LABEL[shownStatus]}</span>
            </span>
            <span className="sr-only">Open account menu</span>
          </DropdownMenuTrigger>
        )}

        <DropdownMenuContent
          ref={contentRef}
          side={compact ? "bottom" : "top"}
          align={compact ? "end" : "start"}
          sideOffset={compact ? 8 : 4}
          className="w-64 overflow-x-hidden"
          onEscapeKeyDown={(event) => {
            // On a drilled-in page, Esc goes back first; a second Esc closes the menu.
            if (page === "main") return;
            event.preventDefault();
            showPage("main");
          }}
          onKeyDown={(event) => {
            if (page !== "main" && event.key === "ArrowLeft") {
              event.preventDefault();
              showPage("main");
            }
          }}
        >
          {page !== "main" ? (
            <div key={page} className="animate-in duration-200 fade-in slide-in-from-right-6 motion-reduce:animate-none">
              <DropdownMenuItem onSelect={drillIn("main")} className="font-medium text-muted-foreground">
                <ChevronLeft />
                Back
              </DropdownMenuItem>
              <DropdownMenuLabel className="pt-2 text-sm font-semibold text-foreground">
                {page === "focus" ? "Focus" : "Appearance"}
              </DropdownMenuLabel>
              {page === "focus" ? focusItems : appearanceItems}
            </div>
          ) : (
            <div className={cn(cameBack && "animate-in duration-200 fade-in slide-in-from-left-6 motion-reduce:animate-none")}>
            <DropdownMenuLabel className="font-normal">
              <span className="block text-sm font-medium text-foreground">{me.displayName}</span>
              <span className="block text-xs text-muted-foreground">@{me.username}</span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />

            <DropdownMenuRadioGroup
              value={self}
              onValueChange={(value) => setSelfStatus(value as SelfStatus)}
            >
              {STATUSES.map((status) => (
                <DropdownMenuRadioItem key={status} value={status} className="items-start py-2">
                  <PresenceDot status={status} ringClassName="ring-popover" className="mt-1" />
                  <span>
                    <span className="block">{PRESENCE_LABEL[status]}</span>
                    <span className="block text-xs text-muted-foreground">{STATUS_HINT[status]}</span>
                  </span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />

            <DropdownMenuGroup>
              {narrow ? (
                <DropdownMenuItem onSelect={drillIn("focus")}>
                  {focusRow}
                  <ChevronRight />
                </DropdownMenuItem>
              ) : (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>{focusRow}</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="w-52">{focusItems}</DropdownMenuSubContent>
                </DropdownMenuSub>
              )}
              <DropdownMenuItem onSelect={onEditProfile}>
                <UserRound />
                Edit profile
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setDevicesOpen(true)}>
                <MonitorSmartphone />
                Signed-in devices
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setPasswordOpen(true)}>
                <KeyRound />
                Change password
              </DropdownMenuItem>
              {narrow ? (
                <DropdownMenuItem onSelect={drillIn("appearance")}>
                  {appearanceRow}
                  <ChevronRight />
                </DropdownMenuItem>
              ) : (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>{appearanceRow}</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="w-44">{appearanceItems}</DropdownMenuSubContent>
                </DropdownMenuSub>
              )}
              {notifications !== "unsupported" && (
                <DropdownMenuItem
                  disabled={notifications === "denied"}
                  onSelect={(event) => {
                    event.preventDefault(); // keep the menu open to show the new state
                    void setNotificationsEnabled(notifications !== "on");
                  }}
                >
                  {notifications === "on" ? <Bell /> : <BellOff />}
                  <span className="flex-1">
                    <span className="block">Desktop notifications</span>
                    {notifications === "denied" && (
                      <span className="block text-xs text-muted-foreground">Blocked in browser settings</span>
                    )}
                  </span>
                  {notifications === "on" && <Check className="ml-auto" />}
                </DropdownMenuItem>
              )}
              {onShowShortcuts && !narrow && (
                <DropdownMenuItem onSelect={onShowShortcuts}>
                  <Keyboard />
                  Keyboard shortcuts
                  <DropdownMenuShortcut>?</DropdownMenuShortcut>
                </DropdownMenuItem>
              )}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />

            <DropdownMenuItem onSelect={() => logout.mutate()} disabled={logout.isPending}>
              <LogOut />
              Sign out
            </DropdownMenuItem>
          </div>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <DevicesDialog open={devicesOpen} onOpenChange={setDevicesOpen} />
      <ChangePasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} />
    </>
  );
}
