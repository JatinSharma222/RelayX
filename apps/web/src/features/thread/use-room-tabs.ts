import { useEffect, useState } from "react";

import { usePins, type Room } from "@/lib/queries";

import { messageElementId } from "./message-actions";
import type { RoomTab } from "./room-tabs";

/** Tab state for a room, plus "jump from Pins to the message in Chat". */
export function useRoomTabs(room: Room) {
  const [tab, setTab] = useState<RoomTab>("chat");
  const [jumpTo, setJumpTo] = useState<string | null>(null);
  const pins = usePins(room);

  useEffect(() => {
    if (tab !== "chat" || !jumpTo) return;
    const timer = setTimeout(() => {
      const target = document.getElementById(messageElementId(jumpTo));
      if (target) {
        target.scrollIntoView({ block: "center" });
        target.dataset.highlight = "true";
        setTimeout(() => delete target.dataset.highlight, 1600);
      }
      setJumpTo(null);
    }, 50);
    return () => clearTimeout(timer);
  }, [tab, jumpTo]);

  return {
    tab,
    setTab,
    pinCount: pins.data?.length ?? 0,
    jump: (messageId: string) => {
      setJumpTo(messageId);
      setTab("chat");
    },
  };
}
