import type { AgentTimelineItem } from "@getpaseo/protocol/agent-types";
import { parsePlan, planTitle, isPlanImplementation } from "./plan";
import {
  isAskTool,
  isAskReply,
  parseCodexQuestionMetadata,
  parseAskQuestions,
  applyAnswers,
} from "./ask-question";
import { extractToolText } from "./tool-text";
import { toolCardData } from "./tool-card-data";

export interface OutlineRow {
  item: AgentTimelineItem;
  timestamp: string;
  seqStart: number;
  seqEnd: number;
}
export interface OutlineEntry {
  id: string;
  seq: number;
  kind: "Prompt" | "Question" | "Plan" | "Error" | "Reply" | "Tool" | "Thought" | "Notice";
  title: string;
  body: string;
  timestamp: string;
  callId?: string;
  messageId?: string;
  status?: string;
}
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const summary = (value: string) => value.trim().split(/\r?\n/)[0] || "Untitled";

/** Match the line endings TextInput uses for its UTF-16 selection offsets. */
export function passageText(body: string): string {
  return body.replace(/\r\n?/g, "\n");
}

/** Keep a match deep in a long result visible within a few lines on a phone. */
export function searchExcerpt(entry: OutlineEntry, term: string) {
  if (!term) return null;
  const source = entry.title.toLowerCase().includes(term) ? entry.title : entry.body;
  const index = source.toLowerCase().indexOf(term);
  if (index < 0) return null;
  const start = Math.max(0, index - 24);
  const end = index + term.length;
  const stop = Math.min(source.length, end + 50);
  return {
    before: (start ? "…" : "") + source.slice(start, index).replace(/\s+/g, " "),
    match: source.slice(index, end),
    after: source.slice(end, stop).replace(/\s+/g, " ") + (stop < source.length ? "…" : ""),
  };
}

/** Human-readable fields from the host's structured results, including results with no prose. */
function canonicalFields(detail: Record<string, unknown>): string[] {
  switch (detail.type) {
    case "search":
      return [
        text(detail.query),
        text(detail.toolName),
        ...list(detail.filePaths).map(text),
        ...list(detail.webResults).flatMap((value) => [
          text(record(value).title),
          text(record(value).url),
        ]),
        ...list(detail.annotations).map(text),
      ];
    case "fetch":
      return [text(detail.url), text(detail.prompt), text(detail.codeText)];
    case "worktree_setup":
      return [
        text(detail.worktreePath),
        text(detail.branchName),
        text(detail.log),
        ...list(detail.commands).flatMap((value) => {
          const command = record(value);
          return [text(command.command), text(command.cwd), text(command.log)];
        }),
      ];
    case "sub_agent":
      return [
        text(detail.description),
        text(detail.subAgentType),
        text(detail.log),
        ...list(detail.actions).flatMap((value) => [
          text(record(value).toolName),
          text(record(value).summary),
        ]),
      ];
    case "plain_text":
      return [text(detail.label), text(detail.text)];
    default:
      return [];
  }
}

/** Search readable fields without stringifying envelopes or computing a diff for every edit. */
function toolSearchText(
  name: string,
  status: string,
  detail: Record<string, unknown>,
  error: string,
): string {
  const input = record(detail.input ?? detail.arguments ?? detail.args);
  const output = detail.output ?? detail.result;
  const result = record(output);
  const card = toolCardData({ name, status, detail, error }, "", undefined, "search");
  const created = card.paseo?.createAgent;
  const parts = [
    error,
    card.filePath,
    card.command,
    ...canonicalFields(detail),
    card.diff,
    text(detail.oldString) || text(input.oldString) || text(input.old_string),
    text(detail.newString) || text(input.newString) || text(input.new_string),
    text(detail.code) || text(input.code),
    text(detail.content) || text(input.content),
    card.code,
    ...(card.cells?.flatMap((cell) => [cell.title, cell.code, cell.output]) ?? []),
    card.subagent?.context,
    ...(card.subagent?.agents.flatMap((agent) => [agent.name, agent.agentType, agent.task]) ?? []),
    created?.title,
    created?.provider,
    created?.model,
    created?.initialPrompt,
    card.github?.request,
    card.github?.file?.code,
    card.github?.text,
    card.output,
    extractToolText(output ?? detail),
    text(detail.stderr) || text(result.stderr),
    extractToolText(result.error),
  ];
  // Only recurse into the typed, allowlisted Hub model. Raw MCP inputs,
  // provider metadata and the original response can contain private fields.
  function collectHub(value: unknown) {
    if (typeof value === "string") parts.push(value);
    else if (value && typeof value === "object") Object.values(value).forEach(collectHub);
  }
  if (card.hub) collectHub(card.hub.data);
  return [...new Set(parts.filter(Boolean))].join("\n");
}

/** Earlier pages can add the start of a tool call whose result was already loaded. */
export function outlineKey(entry: OutlineEntry): string {
  return entry.callId ? "call:" + entry.callId : entry.id;
}

