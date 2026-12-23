import { extractPromptImages, type PromptImageFile } from "../shared/prompt-images";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
type AgentHandle = ReturnType<PluginHandlerContext["paseo"]["agents"]["ref"]>;
type Page = Awaited<ReturnType<AgentHandle["timeline"]["refetch"]>>;
const tails = new Map<string, { at: number; page: Promise<Page> }>();
/** Match official history by message identity, never by repeated prompt text. */
export async function officialPromptImages(agentId: string, messageId: string | undefined, text: string, handle: AgentHandle): Promise<PromptImageFile[]> {
  if (!messageId) return [];
  let cached = tails.get(agentId);
  if (!cached || Date.now() - cached.at > 1000) {
    if (tails.size >= 16) tails.clear();
    cached = { at: Date.now(), page: handle.timeline.refetch({ direction: "tail", limit: 100, projection: "canonical" }) };
    tails.set(agentId, cached);
  }
  let page = await cached.page;
  for (let count = 0; count < 4; count++) {
    const matches = page.entries.filter(row => row.item.type === "user_message" && (row.item.messageId === messageId || row.item.clientMessageId === messageId));
    if (matches.length) {
      if (matches.length !== 1) return [];
      const row = matches[0]!;
      if (row.item.type !== "user_message" || row.item.text !== text) return [];
      const images = extractPromptImages(row.item);
      return images.hasUnrenderable ? [] : images.files;
    }
    if (!page.hasOlder || !page.startCursor || count === 3) break;
    page = await handle.timeline.refetch({ direction: "before", cursor: page.startCursor, limit: 100, projection: "canonical" });
  }
  return [];
}
