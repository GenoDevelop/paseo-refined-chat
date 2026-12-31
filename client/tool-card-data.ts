import { fileHighlightLanguage } from "../shared/highlight-languages";
import { parsePlan, planTitle } from "./plan";
import { buildUnifiedDiffText } from "./components/diff-text";
import { buildHubData } from "./hub-details";
import {
  applyAnswers,
  askTranscript,
  isAskTool,
  parseAskQuestions,
  parseCodexQuestionMetadata,
} from "./ask-question";
import { buildGitHubData } from "./github-request";
import { classifyShellTool } from "./tool-kind";
import { extractToolText } from "./tool-text";
import type {
  ToolCalloutData,
  ToolCallKind,
  EvalCell,
  HubData,
  McpToolData,
  PaseoToolData,
  GitHubToolData,
  AskQuestionData,
} from "../shared/contracts";

export interface LiveToolCallPayload {
  name: string;
  status: string;
  detail?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  callId?: string;
  error?: string | null;
  phase?: string;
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
      if (!cell || typeof cell !== "object") return null;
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
      output: extractToolText(output),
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
  status: string,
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
      status:
        status === "running" || status === "canceled" || status === "failed" ? status : "created",
    },
  };
}

export function languageFromPath(filePath?: string): string | undefined {
  const clean = filePath?.replace(/(?::\d+(?::\d+)?|[?#].*)$/, "");
  return fileHighlightLanguage(clean) ?? undefined;
}

/** Normalize provider-specific arguments and results before rendering the card. */
export function toolCardData(
  data: LiveToolCallPayload,
  runKey: string,
  codexAsk: { questions: AskQuestionData[]; transcript?: string } = { questions: [] },
  mode: "render" | "search" = "render",
): ToolCalloutData {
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

  // Unknown providers can still identify a command explicitly. Only known
  // command runners also accept arbitrary string input as the command line.
  const shellKind = classifyShellTool(rawName, detailType);
  const gitTool = rawName === "git" || detailType === "git";
  const command =
    asString(detail.command) ||
    asString(input.command) ||
    (shellKind || gitTool ? asString(detail.input) : undefined);

  // Universal diff extraction. A provider that ships an edit as before and
  // after text instead of a patch (opencode, Claude, Codex) gets the same
  // treatment the host's own view gives it: the diff is computed from the
  // pair, so the card shows the change rather than a bare summary line.
  const editOld =
    asString(detail.oldString) ?? asString(input.oldString) ?? asString(input.old_string);
  const editNew =
    asString(detail.newString) ?? asString(input.newString) ?? asString(input.new_string);
  const computedEditDiff: string | undefined =
    mode === "render" &&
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
  let toolKind: ToolCallKind = "other";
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
  const isGitCommand = gitTool || /^\s*git(?:\.exe)?(?:\s|$)/i.test(command ?? "");

  if (isGitHubTool) {
    toolKind = "github";
    // A device call is a write: `content` is the request, and the tool's own
    // result text is the reply. They are read separately here because the
    // generic `code` extraction prefers whichever it finds first, which drew
    // the request twice and the answer never.
    const request = asString(input.content) ?? asString(detail.content);
    const reply = outputText && outputText !== request ? outputText : undefined;
    github = buildGitHubData(request, reply);
    title = github ? [github.op, github.repo, github.subject].filter(Boolean).join(" ") : "GitHub";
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
  } else if (shellKind) {
    toolKind = shellKind;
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
    paseo = buildPaseoData(rawName, input, outputText, durationMs, data.status);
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
    title = count === 1 ? (subagent?.agents[0]?.name ?? "Subagent") : `${count || "No"} subagents`;
  } else if (command && (!detailType || detailType === "unknown")) {
    toolKind = "shell";
    title = `$ ${command.trim().replace(/\s+/g, " ")}`;
  }

  // A write response can be a short acknowledgement. Its input, including
  // an intentionally empty string, is the source the card should display.
  const source = extractStringProp(detail, "content") ?? extractStringProp(input, "content");
  const failedResult =
    data.status === "failed" &&
    outputText &&
    outputText !== diff &&
    (toolKind === "edit" ||
      ((toolKind === "read" || toolKind === "write") && outputText !== source));
  const error = errorText ?? (failedResult ? outputText : undefined);
  const shell = toolKind === "bash" || toolKind === "shell" || toolKind === "git";
  const code =
    shell || toolKind === "github" || toolKind === "other"
      ? undefined
      : toolKind === "eval"
        ? evalCells.length
          ? undefined
          : (asString(detail.code) ?? asString(input.content))
        : toolKind === "read"
          ? (extractToolText(detail.content) ?? outputText)
          : (source ?? outputText);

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
      data.status === "running" || data.status === "canceled" || data.status === "failed"
        ? data.status
        : "completed",
    filePath,
    // Keep the full command available when the single-line header is collapsed.
    command,
    language: shell ? "bash" : languageFromPath(filePath),
    code: code === error ? undefined : code,
    error,
    startLine,
    diff,
    diffComputed: !providerDiff && computedEditDiff !== undefined ? true : undefined,
    editNewText: !providerDiff && computedEditDiff !== undefined ? editNew : undefined,
    output:
      toolKind === "github" || evalCells.length > 0
        ? undefined
        : toolKind === "ask"
          ? codexAsk.transcript || askTranscript(detail, outputText)
          : outputText,
    cells: evalCells.length > 0 ? evalCells : undefined,
    askQuestions: askQuestions.length > 0 ? askQuestions : undefined,
    plan,
    askTranscript: askQuestions.length === 0 ? codexAsk.transcript : undefined,
    // The first question, for the code that predates several per call.
    askOptions: askQuestions[0]?.options.length ? askQuestions[0].options : undefined,
    askAnswer: askQuestions[0]?.answers.length ? askQuestions[0].answers : undefined,
    exitCode: shell ? exitCodeCandidate : undefined,
    durationMs,
    hub,
    subagent,
    mcp,
    paseo,
    github,
  };
}

/** Cards without the expected typed payload render their raw result instead. */
export function hasTypedToolBody(data: ToolCalloutData): boolean {
  return (
    (data.tool === "plan" && Boolean(data.plan)) ||
    data.tool === "bash" ||
    data.tool === "shell" ||
    data.tool === "git" ||
    data.tool === "github" ||
    data.tool === "thinking" ||
    data.tool === "read" ||
    data.tool === "write" ||
    data.tool === "edit" ||
    data.tool === "eval" ||
    (data.tool === "mcp" && Boolean(data.mcp)) ||
    (data.tool === "ask" && Boolean(data.askQuestions?.length || data.askTranscript)) ||
    (data.tool === "task" && Boolean(data.subagent)) ||
    (data.tool === "hub" && Boolean(data.hub)) ||
    (data.tool === "paseo" && Boolean(data.paseo))
  );
}

/** Suppress a separate error only if the visible body already contains it. */
export function separateCardError(data: ToolCalloutData): string | undefined {
  const { error, output, shell } = data;
  if (!error) return;
  if (!hasTypedToolBody(data)) return error === output ? undefined : error;
  switch (data.tool) {
    case "bash":
    case "shell":
    case "git":
      if (error === (shell?.stdout || output) || error === shell?.stderr) return;
      break;
    case "eval":
      if (data.cells ? data.cells.some((cell) => error === cell.output) : error === output) return;
      break;
    case "mcp":
      if (error === data.mcp?.error || error === data.mcp?.result) return;
      break;
    case "thinking":
      if (error === (data.thinking?.text || data.code || output)) return;
      break;
    case "ask":
      if (!data.askQuestions?.length && error === data.askTranscript) return;
      break;
  }
  return error;
}
