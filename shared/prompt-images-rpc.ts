import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
export const promptImagesRpc = defineRpc({ name: "prompt.images", input: z.object({ agentId: z.string().uuid(), text: z.string().max(65536), timestamp: z.number().finite(), messageId: z.string().optional() }), output: z.object({ images: z.array(z.string()), matched: z.boolean(), imageFiles: z.array(z.object({ id: z.string(), path: z.string(), fileName: z.string(), mimeType: z.string(), size: z.number() })).optional(), imageDetails: z.array(z.object({ width: z.number().nullable(), height: z.number().nullable(), bytes: z.number() })).optional() }) });
export interface NativePrompt { texts: string[]; at: number; images: string[] }
export function matchPromptImages(rows: NativePrompt[], text: string, at: number) {
  const matches = rows.filter(row => Number.isFinite(row.at) && Math.abs(row.at - at) <= 2000 && row.texts.some(part => part.trim() === text.trim()));
  return matches.length === 1 ? { images: matches[0]!.images, matched: true } : { images: [], matched: false };
}
export function parseNativePrompts(source: string): NativePrompt[] {
  const rows: NativePrompt[] = []; let imageBudget = 16 * 1024 * 1024;
  for (const line of source.split("\n").reverse()) {
    try {
      const event = JSON.parse(line), p = event.payload;
      if (event.type !== "response_item" || p?.role !== "user" || !Array.isArray(p.content)) continue;
      const texts = p.content.filter((c: any) => c.type === "input_text" && typeof c.text === "string").map((c: any) => c.text);
      const images: string[] = [];
      for (const c of p.content) {
        if (c.type !== "input_image" || typeof c.image_url !== "string" || !/^data:image\/(?:png|jpeg|gif|webp|avif|bmp);base64,[A-Za-z0-9+/=]+$/.test(c.image_url)) continue;
        if (c.image_url.length > 4 * 1024 * 1024 || c.image_url.length > imageBudget || images.length >= 6) continue;
        images.push(c.image_url); imageBudget -= c.image_url.length;
      }
      rows.push({ texts, images, at: typeof p.internal_chat_message_metadata_passthrough?.create_time === "number" ? p.internal_chat_message_metadata_passthrough.create_time * 1000 : Date.parse(event.timestamp) });
    } catch { /* A bounded tail may start with an incomplete record. */ }
  }
  return rows;
}
