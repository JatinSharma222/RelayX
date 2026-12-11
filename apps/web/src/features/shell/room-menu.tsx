import { useRef, type ComponentType, type ReactNode } from "react";
import { Bell, BellOff, CircleDot, MoreHorizontal, Pencil, Pin, PinOff, Trash2 } from "lucide-react";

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
import { ignoreRelease, movedTooFar, type PressPoint } from "@/lib/long-press";
import { roomKey, type Room } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { markRoomUnread, setRoomPrefs } from "@/realtime/sync";
import { useRoomPrefs, useUnread } from "@/state/island";

type ItemProps = { onSelect: () => void; variant?: "default" | "destructive"; children: ReactNode };
type Kit = { Item: ComponentType<ItemProps>; Separator: ComponentType };

export type RoomMenuOptions = {
  room: Room;
  /** Rename or change the topic (channels, for admins). */
  onEdit?: () => void;
  /** Shown as a destructive item at the end (e.g. Delete channel for admins). */
  onDelete?: () => void;
  deleteLabel?: string;
};

/** The room actions, rendered with either context-menu or dropdown parts. */
function RoomMenuItems({ room, onEdit, onDelete, deleteLabel, kit }: RoomMenuOptions & { kit: Kit }) {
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
      {(onEdit || onDelete) && <Separator />}
      {onEdit && (
        <Item onSelect={onEdit}>
          <Pencil />
          Edit Channel…
        </Item>
      )}
      {onDelete && (
        <Item variant="destructive" onSelect={onDelete}>
          <Trash2 />
          {deleteLabel ?? "Delete…"}
        </Item>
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

/** Right-click (or long-press) a sidebar row for its room actions. */
export function RoomContextMenu({ children, ...options }: RoomMenuOptions & { children: ReactNode }) {
  const touch = useRef<PressPoint | null>(null);

  return (
    <ContextMenu onOpenChange={(open) => open && touch.current && ignoreRelease()}>
      <ContextMenuTrigger
        asChild
        className="[&_a]:[-webkit-user-drag:none]"
        onPointerDownCapture={(event) => {
          touch.current = event.pointerType === "touch" ? { x: event.clientX, y: event.clientY } : null;
        }}
        // Radix gives up on a long press at the first pixel of movement, unless the event is prevented.
        onPointerMove={(event) => {
          if (touch.current && !movedTooFar(touch.current, event)) event.preventDefault();
        }}
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent className="w-48">
        <RoomMenuItems {...options} kit={CONTEXT_KIT} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** The same actions behind a "…" that appears when hovering the row (parent needs `group/row`). Touch screens long-press the row instead. */
export function RoomMenuButton({ label, className, ...options }: RoomMenuOptions & { label: string; className?: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`${label} options`}
        className={cn(
          "grid size-6 place-items-center rounded-md text-subtle-foreground opacity-0 outline-none transition-opacity pointer-coarse:hidden",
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
