import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
export const promptImagesRpc = defineRpc({
  name: "prompt.images",
  input: z.object({ agentId: z.string().uuid(), text: z.string().max(65536), timestamp: z.number().finite(), messageId: z.string().optional() }),
  output: z.object({ matched: z.boolean(), imageFiles: z.array(z.object({ id: z.string(), path: z.string(), fileName: z.string(), mimeType: z.string(), size: z.number() })) }),
});
