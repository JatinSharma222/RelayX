import type { ComponentType, ReactNode } from "react";
import { Bell, BellOff, CircleDot, MoreHorizontal, Pin, PinOff, Trash2 } from "lucide-react";

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { roomKey, type Room } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { markRoomUnread, setRoomPrefs } from "@/realtime/sync";
import { useRoomPrefs, useUnread } from "@/state/island";

type ItemProps = { onSelect: () => void; variant?: "default" | "destructive"; children: ReactNode };
type Kit = { Item: ComponentType<ItemProps>; Separator: ComponentType };

export type RoomMenuOptions = {
  room: Room;
  /** Shown as a destructive item at the end (e.g. Delete channel for admins). */
  onDelete?: () => void;
  deleteLabel?: string;
};

/** The room actions, rendered with either context-menu or dropdown parts. */
function RoomMenuItems({ room, onDelete, deleteLabel, kit }: RoomMenuOptions & { kit: Kit }) {
  const prefs = useRoomPrefs(roomKey(room));
  const unread = useUnread(roomKey(room));
  const { Item, Separator } = kit;

  return (
    <>
      <Item onSelect={() => void setRoomPrefs(room, { pinned: !prefs.pinnedAt })}>
        {prefs.pinnedAt ? <PinOff /> : <Pin />}
        {prefs.pinnedAt ? "Unpin" : "Pin to top"}
      </Item>
      {unread === 0 && (
        <Item onSelect={() => markRoomUnread(room)}>
          <CircleDot />
          Mark as unread
        </Item>
      )}
      <Item onSelect={() => void setRoomPrefs(room, { muted: !prefs.muted })}>
        {prefs.muted ? <Bell /> : <BellOff />}
        {prefs.muted ? "Unmute" : "Mute"}
      </Item>
      {onDelete && (
        <>
          <Separator />
          <Item variant="destructive" onSelect={onDelete}>
            <Trash2 />
            {deleteLabel ?? "Delete…"}
          </Item>
        </>
      )}
    </>
  );
}

const CONTEXT_KIT: Kit = {
  Item: ({ onSelect, variant, children }) => (
    <ContextMenuItem variant={variant} onSelect={onSelect}>
      {children}
    </ContextMenuItem>
  ),
  Separator: () => <ContextMenuSeparator />,
};

const DROPDOWN_KIT: Kit = {
  Item: ({ onSelect, variant, children }) => (
    <DropdownMenuItem variant={variant} onSelect={onSelect}>
      {children}
    </DropdownMenuItem>
  ),
  Separator: () => <DropdownMenuSeparator />,
};

/** Right-click a sidebar row for its room actions. */
export function RoomContextMenu({ children, ...options }: RoomMenuOptions & { children: ReactNode }) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-48">
        <RoomMenuItems {...options} kit={CONTEXT_KIT} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** The same actions behind a "…" that appears when hovering the row (parent needs `group/row`). */
export function RoomMenuButton({ label, className, ...options }: RoomMenuOptions & { label: string; className?: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`${label} options`}
        className={cn(
          "grid size-7 place-items-center rounded-full text-subtle-foreground opacity-0 outline-none transition-opacity",
          "group-hover/row:opacity-100 hover:bg-foreground/[0.06] hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/30 data-[state=open]:opacity-100",
          className
        )}
      >
        <MoreHorizontal className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <RoomMenuItems {...options} kit={DROPDOWN_KIT} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
