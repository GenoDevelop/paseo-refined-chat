import React, { useCallback, useEffect, useMemo, useState } from "react";
import { collapseKind, startsExpanded } from "./tool-collapse";
import { parsePlan, planTitle } from "./plan";
import { rememberPlan, useHiddenPlanMessage } from "./plan-history";
import { openPlanPreview, updatePlanPreview } from "./plan-preview";
import { View } from "react-native";
import { useAgent, usePaseo, useRpc } from "@getpaseo/plugin/client";
import { useRevealedText } from "@getpaseo/plugin/client/react-native";
import type { PluginTimelineItemProps } from "@getpaseo/plugin/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { buildThemeTokens } from "./components/theme-tokens";
import { buildUnifiedDiffText } from "./components/diff-text";
import { ToolCallout } from "./components/tool-callouts";
import { ReasoningTrace } from "./components/reasoning-trace";
import { TaskList } from "./components/task-list";
import { UserMessage } from "./components/user-message";
import { promptRowAnchor } from "./components/prompt-anchor";
import { surfaceProps } from "./components/view-props";
import { useSelectionActions } from "./components/selection-actions";
import { usePointerGlow } from "./components/glow";
import { useFrostedGlass } from "./components/frosted";
import type { TurnUsage } from "./components/user-message";
import { NoticeCallout } from "./components/notice-callout";
import { useEnhancerPreferences } from "./preferences";
import { buildHubData } from "./hub-details";
import { publishHubSnapshot } from "./hub-activity";
import { openFilePreview } from "./file-preview";
import type { PathKind } from "./components/markdown/file-path";
import { MarkdownView, RevealPathContext } from "./components/markdown/markdown-view";
import { TimelineTailHub } from "./components/hub-live";
import { AssistantFooter } from "./components/turn-footer";
import { SystemCard } from "./components/system-card";
import { parseSystemEnvelope } from "./system-envelope";
import type { SystemEnvelope } from "./system-envelope";
import { useIsTimelineTail } from "./timeline-tail";
import { itemKey as runItemKey, reasoningCardId, runRowProps, toolCardId, useRunMember, useRunView } from "./card-runs";
import { RunBar } from "./components/run-bar";
import type {
  ToolCalloutData,
  ToolCallKind,
  ReasoningTraceData,
  TaskListData,
  TaskItemData,
  EvalCell,
  HubData,
  McpToolData,
  NoticeCalloutData,
  PaseoToolData,
  GitHubToolData,
  AskQuestionData,
} from "../shared/contracts";
import { applyAnswers, askTranscript, isAskTool, parseAskQuestions, parseCodexQuestionMetadata } from "./ask-question";
import { noteCodexAskReply, useCodexAsk, useIsCodexAskReply } from "./codex-ask";
import { fileKindRpc, revealPathRpc } from "../shared/file-rpc";
import { buildGitHubData } from "./github-request";
import { useImageFile } from "./image-file";
import { useEditAnchor } from "./edit-anchor";
import { classifyShellTool } from "./tool-kind";
import { extractToolText } from "./tool-text";

type JsonValue = boolean | null | number | string | JsonValue[] | { [key: string]: JsonValue };

function toJsonValue(value: unknown): JsonValue {
  return value as JsonValue;
}

export interface LiveToolCallPayload {
  name: string;
  status: string;
  detail?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  callId?: string;
  error?: string | null;
  phase?: string;
}

export interface LiveReasoningPayload {
  text: string;
  phase?: string;
}

export interface LiveTodoPayload {
  items: Array<Record<string, unknown>>;
  phase?: string;
}

export interface LiveNoticePayload {
  level: string;
  message: string;
  fatal?: boolean;
}

function extractStringProp(obj: unknown, key: string): string | undefined {
  if (obj && typeof obj === "object" && key in obj) {
    const val = Reflect.get(obj, key);
    return typeof val === "string" ? val : undefined;
  }
  return undefined;
}

/** The eval result nests its cells under `details`, not under the call input. */
interface RawEvalCell {
  title?: unknown;
  code?: unknown;
  language?: unknown;
  output?: unknown;
}

/**
 * Eval reports the source it ran and the text that source printed. Both live
 * inside the result payload, so reading only the top level yields a JSON blob
 * where the cell should be.
 */
export function extractEvalCells(
  detail: Record<string, unknown>,
  input: Record<string, unknown>,
  output: unknown,
): EvalCell[] {
  const container =
    output && typeof output === "object" ? (output as Record<string, unknown>) : detail;
  const details =
    container.details && typeof container.details === "object"
      ? (container.details as Record<string, unknown>)
      : {};
  const fallbackLanguage =
    typeof details.language === "string"
      ? details.language
      : typeof input.language === "string"
        ? input.language
        : "js";

  const raw = Array.isArray(details.cells) ? (details.cells as RawEvalCell[]) : [];
  const cells = raw
    .map((cell): EvalCell | null => {
      const code = typeof cell.code === "string" ? cell.code : "";
      if (!code) return null;
      return {
        title: typeof cell.title === "string" ? cell.title : undefined,
        code,
        language: normalizeKernel(
          typeof cell.language === "string" ? cell.language : fallbackLanguage,
        ),
        output: typeof cell.output === "string" ? cell.output : undefined,
      };
    })
    .filter((cell): cell is EvalCell => cell !== null);

  if (cells.length > 0) return cells;

  // A provider that does not nest still supplies the source on the call input.
  const code = typeof input.code === "string" ? input.code : "";
  if (!code) return [];
  return [
    {
      title: typeof input.title === "string" ? input.title : undefined,
      code,
      language: normalizeKernel(fallbackLanguage),
      output: extractContentText(container),
    },
  ];
}

