import { db, roomPrefs } from "@repo/database";
import { createId } from "@paralleldrive/cuid2";
import { sql } from "drizzle-orm";
import { z } from "zod";

import { HttpError } from "../utils/http-error";
import { isConversationParticipant } from "./conversation.service";
import { getAccessibleChannel } from "./server.service";

export const RoomTypeParam = z.enum(["CHANNEL", "CONVERSATION"]);
export type RoomTypeParam = z.infer<typeof RoomTypeParam>;

const PrefsInput = z
  .object({ pinned: z.boolean().optional(), muted: z.boolean().optional() })
  .refine((value) => value.pinned !== undefined || value.muted !== undefined, "Nothing to update");

/** 404s unless the user can see the room. */
export async function assertRoomAccess(userId: string, roomType: RoomTypeParam, roomId: string): Promise<void> {
  const allowed =
    roomType === "CHANNEL"
      ? (await getAccessibleChannel(roomId, userId)) !== null
      : await isConversationParticipant(roomId, userId);
  if (!allowed) throw new HttpError(404, roomType === "CHANNEL" ? "Channel not found" : "Conversation not found");
}

export async function updateRoomPrefs(userId: string, roomType: RoomTypeParam, roomId: string, input: unknown) {
  const prefs = PrefsInput.parse(input);
  await assertRoomAccess(userId, roomType, roomId);

  const target =
    roomType === "CHANNEL"
      ? { channelId: roomId, conversationId: null }
      : { channelId: null, conversationId: roomId };

  const pinnedAt = prefs.pinned === undefined ? undefined : prefs.pinned ? sql`now()` : null;

  const [row] = await db
    .insert(roomPrefs)
    .values({
      id: createId(),
      userId,
      ...target,
      pinnedAt: pinnedAt ?? null,
      muted: prefs.muted ?? false,
    })
    .onConflictDoUpdate({
      target: roomType === "CHANNEL" ? [roomPrefs.userId, roomPrefs.channelId] : [roomPrefs.userId, roomPrefs.conversationId],
      set: {
        ...(pinnedAt !== undefined ? { pinnedAt } : {}),
        ...(prefs.muted !== undefined ? { muted: prefs.muted } : {}),
        updatedAt: sql`now()`,
      },
    })
    .returning({ pinnedAt: roomPrefs.pinnedAt, muted: roomPrefs.muted });

  return { pinnedAt: row?.pinnedAt?.toISOString() ?? null, muted: row?.muted ?? false };
}
