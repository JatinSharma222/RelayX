import { Hash, MessageCircle } from "lucide-react";

import type { RoomRef } from "@/lib/api";

export function roomPath(room: RoomRef): string {
  return room.type === "CHANNEL" ? `/s/${room.serverId}/${room.id}` : `/c/${room.id}`;
}

/** "# general · Northwind Studio" or "Direct message": where a listed message is from. */
export function RoomLabel({ room }: { room: RoomRef }) {
  return room.type === "CHANNEL" ? (
    <>
      <Hash className="size-3.5 shrink-0" />
      <span className="truncate font-medium text-foreground">{room.name}</span>
      <span className="truncate">· {room.serverName}</span>
    </>
  ) : (
    <>
      <MessageCircle className="size-3.5 shrink-0" />
      <span className="font-medium text-foreground">Direct message</span>
    </>
  );
}
