import { z } from "zod";
import { uuid } from "./common.ts";

export const SwipeSchema = z.object({
    targetId: uuid("profile"),
    liked: z.boolean({ error: "Choose like or pass" }),
});
