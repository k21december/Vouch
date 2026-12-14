import { z } from "zod";
import { uuid } from "./common.ts";

/** Same limits as the chat_messages_content_length CHECK in the database. */
export const MAX_MESSAGE_LENGTH = 2000;

export const SendMessageSchema = z.object({
    matchId: uuid("match"),
    body: z
        .string({ error: "Message must be text" })
        .trim()
        .min(1, "Message can't be empty")
        .max(MAX_MESSAGE_LENGTH, `Message must be at most ${MAX_MESSAGE_LENGTH} characters`),
});
