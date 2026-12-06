import { Bell, BellOff, Check, Keyboard, LogOut, Monitor, Moon, Sun, UserRound } from "lucide-react";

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
import { useCurrentUser, useLogout } from "@/features/auth/session";
import { setNotificationsEnabled, useNotificationSetting } from "@/realtime/notifications";
import { setSelfStatus } from "@/realtime/sync";
import { useConnection, usePresenceStore, type SelfStatus } from "@/state/live";
import { useTheme, type ThemePreference } from "@/lib/theme";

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
  /** Avatar-only trigger (for the icon rail). */
  compact?: boolean;
}) {
  const me = useCurrentUser();
  const self = usePresenceStore((state) => state.self);
  const connection = useConnection();
  const logout = useLogout();
  const { preference, setPreference } = useTheme();
  const notifications = useNotificationSetting();

  // Before the gateway confirms us, show ourselves as offline rather than lie.
  const shownStatus = connection.status === "open" ? self : "OFFLINE";

  return (
    <DropdownMenu>
      {compact ? (
        <DropdownMenuTrigger
          aria-label={`Account: ${me.displayName}, ${PRESENCE_LABEL[shownStatus]}`}
          className="grid size-10 place-items-center rounded-full outline-none transition-colors hover:bg-white/[0.08] focus-visible:ring-2 focus-visible:ring-white/50 data-[state=open]:bg-white/[0.14]"
        >
          <UserAvatar user={me} size="sm" presence={shownStatus} presenceRingClassName="ring-rail" />
        </DropdownMenuTrigger>
      ) : (
        <DropdownMenuTrigger className="flex w-full min-w-0 items-center gap-2.5 rounded-xl p-1.5 text-left outline-none transition-colors hover:bg-black/[0.04] focus-visible:ring-2 focus-visible:ring-ring/40 data-[state=open]:bg-sidebar-accent dark:hover:bg-white/[0.05]">
          <UserAvatar user={me} size="md" presence={shownStatus} presenceRingClassName="ring-presence-ring" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-semibold">{me.displayName}</span>
            <span className="block truncate text-xs text-muted-foreground">{PRESENCE_LABEL[shownStatus]}</span>
          </span>
          <span className="sr-only">Open account menu</span>
        </DropdownMenuTrigger>
      )}

      <DropdownMenuContent
        side={compact ? "right" : "top"}
        align={compact ? "end" : "start"}
        sideOffset={compact ? 12 : 4}
        className="w-64"
      >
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
          <DropdownMenuItem onSelect={onEditProfile}>
            <UserRound />
            Edit profile
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              {preference === "dark" ? <Moon /> : preference === "light" ? <Sun /> : <Monitor />}
              Appearance
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {THEMES.map(({ value, label, icon: Icon }) => (
                <DropdownMenuItem key={value} onSelect={() => setPreference(value)}>
                  <Icon />
                  {label}
                  {preference === value && <Check className="ml-auto" />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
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
          {onShowShortcuts && (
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
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
