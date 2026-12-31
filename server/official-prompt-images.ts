import { extractPromptImages, type PromptImageFile } from "../shared/prompt-images";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";

type AgentHandle = ReturnType<PluginHandlerContext["paseo"]["agents"]["ref"]>;
type Page = Awaited<ReturnType<AgentHandle["timeline"]["refetch"]>>;
type PageInput = Parameters<AgentHandle["timeline"]["refetch"]>[0];
interface ImagePage {
  messages: Array<{ id?: string; clientId?: string; text: string; files: PromptImageFile[] }>;
  hasOlder: boolean;
  startCursor: Page["startCursor"];
}
interface History {
  expires: number;
  pending: number;
  pages: Map<number, Promise<ImagePage>>;
}
const histories = new Map<string, History>();
const empty = () => ({ matched: false, imageFiles: [] as PromptImageFile[] });

/** All mounted prompts share pages, including older ones. Retain metadata, never tool output. */
function imagePage(history: History, index: number, handle: AgentHandle, input: PageInput): Promise<ImagePage> {
  const cached = history.pages.get(index);
  if (cached) return cached;
  history.pending++;
  const pending = handle.timeline.refetch(input).then(page => ({
    messages: page.entries.flatMap(({ item }) => {
      if (item.type !== "user_message" || item.text.length > 65536) return [];
      const images = extractPromptImages(item);
      return [{ id: item.messageId, clientId: item.clientMessageId, text: item.text, files: images.hasUnrenderable ? [] : images.files }];
    }),
    hasOlder: page.hasOlder,
    startCursor: page.startCursor,
  })).finally(() => { history.pending--; history.expires = Date.now() + 2000; });
  history.pages.set(index, pending);
  return pending;
}

/** Match official history by message identity, never by repeated prompt text. */
export async function officialPromptImages(agentId: string, messageId: string | undefined, text: string, handle: AgentHandle) {
  if (!messageId) return empty();
  const now = Date.now();
  let history = histories.get(agentId);
  // An in-flight scan must not expire halfway through mounting a long conversation.
  if (!history || (!history.pending && now >= history.expires)) {
    if (histories.size >= 8) histories.delete(histories.keys().next().value!);
    history = { expires: now + 2000, pending: 0, pages: new Map() };
    histories.set(agentId, history);
  }
  let page = await imagePage(history, 0, handle, { direction: "tail", limit: 100, projection: "canonical" });
  for (let count = 0; count < 4; count++) {
    const matches = page.messages.filter(row => row.id === messageId || row.clientId === messageId);
    if (matches.length) {
      if (matches.length !== 1 || matches[0]!.text !== text) return empty();
      // A verified text-only prompt is also complete: do not retry it for missing images.
      return { matched: true, imageFiles: matches[0]!.files };
    }
    if (!page.hasOlder || !page.startCursor || count === 3) break;
    page = await imagePage(history, count + 1, handle, { direction: "before", cursor: page.startCursor, limit: 100, projection: "canonical" });
  }
  return empty();
}
