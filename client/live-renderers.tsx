import { toolCardData, type LiveToolCallPayload } from "./tool-card-data";
export { extractErrorText } from "./tool-card-data";
import type { NoticeCalloutData, ReasoningTraceData, TaskListData, TaskItemData } from "../shared/contracts";
import type { PromptImageFile } from "./prompt-images";
import { promptImagesRpc } from "../shared/prompt-images-rpc";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { collapseKind, startsExpanded } from "./tool-collapse";
import { rememberPlan, useHiddenPlanMessage } from "./plan-history";
import { openPlanPreview, updatePlanPreview } from "./plan-preview";
import { View } from "react-native";
import { useAgent, usePaseo, useRpc } from "@getpaseo/plugin/client";
import { useRevealedText } from "@getpaseo/plugin/client/react-native";
import type { PluginTimelineItemProps } from "@getpaseo/plugin/client";
import { buildThemeTokens } from "./components/theme-tokens";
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
import { publishHubSnapshot } from "./hub-activity";
import { useAgentPathOpener, usePathOpener } from "./path-opener";
import type { PathKind } from "./components/markdown/file-path";
import { MarkdownView, RevealPathContext } from "./components/markdown/markdown-view";
import { TimelineTailHub } from "./components/hub-live";
import { AssistantFooter } from "./components/turn-footer";
import { SystemCard } from "./components/system-card";
import { parseSystemEnvelope } from "./system-envelope";
import { useIsTimelineTail } from "./timeline-tail";
import { itemKey as runItemKey, reasoningCardId, runRowProps, toolCardId, useCardHidden, useRunMember, useRunView } from "./card-runs";
import { RunBar } from "./components/run-bar";
import { noteCodexAskReply, useCodexAsk, useIsCodexAskReply } from "./codex-ask";
import { useImageFile } from "./image-file";
import { useEditAnchor } from "./edit-anchor";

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
  const stateKey = JSON.stringify([agentId, "tool", data.callId || runKey]);

  const calloutData = useMemo(
    () => toolCardData(data, runKey, { questions: codexAsk.questions, transcript: codexAsk.transcript }),
    [data, runKey, codexAsk.questions, codexAsk.transcript],
  );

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
      status: calloutData.status === "running" || calloutData.status === "failed" ? calloutData.status : "done",
    },
    preferences.cardRunBar && !codexAsk.hidden,
  );
  // A card still going stays drawn under the bar of its closed run.
  const runClosed =
    useRunView(agentId, runKey, preferences.cardRunBar)?.closed === true &&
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
    calloutData.status === "completed" && (calloutData.tool === "read" || calloutData.tool === "write")
      ? calloutData.filePath
      : undefined,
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
        key={stateKey}
        data={calloutData}
        revealKey={data.callId ? `${agentId}:${data.callId}` : undefined}
        planAgentId={agentId}
        onOpenPlan={workspaceId && calloutData.plan ? () => openPlanPreview(workspaceId, calloutData.id, calloutData.plan!, agentId) : undefined}
        tokens={tokens}
        stateKey={stateKey}
        rememberAutomatic={preferences.cardRunBar}
        defaultExpanded={isExpanded}
        autoCollapse={
          preferences.autoCollapseKinds.length > 0
            ? { kinds: preferences.autoCollapseKinds, minLines: preferences.autoCollapseMinLines }
            : undefined
        }
        onRevealPath={handleRevealPath}
        imageFile={calloutData.status === "completed" ? imageFile : undefined}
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

export function LiveReasoningRenderer(props: PluginTimelineItemProps<LiveReasoningPayload>) {
  const { agentId, item, timestamp } = props;
  const { cardRunBar } = useEnhancerPreferences();
  const streaming = item.data.phase === "streaming";
  const runKey = reasoningCardId(agentId, timestamp.getTime(), streaming ? "" : item.data.text);
  const hidden = useCardHidden(runKey, cardRunBar && !streaming);
  if (hidden) return null;
  return <VisibleReasoning {...props} runKey={runKey} />;
}

