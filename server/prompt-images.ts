import { officialPromptImages } from "./official-prompt-images";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";

export async function recoverPromptImages(input: { agentId: string; text: string; timestamp: number; messageId?: string }, paseo: PluginHandlerContext["paseo"]) {
  return officialPromptImages(input.agentId, input.messageId, input.text, paseo.agents.ref(input.agentId));
}
