import { officialPromptImages } from "./official-prompt-images";
import { readImageSize } from "./image-size";
﻿import { open, readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { matchPromptImages, parseNativePrompts, type NativePrompt } from "../shared/prompt-images-rpc";
const files = new Map<string, string>();
const cache = new Map<string, { stamp: string; rows: Promise<NativePrompt[]> }>();
async function sessionFile(dir: string, thread: string): Promise<string | undefined> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) { const found = await sessionFile(path, thread); if (found) return found; }
    else if (entry.name.endsWith(`-${thread}.jsonl`)) return path;
  }
}
export async function recoverPromptImages(input: { agentId: string; text: string; timestamp: number; messageId?: string }, paseo: PluginHandlerContext["paseo"]) {
  const empty = { images: [], matched: false };
  const handle = paseo.agents.ref(input.agentId);
  try {
    const imageFiles = await officialPromptImages(input.agentId, input.messageId, input.text, handle);
    if (imageFiles.length) return { images: [], matched: true, imageFiles };
  } catch { /* Older hosts may not expose attachment history. Keep Codex recovery. */ }
  const snapshot = await handle.refresh();
  if (!snapshot || snapshot.agent.provider !== "codex") return empty;
  const home = process.env.PASEO_HOME || join(homedir(), ".paseo"), agents = join(home, "agents");
  let thread: string | undefined;
  for (const folder of await readdir(agents, { withFileTypes: true })) {
    if (!folder.isDirectory() || folder.isSymbolicLink()) continue;
    try {
      const record = JSON.parse(await readFile(join(agents, folder.name, input.agentId + ".json"), "utf8"));
      if (record.id === input.agentId && record.provider === "codex" && record.cwd === snapshot.agent.cwd && /^[a-f0-9-]{36}$/i.test(record.runtimeInfo?.sessionId || "")) thread = record.runtimeInfo.sessionId;
    } catch { /* Other project directories do not contain this agent. */ }
  }
  if (!thread) return empty;
  let file = files.get(thread);
  if (!file) {
    file = await sessionFile(join(process.env.CODEX_HOME || join(homedir(), ".codex"), "sessions"), thread);
    if (!file) return empty;
    if (files.size >= 100) files.clear();
    files.set(thread, file);
  }
  const fd = await open(file, "r");
  try {
    const stat = await fd.stat(), stamp = `${stat.size}:${stat.mtimeMs}`;
    let entry = cache.get(file);
    if (!entry || entry.stamp !== stamp) {
      if (cache.size >= 2) cache.clear();
      const rows = (async () => {
        const size = Math.min(stat.size, 64 * 1024 * 1024), buffer = Buffer.alloc(size);
        const result = await fd.read(buffer, 0, size, stat.size - size);
        return parseNativePrompts(buffer.subarray(0, result.bytesRead).toString("utf8"));
      })();
      entry = { stamp, rows }; cache.set(file, entry);
    }
    const result = matchPromptImages(await entry.rows, input.text, input.timestamp);
    return { ...result, imageDetails: result.images.map(uri => {
      const comma = uri.indexOf(","), kind = uri.slice(11, uri.indexOf(";"));
      const bytes = Buffer.from(uri.slice(comma + 1), "base64");
      const size = readImageSize(bytes, kind);
      return { bytes: bytes.length, width: size?.width ?? null, height: size?.height ?? null };
    }) };
  } finally { await fd.close(); }
}
