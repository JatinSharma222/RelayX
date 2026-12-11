import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";

import { roomPath } from "@/components/room-label";
import { ApiError, type RoomRef } from "@/lib/api";
import { loadMessage, roomKey, type Room } from "@/lib/queries";
import { useIslandStore } from "@/state/island";
import { useJumpStore } from "@/state/jump";
import { closeCoveringPanel, useSidePanelStore } from "@/state/side-panel";

type MessageRef = { id: string; threadRootId?: string | null };

/**
 * Shows a message in its (open) room: scrolls to it, loading that part of the
 * history first if needed, or opens its thread if it's a reply. Resolves to
 * false, having told the user, if it can't be shown.
 */
export function useShowInRoom(): (room: Room, message: MessageRef) => Promise<boolean> {
  const queryClient = useQueryClient();

  return useCallback(
    async (room, message) => {
      const key = roomKey(room);
      const { jump, clear } = useJumpStore.getState();
      if (message.threadRootId) {
        jump({ roomKey: key, messageId: message.id, threadRootId: message.threadRootId });
        useSidePanelStore.getState().open(key, { kind: "thread", rootId: message.threadRootId });
        return true;
      }
      // Set first, so the room scrolls in the same update that shows the loaded messages.
      jump({ roomKey: key, messageId: message.id });
      try {
        await loadMessage(queryClient, room, message.id);
      } catch (error) {
        clear();
        const gone = error instanceof ApiError && error.status === 404;
        useIslandStore.getState().showFlash({
          kind: "notice",
          text: gone ? "That message isn't available any more" : "Couldn't open that message",
        });
        return false;
      }
      closeCoveringPanel(key);
      return true;
    },
    [queryClient]
  );
}

/** Opens a message from anywhere: goes to its room (or thread) and highlights it. */
export function useOpenMessage(): (room: RoomRef, message: MessageRef) => Promise<void> {
  const navigate = useNavigate();
  const showInRoom = useShowInRoom();

  return useCallback(
    async (room, message) => {
      if (await showInRoom(room, message)) navigate(roomPath(room));
    },
    [navigate, showInRoom]
  );
}