function VisibleReasoning({
  agentId,
  item,
  theme,
  timestamp,
  runKey,
}: PluginTimelineItemProps<LiveReasoningPayload> & { runKey: string }) {
  const preferences = useEnhancerPreferences();
  useRunMember(
    agentId,
    runKey,
    runKey,
    timestamp.getTime(),
    { kind: "thinking", status: item.data.phase === "streaming" ? "running" : "done" },
    preferences.cardRunBar,
  );
  const runClosed =
    useRunView(agentId, runKey, preferences.cardRunBar)?.closed === true &&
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
        stateKey={JSON.stringify([agentId, "reasoning", runKey])}
        rememberAutomatic={preferences.cardRunBar}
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
  const isTail = useIsTimelineTail(agentId, itemKey);
  const runKey = runItemKey("assistant", item.data.text, timestamp.getTime());
  useRunMember(agentId, runKey, undefined, timestamp.getTime(), undefined, preferences.cardRunBar);

  // Job results, IRC relays and reminders arrive as replies because the host
  // files any unclaimed `custom` message under this item kind. They are not
  // the model's words, so they are drawn as a card, not as prose.
  const envelope = useMemo(() => parseSystemEnvelope(item.data.text), [item.data.text]);

  // A path in inline code reveals the same way a tool card's file name does.
  // Without a working directory a relative path has nothing to resolve against.
  const handleRevealPath = useAgentPathOpener(agentId, preferences.pathOpens);

  return (
    <View {...runRowProps(runKey)}>
      {envelope ? (
        <SystemCard envelope={envelope} tokens={tokens} />
      ) : (
        <RevealPathContext.Provider value={handleRevealPath}>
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

export interface LiveUserMessagePayload {
  imageFiles?: PromptImageFile[];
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
  const loadPromptImages = useRpc(promptImagesRpc);
  const { text, messageId } = item.data;
  const needsHistory = !!messageId && !item.data.images?.length && !item.data.imageFiles?.length && text.length <= 65536;
  const promptTime = timestamp.getTime();
  const identity = useMemo(() => ({ agentId, messageId, text, timestamp: promptTime }), [agentId, messageId, text, promptTime]);
  const [recovery, setRecovery] = useState<{ identity: typeof identity; files: PromptImageFile[] }>();
  const current = recovery?.identity === identity ? recovery : undefined;
  const officialImages = needsHistory ? current?.files : undefined;
  useEffect(() => {
    if (!needsHistory) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function load(attempt: number) {
      try {
        const result = await loadPromptImages(identity);
        if (cancelled) return;
        if (!result.matched && attempt < 3 && Date.now() - promptTime < 60000) {
          timer = setTimeout(() => void load(attempt + 1), 2000);
          return;
        }
        // Avoid a second paint for the common text-only case.
        if (result.imageFiles.length || !text.trim()) setRecovery({ identity, files: result.imageFiles });
      } catch {
        if (!cancelled && !text.trim()) setRecovery({ identity, files: [] });
      }
    }
    void load(0);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [identity, needsHistory, promptTime, text, loadPromptImages]);
  const preferences = useEnhancerPreferences();
  const matchesAsk = useIsCodexAskReply(agentId, item.data.text);
  const hiddenPlan = useHiddenPlanMessage(agentId, item.data.messageId, item.data.text, Boolean(item.data.images?.length || item.data.imageFiles?.length || officialImages?.length));
  const hiddenAskReply = (matchesAsk || hiddenPlan) && !item.data.images?.length && !item.data.imageFiles?.length && !officialImages?.length;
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

  // Decide once per prompt. Older history has no turn-specific usage and
  // should not subscribe to the agent's updates as new replies stream.
  const observedLive = useMemo(() => Date.now() - promptTime < LIVE_WINDOW_MS, [identity]);

  // The same envelopes reach this item kind on some hosts and on history
  // replay. A job result is not something the user said, so it never takes the
  // user bubble.
  const envelope = useMemo(() => parseSystemEnvelope(item.data.text), [item.data.text]);

  if (hiddenAskReply) return null;
  const prompt = {
    text,
    imageFiles: item.data.imageFiles?.length ? item.data.imageFiles : officialImages,
    attachmentPending: needsHistory && !current,
    images: item.data.images,
    timestamp,
    tokens,
    maxLines: preferences.promptMaxLines,
  };

  return (
    <View {...surfaceProps(runRowProps(runItemKey("user", item.data.text, timestamp.getTime())), promptRowAnchor(item.data.messageId))}>
      {envelope ? (
        <SystemCard envelope={envelope} tokens={tokens} />
      ) : observedLive ? (
        <ObservedPrompt
          key={JSON.stringify([agentId, messageId, promptTime])}
          agentId={agentId}
          prompt={prompt}
        />
      ) : (
        <UserMessage {...prompt} />
      )}
    </View>
  );
}

interface UsageReading {
  usage?: TurnUsage;
  frozen: boolean;
}

function ObservedPrompt({ agentId, prompt }: {
  agentId: string;
  prompt: React.ComponentProps<typeof UserMessage>;
}) {
  const [reading, update] = useState<UsageReading>({ frozen: false });
  return (
    <>
      {!reading.frozen && <UsageObserver agentId={agentId} update={update} />}
      <UserMessage {...prompt} usage={reading.usage} pending={!reading.frozen} />
    </>
  );
}

// Unmount the subscription once the turn has reported its final usage.
function UsageObserver({ agentId, update }: { agentId: string; update: (reading: UsageReading) => void }) {
  const paseo = usePaseo();
  const handle = useMemo(() => paseo.agents.ref(agentId), [paseo, agentId]);
  const status = useAgent(agentId, (agent) => agent.status);
  const updatedAt = useAgent(agentId, (agent) => agent.updatedAt);
  useEffect(() => {
    let cancelled = false;
    handle.refresh().then((result) => {
      const usage = result?.agent.lastUsage;
      if (!cancelled && usage) update({ usage, frozen: status !== "running" });
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [handle, status, updatedAt, update]);
  return null;
}
