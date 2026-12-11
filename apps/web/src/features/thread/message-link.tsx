import type { ReactNode } from "react";
import { Link } from "react-router";

import { roomPath } from "@/components/room-label";
import type { RoomRef } from "@/lib/api";

import { useOpenMessage } from "./use-open-message";

/** Links to a message from outside its room. Opened in a new tab, it goes to the room. */
export function MessageLink({
  room,
  message,
  className,
  children,
}: {
  room: RoomRef;
  message: { id: string; threadRootId?: string | null };
  className?: string;
  children: ReactNode;
}) {
  const openMessage = useOpenMessage();

  return (
    <Link
      to={roomPath(room)}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        void openMessage(room, message);
      }}
      className={className}
    >
      {children}
    </Link>
  );
}