/** Kernel ids are short; the highlighter names dialects in full. */
function normalizeKernel(language: string): string {
  const id = language.toLowerCase();
  if (id === "py" || id === "python") return "python";
  return "typescript";
}

/** A tool's human-readable text sits in the first text block of `content`. */
export function extractContentText(container: Record<string, unknown>): string | undefined {
  const content = container.content;
  if (!Array.isArray(content)) return undefined;
  for (const block of content) {
    if (block && typeof block === "object") {
      const text = (block as Record<string, unknown>).text;
      if (typeof text === "string" && text.length > 0) return text;
    }
  }
  return undefined;
}

/**
 * The readable message in a failed call's `error`, which each provider shapes
 * its own way. Claude hands over the raw tool result with the text in
 * `content`. `String()` on that record printed "[object Object]".
 */
export function extractErrorText(error: unknown): string | null {
  if (!error) return null;
  if (typeof error === "string") return error;
  if (typeof error !== "object") return String(error);
  const record = error as Record<string, unknown>;
  const text =
    asString(record.content) ??
    asString(record.message) ??
    asString(record.text) ??
    extractContentText(record);
  return text ?? JSON.stringify(error);
}

/** Eval times the whole run and reports it beside the cells. */
export function extractEvalDuration(output: unknown): number | undefined {
  if (!output || typeof output !== "object") return undefined;
  const details = (output as Record<string, unknown>).details;

  if (!details || typeof details !== "object") return undefined;
  const value = (details as Record<string, unknown>).durationMs;
  return typeof value === "number" ? value : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/**
 * One `task` call spawns a batch, so the card reads the call's own arguments:
 * the shared `context` and the `tasks` array. The result text only confirms
 * the ids, and it is absent while the call is still running, which is exactly
 * when the reader most wants to see what was sent.
 */
export function buildSubagentBatch(input: Record<string, unknown>): ToolCalloutData["subagent"] {
  const entries = Array.isArray(input.tasks) ? input.tasks : [];
  const agents = entries.flatMap((entry, index) => {
    if (!entry || typeof entry !== "object") return [];
    const row = entry as Record<string, unknown>;
    const brief = asString(row.task);
    if (!brief) return [];
    return [
      {
        name: asString(row.name) ?? `agent ${index + 1}`,
        agentType: asString(row.agent) ?? "task",
        task: brief,
      },
    ];
  });
  if (agents.length === 0) return undefined;
  const context = asString(input.context);
  return context ? { context, agents } : { agents };
}

/** Splits `mcp__server__tool` and keeps the call's own arguments and result. */
export function buildMcpData(
  rawName: string,
  input: Record<string, unknown>,
  output: unknown,
  durationMs: number | undefined,
): McpToolData {
  const parts = rawName.replace(/^mcp__/, "").split("__");
  return {
    server: parts.length > 1 ? (parts[0] ?? "mcp") : "mcp",
    tool: parts.length > 1 ? parts.slice(1).join(" / ") : (parts[0] ?? rawName),
    arguments: input,
    // An MCP server answers with content blocks. Keeping the envelope here put
    // `{"content":[{"type":"text",…}]}` in the response panel, so the prose is
    // unwrapped first and only a genuinely structured payload stays an object.
    result:
      (output && typeof output === "object"
        ? extractContentText(output as Record<string, unknown>)
        : undefined) ?? (output === "" ? undefined : output),
    durationMs,
  };
}

/** Paseo's own agent tools. Only `create_agent` carries a record worth a card. */
export function buildPaseoData(
  rawName: string,
  input: Record<string, unknown>,
  outputText: string | undefined,
  durationMs: number | undefined,
): PaseoToolData | undefined {
  if (rawName !== "create_agent") return undefined;
  const provider = asString(input.provider) ?? "agent";
  const [providerId, model] = provider.split("/");
  return {
    id: `paseo-${rawName}`,
    tool: "create_agent",
    durationMs,
    createAgent: {
      title: asString(input.title) ?? "New agent",
      provider: providerId ?? provider,
      model: model ?? asString(input.model),
      initialPrompt: asString(input.initialPrompt) ?? "",
      agentId: outputText?.match(/[0-9a-f]{8}-[0-9a-f-]{27}/i)?.[0],
      status: "created",
    },
  };
}

/** Extension to the language ids the highlighter and the devicons share. */
const LANGUAGE_BY_EXTENSION: Record<string, string> = {
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "typescript",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "javascript",
  py: "python",
  rs: "rust",
  go: "go",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  json: "json",
  jsonc: "json",
  md: "markdown",
  markdown: "markdown",
  html: "html",
  htm: "html",
  css: "css",
  scss: "css",
  sass: "css",
  sql: "sql",
  yml: "yaml",
  yaml: "yaml",
};

/**
 * The language a file is written in, read from its path.
 *
 * Nothing upstream reports this, so the callout used to carry no language at
 * all: the header fell back to a letter monogram and the code block assumed
 * TypeScript, which mislabels every Python or Rust read it renders.
 */
export function languageFromPath(filePath?: string): string | undefined {
  if (!filePath) return undefined;
  const base = (filePath.toLowerCase().split(/[/\\]/).pop() ?? "").split(/[\s:?#]/)[0] ?? "";
  if (base === "dockerfile" || base.startsWith("dockerfile.")) return "docker";
  if (!base.includes(".")) return undefined;
  const ext = base.split(".").pop() ?? "";
  return LANGUAGE_BY_EXTENSION[ext];
}

/**
 * What pressing a path does: a file goes to the side panel when the setting
 * says so, anything else to the file manager. A folder has nothing to read,
 * and the panel itself says why it cannot show a file, so only a file goes
 * there. Without a known `kind` (a tool card's path) the disk is asked.
 */
function usePathOpener(
  cwd: string | undefined | null,
  workspaceId: string | undefined | null,
  pathOpens: string,
): (path: string, kind?: PathKind) => void {
  const revealPath = useRpc(revealPathRpc);
  const fileKind = useRpc(fileKindRpc);
  return useCallback(
    (path: string, kind?: PathKind) => {
      const reveal = () => void revealPath({ cwd: cwd ?? "", path }).catch(() => {});
      const canPreview = pathOpens === "panel" && workspaceId && cwd;
      const show = () => (canPreview && openFilePreview(workspaceId, cwd, path)) || reveal();
      if (kind === "file") return show();
      // `~/.gitconfig` or `C:\work\Makefile` reads like a folder: no trailing
      // separator and no extension to tell. Only the disk knows, so ask first.
      if (canPreview && !/[\\/]$/.test(path.trim())) {
        fileKind({ cwd, path }).then(
          (answer) => (answer.kind === "file" ? show() : reveal()),
          reveal,
        );
        return;
      }
      reveal();
    },
    [cwd, fileKind, pathOpens, revealPath, workspaceId],
  );
}

export function LiveToolCallRenderer({
  agentId,
  item,
  theme,
  layout,
  timestamp,
}: PluginTimelineItemProps<LiveToolCallPayload>) {
  const cwd = useAgent(agentId, (agent) => agent.cwd);
  const workspaceId = useAgent(agentId, (agent) => agent.workspaceId);
  const preferences = useEnhancerPreferences();
  const tokens = useMemo(
    () => buildThemeTokens(theme.colors, preferences),
    [theme.colors, preferences],
  );
  useSelectionActions(tokens, preferences.selectionActions);
  usePointerGlow(preferences.pointerGlow);
  useFrostedGlass(preferences.frostedGlass);
  const data = item.data;
  const codexAsk = useCodexAsk(
    agentId,
    data.callId,
    timestamp.getTime(),
    data.name.toLowerCase() === "request_user_input_async" && data.detail?.type === "plain_text"
      && typeof data.detail.text === "string" ? data.detail.text : undefined,
  );
  const runKey = `tool:${data.callId ?? data.name}:${timestamp.getTime()}`;

  const calloutData = useMemo((): ToolCalloutData => {
    const rawName = (data.name || "").toLowerCase();
    const detail = (data.detail && typeof data.detail === "object" ? data.detail : {}) as Record<
      string,
      unknown
    >;
    const detailType = typeof detail.type === "string" ? detail.type.toLowerCase() : "";
    const input = (
      detail.input && typeof detail.input === "object"
        ? detail.input
        : detail.arguments && typeof detail.arguments === "object"
          ? detail.arguments
          : detail.args && typeof detail.args === "object"
            ? detail.args
            : {}
    ) as Record<string, unknown>;
    const output = detail.output ?? detail.result ?? detail.content ?? "";

    // Universal path extraction across OMP, Paseo, Claude, and Codex formats
    const filePath: string | undefined =
      (typeof detail.filePath === "string" ? detail.filePath : undefined) ||
      (typeof input.path === "string" ? input.path : undefined) ||
      (typeof input.filePath === "string" ? input.filePath : undefined) ||
      (typeof input.file_path === "string" ? input.file_path : undefined) ||
      (typeof detail.path === "string" ? detail.path : undefined);

    // Universal command extraction
    const command: string | undefined =
      (typeof detail.command === "string" ? detail.command : undefined) ||
      (typeof input.command === "string" ? input.command : undefined) ||
      (typeof detail.input === "string" ? detail.input : undefined);

    // Universal code / file content extraction
    const code: string | undefined =
      (typeof detail.content === "string" ? detail.content : undefined) ||
      (typeof output === "string" ? output : undefined) ||
      (typeof input.content === "string" ? input.content : undefined);

    // Universal diff extraction. A provider that ships an edit as before and
    // after text instead of a patch (opencode, Claude, Codex) gets the same
    // treatment the host's own view gives it: the diff is computed from the
    // pair, so the card shows the change rather than a bare summary line.
    const editOld =
      asString(detail.oldString) ?? asString(input.oldString) ?? asString(input.old_string);
    const editNew =
      asString(detail.newString) ?? asString(input.newString) ?? asString(input.new_string);
    const computedEditDiff: string | undefined =
      (rawName === "edit" || detailType === "edit") &&
      (editOld !== undefined || editNew !== undefined)
        ? buildUnifiedDiffText(editOld ?? "", editNew ?? "") || undefined
        : undefined;
    const providerDiff: string | undefined =
      (typeof detail.unifiedDiff === "string" ? detail.unifiedDiff : undefined) ||
      (typeof detail.diff === "string" ? detail.diff : undefined) ||
      extractStringProp(output, "diff") ||
      undefined;
    const diff: string | undefined = providerDiff || computedEditDiff;
    // A read that began mid-file reports where. The first line is 1.
    const readOffset = typeof detail.offset === "number" ? detail.offset : undefined;
    const startLine =
      (rawName === "read" || detailType === "read") && readOffset !== undefined && readOffset >= 1
        ? Math.floor(readOffset)
        : undefined;

    // A tool that answers with content blocks carries its prose in
    // `content[0].text`. That text is allowed to be empty — a `hub wait` job
    // snapshot puts everything in `details` and nothing in the text — so there
    // is deliberately no stringify fallback here: a card renders from its typed
    // record instead. Stringifying the envelope is what printed raw JSON.
    const outputText: string | undefined =
      typeof output === "string" ? output : extractToolText(output);
    // A failed call can carry its message beside the detail rather than in it,
    // which left the card saying the command printed nothing.
    const errorText =
      data.status === "failed" && typeof data.error === "string" && data.error.trim()
        ? data.error
        : undefined;
    const durationMs =
      typeof detail.durationMs === "number" ? detail.durationMs : extractEvalDuration(output);
    let toolKind: ToolCallKind = "bash";
    const plan = parsePlan(rawName, detail, data.metadata, data.status);
    let hub: HubData | undefined;
    let mcp: McpToolData | undefined;
    let subagent: ToolCalloutData["subagent"];
    let paseo: PaseoToolData | undefined;
    let github: GitHubToolData | undefined;
    let evalCells: EvalCell[] = [];
    let askQuestions: AskQuestionData[] = [];
    let title = data.name || "tool";

    const isGitHubTool =
      rawName === "github" ||
      detailType === "github" ||
      filePath === "xd://github" ||
      filePath?.startsWith("xd://github/") === true;
    const isGitCommand =
      rawName === "git" || detailType === "git" || /^\s*git(?:\.exe)?(?:\s|$)/i.test(command ?? "");

    if (isGitHubTool) {
      toolKind = "github";
      // A device call is a write: `content` is the request, and the tool's own
      // result text is the reply. They are read separately here because the
      // generic `code` extraction prefers whichever it finds first, which drew
      // the request twice and the answer never.
      const request = asString(input.content) ?? asString(detail.content);
      const reply = outputText && outputText !== request ? outputText : undefined;
      github = buildGitHubData(request, reply);
      title = github
        ? [github.op, github.repo, github.subject].filter(Boolean).join(" ")
        : "GitHub";
    } else if (isGitCommand) {
      toolKind = "git";
      title = command ? `$ ${command.trim().replace(/\s+/g, " ")}` : "Git command";
    } else if (rawName === "read" || detailType === "read") {
      toolKind = "read";
      title = filePath ? filePath.split(/[/\\]/).pop() || filePath : "Read file";
    } else if (rawName === "write" || detailType === "write") {
      toolKind = "write";
      title = filePath ? filePath.split(/[/\\]/).pop() || filePath : "Write file";
    } else if (rawName === "edit" || detailType === "edit") {
      toolKind = "edit";
      title = filePath ? filePath.split(/[/\\]/).pop() || filePath : "Edit file";
    } else if (classifyShellTool(rawName, detailType)) {
      toolKind = classifyShellTool(rawName, detailType) ?? "bash";
      title = command ? `$ ${command.trim().replace(/\s+/g, " ")}` : "Execute command";
    } else if (rawName === "thinking") {
      toolKind = "thinking";
      title = "Reasoning Process";
    } else if (
      rawName === "create_agent" ||
      rawName === "list_providers" ||
      rawName === "list_models" ||
      rawName === "get_agent_activity" ||
      rawName === "send_agent_prompt" ||
      rawName === "get_agent_status"
    ) {
      toolKind = "paseo";
      title = `Paseo: ${rawName}`;
      paseo = buildPaseoData(rawName, input, outputText, durationMs);
    } else if (rawName.startsWith("mcp__") || rawName === "mcp") {
      toolKind = "mcp";
      title = rawName.replace(/^mcp__/, "").replace(/__/g, " / ");
      mcp = buildMcpData(rawName, input, output, durationMs);
    } else if (plan) {
      toolKind = "plan";
      title = planTitle(plan.text);
    } else if (isAskTool(rawName)) {
      toolKind = "ask";
      askQuestions = applyAnswers(parseAskQuestions(input), [detail, output], outputText);
      if (rawName === "request_user_input") {
        const questions = parseCodexQuestionMetadata(data.metadata);
        if (questions.length) askQuestions = questions;
      }
      if (!askQuestions.length && codexAsk.questions.length) askQuestions = codexAsk.questions;
      const first = askQuestions[0];
      const lead = first?.question || first?.header || "User Decision";
      title = askQuestions.length > 1 ? `${lead} (+${askQuestions.length - 1} more)` : lead;
    } else if (rawName === "hub") {
      toolKind = "hub";
      title = `Hub: ${String(input.op || "operation")}`;
      hub = buildHubData(input, outputText, output);
    } else if (rawName === "eval") {
      toolKind = "eval";
      evalCells = extractEvalCells(detail, input, output);
      const cellTitle = evalCells.find((cell) => cell.title)?.title;
      title = cellTitle ? `Eval: ${cellTitle}` : "Eval Kernel";
    } else if (rawName === "task") {
      toolKind = "task";
      subagent = buildSubagentBatch(input);
      const count = subagent?.agents.length ?? 0;
      title =
        count === 1 ? (subagent?.agents[0]?.name ?? "Subagent") : `${count || "No"} subagents`;
    }

    const exitCodeCandidate =
      typeof detail.exitCode === "number"
        ? detail.exitCode
        : typeof detail.code === "number"
          ? detail.code
          : undefined;

    return {
      id: data.callId ?? runKey,
      tool: toolKind,
      title,
      status:
        data.status === "running" ? "running" : data.status === "failed" ? "failed" : "completed",
      filePath,
      // Keep the full command available when the single-line header is collapsed.
      command,
      language:
        toolKind === "bash" || toolKind === "shell" || toolKind === "git"
          ? "bash"
          : languageFromPath(filePath),
      // A github card reads its typed record; leaving `code` and `output` set
      // would draw the request and the reply a second time.
      code: toolKind === "github" ? undefined : code,
      startLine,
      diff,
      diffComputed: !providerDiff && computedEditDiff !== undefined ? true : undefined,
      editNewText: !providerDiff && computedEditDiff !== undefined ? editNew : undefined,
      output: toolKind === "github" || evalCells.length > 0 ? undefined :
        (toolKind === "ask" ? codexAsk.transcript || askTranscript(detail, outputText) : outputText) || errorText,
      cells: evalCells.length > 0 ? evalCells : undefined,
      askQuestions: askQuestions.length > 0 ? askQuestions : undefined,
      plan,
      askTranscript: askQuestions.length === 0 ? codexAsk.transcript : undefined,
      // The first question, for the code that predates several per call.
      askOptions: askQuestions[0]?.options.length ? askQuestions[0].options : undefined,
      askAnswer: askQuestions[0]?.answers.length ? askQuestions[0].answers : undefined,
      exitCode: exitCodeCandidate,
      durationMs,
      hub,
      subagent,
      mcp,
      paseo,
      github,
    };
  }, [data, runKey, codexAsk.questions, codexAsk.transcript]);

  useEffect(() => {
    if (calloutData.plan) {
      rememberPlan(agentId, calloutData.id, calloutData.plan);
      if (workspaceId) updatePlanPreview(workspaceId, calloutData.id, calloutData.plan, agentId);
    }
  }, [agentId, workspaceId, calloutData.id, calloutData.plan]);

  // The dock has no access to the job manager, so the timeline is its only
  // source: every job snapshot that passes through a card is republished, and
  // the store drops the agent's entry once a snapshot reports nothing running.
  const hubData = calloutData.hub;
  useEffect(() => {
    if (!hubData || hubData.kind !== "jobs") return;
    publishHubSnapshot(agentId, {
      at: timestamp.getTime(),
      running: hubData.data.jobs.filter((job) => job.status === "running"),
      agents: hubData.data.agents ?? [],
    });
  }, [hubData, agentId]);

  const isExpanded = startsExpanded(calloutData, preferences.startCollapsedKinds);

  useRunMember(
    agentId,
    runKey,
    toolCardId(data.callId),
    timestamp.getTime(),
    {
      kind: calloutData.tool === "plan" ? "plan" : collapseKind(calloutData.tool),
      status: calloutData.status === "completed" ? "done" : calloutData.status,
    },
    preferences.cardRunBar && !codexAsk.hidden,
  );
  // A card still going stays drawn under the bar of its closed run.
  const runClosed =
    useRunView(agentId, runKey)?.closed === true &&
    preferences.cardRunBar &&
    calloutData.status !== "running";

  // The daemon side owns the shell, so revealing a file is one RPC. A path the
  // daemon cannot stat answers with an error the press simply ignores.
  const openPath = usePathOpener(cwd, workspaceId, preferences.pathOpens);
  const handleRevealPath = useCallback(
    (path: string, kind?: PathKind) => openPath(path, kind),
    [openPath],
  );

  // Only a read or write of an image asks the daemon for bytes; the hook
  // itself refuses every other path, so a code read costs no RPC.
  // A diff built from old and new text knows the change but not its place in
  // the file, so the daemon is asked where the written text sits.
  const editLine = useEditAnchor(
    calloutData.filePath,
    cwd ?? null,
    calloutData.editNewText,
    calloutData.status === "completed",
  );

  const imageFile = useImageFile(
    calloutData.tool === "read" || calloutData.tool === "write" ? calloutData.filePath : undefined,
    cwd,
  );

  if (codexAsk.hidden) return null;

  if (runClosed) {
    return (
      <View {...runRowProps(runKey)}>
        <RunBar agentId={agentId} cardKey={runKey} enabled rule={preferences.cardRunCollapse} startCollapsed={preferences.startCollapsedKinds} tokens={tokens} />
      </View>
    );
  }

  return (
    <View {...runRowProps(runKey)} nativeID={data.callId ? `refined-outline:${agentId}:${data.callId}` : undefined}>
      <RunBar agentId={agentId} cardKey={runKey} enabled={preferences.cardRunBar} rule={preferences.cardRunCollapse} startCollapsed={preferences.startCollapsedKinds} tokens={tokens} />
      <ToolCallout
        data={calloutData}
        revealKey={data.callId ? `${agentId}:${data.callId}` : undefined}
        planAgentId={agentId}
        onOpenPlan={workspaceId && calloutData.plan ? () => openPlanPreview(workspaceId, calloutData.id, calloutData.plan!, agentId) : undefined}
        tokens={tokens}
        stateKey={preferences.cardRunBar ? runKey : undefined}
        defaultExpanded={isExpanded}
        autoCollapse={
          preferences.autoCollapseKinds.length > 0
            ? { kinds: preferences.autoCollapseKinds, minLines: preferences.autoCollapseMinLines }
            : undefined
        }
        onRevealPath={handleRevealPath}
        imageFile={imageFile}
        editLine={editLine}
        cwd={cwd}
        shellMaxLines={preferences.shellMaxLines}
        codeMaxLines={preferences.codeMaxLines}
      />
      <TimelineTailHub
        agentId={agentId}
        tokens={tokens}
        itemKey={`tool:${data.callId ?? calloutData.title}:${timestamp.getTime()}`}
        at={timestamp.getTime()}
        kind="tool"
      />
    </View>
  );
}

export function LiveReasoningRenderer({
  agentId,
  item,
  theme,
  timestamp,
}: PluginTimelineItemProps<LiveReasoningPayload>) {
  const preferences = useEnhancerPreferences();
  // Traces stamped in the same second share a timestamp, so a finished one is
  // told apart by its text. A streaming one keeps a key that holds still.
  const runKey =
    item.data.phase === "streaming"
      ? `reasoning:${timestamp.getTime()}`
      : `${reasoningCardId(item.data.text)}:${timestamp.getTime()}`;
  useRunMember(
    agentId,
    runKey,
    reasoningCardId(item.data.text),
    timestamp.getTime(),
    { kind: "thinking", status: item.data.phase === "streaming" ? "running" : "done" },
    preferences.cardRunBar,
  );
  const runClosed =
    useRunView(agentId, runKey)?.closed === true &&
    preferences.cardRunBar &&
    item.data.phase !== "streaming";
  const tokens = useMemo(
    () => buildThemeTokens(theme.colors, preferences),
    [theme.colors, preferences],
  );
  useSelectionActions(tokens, preferences.selectionActions);
  usePointerGlow(preferences.pointerGlow);
  useFrostedGlass(preferences.frostedGlass);
  const data = item.data;
  // The host owns the reveal cadence, so streamed reasoning animates the same
  // way it does in the native timeline instead of appearing in whole blocks.
  const revealed = useRevealedText(
    data.text || "",
    data.phase === "streaming" ? "streaming" : "complete",
  );

  const reasoningData: ReasoningTraceData = useMemo(() => {
    const rawText = revealed;
    // Split into paragraphs or steps if separated. Codex sends its summary
    // headings back to back with no blank line (`**A****B**`), then once more
    // as the finished summary, one per line (`**A**\n**B**`). A closing and an
    // opening bold marker that touch, or sit on adjacent lines, end a paragraph.
    const paragraphs = rawText.replace(/\*\*\n?\*\*/g, "**\n\n**").split("\n\n").filter(Boolean);
    const seen = new Set<string>();
    // No fabricated title: slicing the first 60 characters of the body cut
    // words in half and then repeated the same text underneath. A paragraph
    // that is only a bold line is the provider's own heading, so it titles
    // the paragraph after it.
    // The final paragraph is the one still being written, so it reads as
    // active while streaming. That is what advances the timeline rail one
    // tick at a time instead of lighting the whole thing up at once.
    const streaming = data.phase === "streaming";
    const blocks: { title?: string; content: string }[] = [];
    let heading: string | undefined;
    for (const p of paragraphs) {
      const bold = /^\*\*([^*\n]+)\*\*$/.exec(p.trim());
      if (bold) {
        // The finished summary repeats the headings that streamed before it.
        const title = bold[1]?.trim() ?? "";
        if (seen.has(title)) continue;
        seen.add(title);
        if (heading !== undefined) blocks.push({ title: heading, content: "" });
        heading = bold[1]?.trim();
      } else {
        blocks.push({ title: heading, content: p });
        heading = undefined;
      }
    }
    if (heading !== undefined) blocks.push({ title: heading, content: "" });
    const steps = blocks.map((block, idx) => ({
      id: `live-step-${idx}`,
      number: idx + 1,
      status:
        streaming && idx === blocks.length - 1 ? ("active" as const) : ("completed" as const),
      ...(block.title ? { title: block.title } : {}),
      content: block.content,
    }));

    return {
      id: "live-reasoning",
      agentModel: "",
      durationMs: 0,
      totalTokens: Math.round(rawText.length / 4),
      status: data.phase === "streaming" ? "thinking" : "completed",
      steps:
        steps.length > 0
          ? steps
          : [
              {
                id: "step-1",
                number: 1,
                title: "Thought Process",
                status: "completed" as const,
                content: rawText,
              },
            ],
    };
  }, [data, revealed]);

  if (runClosed) {
    return (
      <View {...runRowProps(runKey)}>
        <RunBar agentId={agentId} cardKey={runKey} enabled rule={preferences.cardRunCollapse} startCollapsed={preferences.startCollapsedKinds} tokens={tokens} />
      </View>
    );
  }

  return (
    <View {...runRowProps(runKey)}>
      <RunBar agentId={agentId} cardKey={runKey} enabled={preferences.cardRunBar} rule={preferences.cardRunCollapse} startCollapsed={preferences.startCollapsedKinds} tokens={tokens} />
      <ReasoningTrace
        data={reasoningData}
        tokens={tokens}
        stateKey={preferences.cardRunBar ? runKey : undefined}
        defaultExpanded={
          !preferences.startCollapsedKinds.includes("thinking") && data.phase === "streaming"
        }
        autoCollapse={preferences.autoCollapseKinds.includes("thinking")}
      />
    </View>
  );
}

export function LiveTodoRenderer({
  agentId,
  item,
  theme,
  timestamp,
}: PluginTimelineItemProps<LiveTodoPayload>) {
  const preferences = useEnhancerPreferences();
  useRunMember(
    agentId,
    runItemKey("todo", JSON.stringify(item.data.items), timestamp.getTime()),
    undefined,
    timestamp.getTime(),
    undefined,
    preferences.cardRunBar,
  );
  const tokens = useMemo(
    () => buildThemeTokens(theme.colors, preferences),
    [theme.colors, preferences],
  );
  useSelectionActions(tokens, preferences.selectionActions);
  usePointerGlow(preferences.pointerGlow);
  useFrostedGlass(preferences.frostedGlass);
  const data = item.data;

  const taskListData: TaskListData = useMemo(() => {
    const tasks: TaskItemData[] = (data.items || []).map((task, idx) => ({
      id: typeof task.id === "string" ? task.id : `todo-${idx}`,
      title: typeof task.text === "string" ? task.text : "Untitled task",
      phase: "Execution",
      status:
        task.completed === true
          ? "completed"
          : task.status === "in_progress"
            ? "in_progress"
            : "pending",
    }));

    return {
      id: "live-todo",
      phaseName: "Checklist Progress",
      tasks,
    };
  }, [data]);

  return (
    <View {...runRowProps(runItemKey("todo", JSON.stringify(item.data.items), timestamp.getTime()))}>
      <TaskList data={taskListData} tokens={tokens} />
    </View>
  );
}

export interface LiveAssistantPayload {
  text: string;
}

/**
 * The assistant's own reply, drawn with the plugin's markdown renderer.
 *
 * The host's renderer carries a pipeline this plugin cannot import — mermaid,
 * images, its own file-path links — so `assistantMarkdown` exists to hand the
 * turn back when a reply needs any of that.
 */
export function LiveAssistantRenderer({
  agentId,
  item,
  theme,
  timestamp,
}: PluginTimelineItemProps<LiveAssistantPayload>) {
  const preferences = useEnhancerPreferences();
  const tokens = useMemo(
    () => buildThemeTokens(theme.colors, preferences),
    [theme.colors, preferences],
  );
  useSelectionActions(tokens, preferences.selectionActions);
  usePointerGlow(preferences.pointerGlow);
  useFrostedGlass(preferences.frostedGlass);

  // Replacing the reply costs the host's footer, which the stream layout hangs
  // off an `assistant_message` item that no longer exists. Rebuild it where the
  // host puts it: under the newest message, once, not under every reply.
  const itemKey = `assistant:${timestamp.getTime()}`;
  const isTail = useIsTimelineTail(itemKey);
  const runKey = runItemKey("assistant", item.data.text, timestamp.getTime());
  useRunMember(agentId, runKey, undefined, timestamp.getTime(), undefined, preferences.cardRunBar);

  // Job results, IRC relays and reminders arrive as replies because the host
  // files any unclaimed `custom` message under this item kind. They are not
  // the model's words, so they are drawn as a card, not as prose.
  const envelope = useMemo(() => parseSystemEnvelope(item.data.text), [item.data.text]);

  // A path in inline code reveals the same way a tool card's file name does.
  // Without a working directory a relative path has nothing to resolve against.
  const cwd = useAgent(agentId, (agent) => agent.cwd);
  const workspaceId = useAgent(agentId, (agent) => agent.workspaceId);
  const handleRevealPath = usePathOpener(cwd, workspaceId, preferences.pathOpens);

  return (
    <View {...runRowProps(runKey)}>
      {envelope ? (
        <SystemCard envelope={envelope} tokens={tokens} />
      ) : (
        <RevealPathContext.Provider value={cwd ? handleRevealPath : null}>
          <MarkdownView
            text={item.data.text}
            tokens={tokens}
            variant={preferences.markdownVariant}
            marks={preferences.highlightMarks}
          />
        </RevealPathContext.Provider>
      )}
      {isTail && !envelope ? (
        <AssistantFooter text={item.data.text} at={timestamp} tokens={tokens} />
      ) : null}
      <TimelineTailHub
        agentId={agentId}
        tokens={tokens}
        itemKey={itemKey}
        at={timestamp.getTime()}
        kind="reply"
      />
    </View>
  );
}

/**
 * The host draws a `notification` or `error` item as bare text with an icon,
 * which reads as a different product beside the plugin's callouts. Both carry
 * only a level and a message, so the card is a badge plus that message.
 */
export function LiveNoticeRenderer({
  agentId,
  item,
  theme,
  timestamp,
}: PluginTimelineItemProps<LiveNoticePayload>) {
  const preferences = useEnhancerPreferences();
  useRunMember(
    agentId,
    runItemKey("notice", item.data.message, timestamp.getTime()),
    undefined,
    timestamp.getTime(),
    undefined,
    preferences.cardRunBar,
  );
  const tokens = useMemo(
    () => buildThemeTokens(theme.colors, preferences),
    [theme.colors, preferences],
  );
  useSelectionActions(tokens, preferences.selectionActions);
  usePointerGlow(preferences.pointerGlow);
  useFrostedGlass(preferences.frostedGlass);
  const data = item.data;
  const level = data.level === "warning" || data.level === "error" ? data.level : "info";

  const noticeData: NoticeCalloutData = useMemo(
    () => ({
      id: `notice-${data.message.length}-${level}`,
      level,
      message: data.message,
      ...(data.fatal ? { fatal: true } : {}),
    }),
    [data.message, data.fatal, level],
  );

  return (
    <View {...runRowProps(runItemKey("notice", item.data.message, timestamp.getTime()))}>
      <NoticeCallout data={noticeData} tokens={tokens} />
    </View>
  );
}

export interface LiveAgentMessagePayload {
  senderId: string;
  senderTitle?: string;
  text: string;
}

/** Strips Paseo's trailing `<paseo-message .../>` delivery marker, which labels the text before it. */
function agentMessageBody(text: string): string {
  return text.replace(/\s*<paseo-message\b[^>]*\/>\s*$/, "").trim();
}

/**
 * A message another agent sent (`paseo agent send`, finish notices). The host would draw it as a
 * user bubble, which reads as something the reader typed; it is harness traffic, so it takes the
 * Agent card: the sender's current name in the header, the message below it.
 */
export function LiveAgentMessageRenderer({
  agentId,
  item,
  theme,
  timestamp,
}: PluginTimelineItemProps<LiveAgentMessagePayload>) {
  const preferences = useEnhancerPreferences();
  const runKey = runItemKey("notice", item.data.text, timestamp.getTime());
  useRunMember(agentId, runKey, undefined, timestamp.getTime(), undefined, preferences.cardRunBar);
  const tokens = useMemo(
    () => buildThemeTokens(theme.colors, preferences),
    [theme.colors, preferences],
  );
  useSelectionActions(tokens, preferences.selectionActions);
  usePointerGlow(preferences.pointerGlow);
  useFrostedGlass(preferences.frostedGlass);
  // The title sent with the message can be stale; the live agent's name is preferred.
  const liveTitle = useAgent(item.data.senderId, (agent) => agent.title);
  const sender =
    item.data.senderId === agentId
      ? "This agent"
      : liveTitle || item.data.senderTitle || `Agent ${item.data.senderId.slice(0, 8)}`;
  const envelope: SystemEnvelope = useMemo(
    () => ({ kind: "message", title: sender, chips: [], body: agentMessageBody(item.data.text), failed: false }),
    [sender, item.data.text],
  );
  return (
    <View {...runRowProps(runKey)}>
      <SystemCard envelope={envelope} tokens={tokens} />
    </View>
  );
}

export interface LiveUserMessagePayload {
  text: string;
  images?: string[];
  /** The host's own id for this message, when the provider gave one. */
  messageId?: string;
}

/**
 * Usage is reported on the agent, not on the timeline item, so it is read from
 * the live agent handle while the turn runs and frozen once the agent leaves
 * `running`. A turn this client never observed live has no recoverable usage,
 * so its footer is omitted rather than filled with the current session total.
 */
const LIVE_WINDOW_MS = 5 * 60 * 1000;

export function LiveUserMessageRenderer({
  item,
  theme,
  agentId,
  timestamp,
}: PluginTimelineItemProps<LiveUserMessagePayload>) {
  const preferences = useEnhancerPreferences();
  const matchesAsk = useIsCodexAskReply(agentId, item.data.text);
  const hiddenPlan = useHiddenPlanMessage(agentId, item.data.messageId, item.data.text, Boolean(item.data.images?.length));
  const hiddenAskReply = (matchesAsk || hiddenPlan) && !item.data.images?.length;
  useEffect(() => {
    if (hiddenAskReply) noteCodexAskReply(agentId, item.data.messageId, item.data.text);
  }, [hiddenAskReply, agentId, item.data.messageId, item.data.text]);
  const tokens = useMemo(
    () => buildThemeTokens(theme.colors, preferences),
    [theme.colors, preferences],
  );
  useSelectionActions(tokens, preferences.selectionActions);
  usePointerGlow(preferences.pointerGlow);
  useFrostedGlass(preferences.frostedGlass);
  useRunMember(
    agentId,
    runItemKey("user", item.data.text, timestamp.getTime()),
    undefined,
    timestamp.getTime(),
    undefined,
    preferences.cardRunBar && !hiddenAskReply,
  );
  const paseo = usePaseo();
  const handle = useMemo(() => paseo.agents.ref(agentId), [paseo, agentId]);

  // Decided once, on mount: a replayed turn must not borrow later figures.
  const observedLive = useMemo(
    () => Date.now() - timestamp.getTime() < LIVE_WINDOW_MS,
    [timestamp],
  );

  const snapshot = useAgent(agentId, (agent) => ({
    status: agent.status,
    updatedAt: agent.updatedAt,
  }));
  const running = snapshot?.status === "running";

  const [usage, setUsage] = useState<TurnUsage | null>(null);
  const [frozen, setFrozen] = useState(false);

  useEffect(() => {
    if (!observedLive || frozen) return;
    let cancelled = false;
    handle
      .refresh()
      .then((result) => {
        if (cancelled || !result) return;
        const next = result.agent.lastUsage;
        if (next) setUsage(next);
        // The turn has settled, so this reading is final.
        if (next && !running) setFrozen(true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [handle, observedLive, frozen, running, snapshot?.updatedAt]);

  // The same envelopes reach this item kind on some hosts and on history
  // replay. A job result is not something the user said, so it never takes the
  // user bubble.
  const envelope = useMemo(() => parseSystemEnvelope(item.data.text), [item.data.text]);

  if (hiddenAskReply) return null;

  return (
    <View {...surfaceProps(runRowProps(runItemKey("user", item.data.text, timestamp.getTime())), promptRowAnchor(item.data.messageId))}>
      {envelope ? (
        <SystemCard envelope={envelope} tokens={tokens} />
      ) : (
        <UserMessage
          text={item.data.text}
          images={item.data.images}
          timestamp={timestamp}
          tokens={tokens}
          maxLines={preferences.promptMaxLines}
          usage={observedLive ? usage : null}
          pending={running && !frozen}
        />
      )}
    </View>
  );
}