const dateTime =
  typeof Intl === "undefined"
    ? null
    : new Intl.DateTimeFormat(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
export function outlineTime(timestamp: string): string {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? "" : (dateTime?.format(date) ?? date.toLocaleString());
}

/** Latest lifecycle record per call, preserving its original place in history. */
export function outlineEntries(rows: readonly OutlineRow[], includeChat = false): OutlineEntry[] {
  const calls = new Map<string, OutlineRow>();
  const ordered = [...rows].sort((a, b) => a.seqEnd - b.seqEnd);
  for (const row of ordered) {
    if (row.item.type === "tool_call" && row.item.callId) calls.set(row.item.callId, row);
  }
  const plans = [...calls.values()].flatMap((row) => {
    const item = row.item;
    if (item.type !== "tool_call") return [];
    const plan = parsePlan(item.name, record(item.detail), item.metadata, item.status);
    return plan ? [plan] : [];
  });
  const answerTranscripts = [...calls.values()].flatMap((row) => {
    const item = row.item;
    return item.type === "tool_call" && isAskTool(item.name)
      ? [text(record(item.detail).text)]
      : [];
  });
  const seen = new Set<string>();
  return ordered.flatMap((row): OutlineEntry[] => {
    let item = row.item;
    if (item.type === "tool_call" && item.callId) {
      if (seen.has(item.callId)) return [];
      seen.add(item.callId);
      item = calls.get(item.callId)!.item;
    }
    const base = { id: `entry:${row.seqStart}`, seq: row.seqStart, timestamp: row.timestamp };
    if (includeChat && item.type === "notification" && item.message.trim()) {
      return [
        {
          ...base,
          kind: "Notice",
          title: summary(item.message),
          body: item.message,
          status: item.level,
        },
      ];
    }
    if (includeChat && item.type === "todo") {
      const body = item.items
        .map((task) => text(record(task).text))
        .filter(Boolean)
        .join("\n");
      return body ? [{ ...base, kind: "Tool", title: "Tasks · " + summary(body), body }] : [];
    }
    if (includeChat && (item.type === "assistant_message" || item.type === "reasoning")) {
      if (!item.text.trim()) return [];
      return [
        {
          ...base,
          kind: item.type === "reasoning" ? "Thought" : "Reply",
          title: summary(item.text),
          body: item.text,
        },
      ];
    }
    if (item.type === "user_message") {
      if (
        plans.some((plan) => isPlanImplementation(item.text, plan)) ||
        answerTranscripts.some((transcript) => isAskReply(item.text, transcript))
      )
        return [];
      const names = includeChat
        ? list(record(item).images)
            .map((image) => text(record(image).fileName))
            .filter(Boolean)
        : [];
      if (!item.text.trim() && !names.length) return [];
      const body = names.length ? [item.text, ...names].filter(Boolean).join("\n") : item.text;
      return [
        {
          ...base,
          kind: "Prompt" as const,
          title: summary(body),
          body,
          messageId: item.messageId,
        },
      ];
    }
    if (item.type === "error") {
      const body = text(record(item).message) || text(record(item).error) || "Agent error";
      return [{ ...base, kind: "Error" as const, title: summary(body), body }];
    }
    if (item.type !== "tool_call") return [];
    const detail = record(item.detail);
    const plan = parsePlan(item.name, detail, item.metadata, item.status);
    const tool = { ...base, callId: item.callId };
    if (plan)
      return [
        {
          ...tool,
          kind: "Plan" as const,
          title: planTitle(plan.text),
          body: plan.text,
          status: plan.decision,
        },
      ];
    if (isAskTool(item.name)) {
      const questions = parseCodexQuestionMetadata(item.metadata);
      const output = detail.output ?? detail.result;
      const parsed = questions.length
        ? questions
        : applyAnswers(
            parseAskQuestions(record(detail.input ?? detail.arguments ?? detail.args)),
            [detail, output],
            typeof output === "string" ? output : extractToolText(output),
          );
      const body = parsed.length
        ? parsed
            .map((q) =>
              [
                `### ${q.question}`,
                ...q.options.map(
                  (option) =>
                    `- ${option.label}${option.description ? ` — ${option.description}` : ""}`,
                ),
                ...(q.answers.length ? [`\n**Answer:** ${q.answers.join(", ")}`] : []),
              ].join("\n"),
            )
            .join("\n\n")
        : text(detail.text) || text(detail.output) || "Question details unavailable.";
      return [
        { ...tool, kind: "Question" as const, title: parsed[0]?.question || summary(body), body },
      ];
    }
    const error = extractToolText(item.error) || extractToolText(detail.error) || "";
    const body = includeChat ? toolSearchText(item.name, item.status, detail, error) : "";
    if (item.status === "failed") {
      const message =
        error || extractToolText(detail.output) || text(detail.text) || `${item.name} failed`;
      return [
        {
          ...tool,
          kind: "Error",
          title: `${item.name}: ${summary(message)}`,
          body: body || message,
        },
      ];
    }
    if (includeChat) {
      const title = body.trim() ? item.name + " · " + summary(body) : item.name;
      return [
        { ...tool, kind: "Tool", title, body: body.trim() ? body : item.name, status: item.status },
      ];
    }
    return [];
  });
}
