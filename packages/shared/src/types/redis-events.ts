import { z } from "zod";
import { MessageSchema } from "./message.ts";

const RedisMessageSchema = MessageSchema.extend({
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export const RedisRoomEventSchema = z.object({
  type: z.literal("MESSAGE_NEW"),
  roomId: z.string().min(1),
  roomType: z.enum(["CHANNEL", "CONVERSATION"]),
  payload: z.object({
    message: RedisMessageSchema,
    clientTempId: z.string().min(1),
  }),
});

export type RedisRoomEvent = z.infer<typeof RedisRoomEventSchema>;
