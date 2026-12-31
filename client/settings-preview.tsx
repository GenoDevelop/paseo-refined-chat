import React, { useEffect, useRef, useState } from "react";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from "react-native";
import { Markdown } from "@getpaseo/plugin/client/ui";
import type { EnhancerPreferences } from "./preferences";
import { describeKinds } from "./card-runs";
import {
  chatEdit,
  codeSample,
  outputSample,
  promptSample,
  sampleExpanded,
  sampleGroupClosed,
  orderedSamples,
  type PreviewTarget,
} from "./settings-preview-model";
import { radius, type ExtendedThemeTokens } from "./components/theme-tokens";
import { hostFontEscape } from "./components/host-font-escape";
import { Glyph } from "./components/glyph";
import { MarkdownView } from "./components/markdown/markdown-view";
import { ReasoningTrace } from "./components/reasoning-trace";
import { RunBarButton } from "./components/run-bar";
import { ToolCallout } from "./components/tool-callouts";
import { UserMessage } from "./components/user-message";
import { SyntaxHighlightBlock } from "./components/syntax-highlight";
import { FoldedOutput } from "./components/folded-output";
import { useFrostedGlass } from "./components/frosted";
import { usePointerGlow } from "./components/glow";

interface ExampleProps {
  preferences: EnhancerPreferences;
  tokens: ExtendedThemeTokens;
}

interface PreviewProps extends ExampleProps {
  target: PreviewTarget;
  select(target: PreviewTarget): void;
  wide: boolean;
  collapsed: boolean;
  onToggle(): void;
}

const tabs = [
  ["chat", "Chat"],
  ["tools", "Tools"],
  ["long", "Long content"],
] as const;
const longExamples = [
  ["output", "Terminal"],
  ["source", "Code"],
  ["prompt", "Prompt"],
] as const;
const states = [
  ["running", "Running"],
  ["finished", "Finished"],
] as const;

function Choices<T extends string>({
  options,
  selected,
  onSelect,
  tokens,
  primary = false,
}: {
  options: ReadonlyArray<readonly [T, string]>;
  selected: T;
  onSelect(value: T): void;
  tokens: ExtendedThemeTokens;
  primary?: boolean;
}) {
  return (
    <View style={[styles.choices, primary && { backgroundColor: tokens.surface2 }]}>
      {options.map(([id, label]) => {
        const active = selected === id;
        return (
          <Pressable
            key={id}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            aria-selected={active}
            accessibilityLabel={label}
            onPress={() => onSelect(id)}
            style={[
              styles.choice,
              {
                flexGrow: primary ? 1 : 0,
                backgroundColor: active
                  ? primary
                    ? tokens.surface0
                    : tokens.accentBg
                  : "transparent",
              },
            ]}
          >
            <Text
              style={{
                fontFamily: tokens.fontUi,
                fontWeight: active ? "600" : "500",
                fontSize: 12,
                color: active ? tokens.accent : tokens.foregroundMuted,
              }}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const prompt = "Show only the tasks I still need to finish.";
const code = "const active = tasks.filter(\n  task => !task.done\n);";
const reply =
  "## Active tasks\n\n**3 tasks** are still open. The filter keeps completed items in `tasks` so you can restore them later.";

function ChatExample({
  preferences: p,
  tokens,
  focus,
  scroll,
  wide,
}: ExampleProps & {
  focus?: "reply" | "marks" | "code";
  scroll: React.RefObject<ScrollView | null>;
  wide: boolean;
}) {
  const answer =
    p.highlightMarks || focus === "marks" ? reply.replace("still open", "==still open==") : reply;
  const hostLabel = { fontFamily: tokens.fontUi, color: tokens.foregroundMuted, fontSize: 12 };
  const [sampleTime] = useState(() => new Date());
  const replyTop = useRef(0);
  useEffect(() => {
    if (focus === "code") scroll.current?.scrollToEnd({ animated: false });
    else scroll.current?.scrollTo({ y: focus ? replyTop.current : 0, animated: false });
  }, [focus, scroll]);
  return (
    <>
      {p.enhancedUserBubble ? (
        <UserMessage
          text={prompt}
          tokens={tokens}
          maxLines={p.promptMaxLines}
          timestamp={sampleTime}
          usage={{ inputTokens: 4520, cachedInputTokens: 3200, outputTokens: 126 }}
        />
      ) : (
        <View style={{ gap: 4, alignItems: "flex-end" }}>
          <Text style={hostLabel}>Paseo prompt</Text>
          <Text style={{ fontSize: 14, color: tokens.foreground }}>{prompt}</Text>
        </View>
      )}
      <ToolCallout
        key={wide ? "large" : "compact"}
        data={chatEdit}
        tokens={tokens}
        rememberAutomatic={false}
        defaultExpanded={wide && sampleExpanded(chatEdit, p)}
        codeMaxLines={p.codeMaxLines}
      />
      <View
        onLayout={(e) => {
          replyTop.current = e.nativeEvent.layout.y;
          if (focus === "reply" || focus === "marks")
            scroll.current?.scrollTo({ y: replyTop.current, animated: false });
        }}
      >
        {p.assistantMarkdown ? (
          <MarkdownView
            text={answer + "\n\n```ts\n" + code + "\n```"}
            tokens={tokens}
            variant={p.markdownVariant}
            marks={p.highlightMarks}
          />
        ) : (
          <View style={{ gap: 6 }}>
            <Text style={hostLabel}>Paseo reply</Text>
            <Markdown>{reply + "\n\n```ts\n" + code + "\n```"}</Markdown>
          </View>
        )}
      </View>
    </>
  );
}

// These examples have no timeline IDs, file openers, agent handles or shared card keys.
const runKinds = { shell: 1, read: 1, write: 1, edit: 1, ask: 1, other: 1, thinking: 1 };
const runSummary = describeKinds(runKinds, 7);

function ToolExamples({
  preferences: p,
  tokens,
  target,
  select,
}: ExampleProps & {
  target: Extract<PreviewTarget, { tab: "tools" }>;
  select: PreviewProps["select"];
}) {
  const running = target.running ?? false;
  const closed = sampleGroupClosed(target, p);
  const samples = orderedSamples(target.first);
  // The chosen card is the only one still working. A closed run keeps it visible.
  const cards = samples.map((sample, index) => {
    const active = running && index === 0;
    if (closed && !active) return null;
    if (sample === "thinking")
      return (
        <ReasoningTrace
          key="thinking"
          tokens={tokens}
          rememberAutomatic={false}
          defaultExpanded={
            !p.startCollapsedKinds.includes("thinking") &&
            (active || !p.autoCollapseKinds.includes("thinking"))
          }
          data={{
            id: "preview",
            agentModel: "",
            durationMs: active ? 0 : 1200,
            totalTokens: 0,
            status: active ? "thinking" : "completed",
            steps: [
              {
                id: "step",
                number: 1,
                content: "Check that the filter preserves completed tasks.",
                status: active ? "active" : "completed",
              },
            ],
          }}
        />
      );
    const data = active
      ? {
          ...sample,
          status: "running" as const,
          durationMs: undefined,
          exitCode: undefined,
          output: sample.tool === "bash" ? "Running tests…" : sample.output,
          askQuestions: sample.askQuestions?.map((q) => ({ ...q, answers: [] })),
        }
      : sample;
    return (
      <ToolCallout
        key={data.id}
        tokens={tokens}
        data={data}
        rememberAutomatic={false}
        defaultExpanded={sampleExpanded(data, p)}
        shellMaxLines={p.shellMaxLines}
        codeMaxLines={p.codeMaxLines}
      />
    );
  });
  return (
    <>
      <Choices
        options={states}
        selected={running ? "running" : "finished"}
        tokens={tokens}
        onSelect={(value) => select({ ...target, running: value === "running" })}
      />
      {p.cardRunBar && (
        <RunBarButton
          run={{ summary: runSummary, kinds: runKinds, count: samples.length, failed: 0, running, closed }}
          tokens={tokens}
          onPress={() => select({ ...target, groupClosed: !closed })}
        />
      )}
      {(!closed || running) && (
        <View key={String(running)} style={{ gap: 4 }}>
          {cards}
        </View>
      )}
    </>
  );
}

function LongExample({
  preferences: p,
  tokens,
  sample,
}: ExampleProps & { sample: Extract<PreviewTarget, { tab: "long" }>["sample"] }) {
  const lines =
    sample === "output" ? outputSample : sample === "source" ? codeSample : promptSample;
  const limit =
    sample === "output" ? p.shellMaxLines : sample === "source" ? p.codeMaxLines : p.promptMaxLines;
  return (
    <>
      <Text style={{ fontFamily: tokens.fontUi, fontSize: 12, color: tokens.foregroundMuted }}>
        {lines.split("\n").length} sample lines · {limit ? `Limit ${limit}` : "Folding off"}
      </Text>
      {sample === "prompt" ? (
        p.enhancedUserBubble ? (
          <UserMessage text={lines} tokens={tokens} maxLines={limit} />
        ) : (
          <Text style={{ color: tokens.foregroundMuted, fontFamily: tokens.fontUi, fontSize: 13 }}>
            Paseo displays prompts. Enable Enhanced prompt bubble to preview folding.
          </Text>
        )
      ) : sample === "source" ? (
        <SyntaxHighlightBlock
          code={lines}
          language="typescript"
          filename="fixtures.ts"
          tokens={tokens}
          maxLines={limit}
          compact
          showLineNumbers
        />
      ) : (
        <View
          style={{ backgroundColor: tokens.surfaceCode, padding: 10, borderRadius: radius.block }}
        >
          <FoldedOutput
            text={lines}
            limit={limit}
            tokens={tokens}
            textStyle={{
              fontFamily: tokens.fontMono,
              fontSize: tokens.fs(11.5, "code"),
              lineHeight: tokens.fs(17, "code"),
              color: tokens.foregroundMuted,
            }}
          />
        </View>
      )}
    </>
  );
}

/** Use the actual settings scrollport, which can be much shorter than the window. */
function usePreviewHeight(ref: React.RefObject<View | null>, wide: boolean) {
  const [height, setHeight] = useState(760);
  useEffect(() => {
    if (typeof HTMLElement === "undefined" || !(ref.current instanceof HTMLElement)) return;
    let parent = ref.current.parentElement;
    while (parent && !/auto|scroll/.test(getComputedStyle(parent).overflowY))
      parent = parent.parentElement;
    const owner = parent ?? document.documentElement;
    const measure = () =>
      setHeight(Math.min(window.innerHeight, owner.clientHeight || window.innerHeight));
    measure();
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    observer?.observe(owner);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [ref]);
  return wide
    ? Math.max(220, Math.min(690, height - 34))
    : Math.max(168, Math.min(340, Math.round(height * 0.39)));
}

export function SettingsPreview({
  preferences,
  tokens,
  target,
  select,
  wide,
  collapsed,
  onToggle,
}: PreviewProps) {
  const [full, setFull] = useState(false);
  const root = useRef<View>(null);
  const scroll = useRef<ScrollView>(null);
  const height = usePreviewHeight(root, wide);
  useFrostedGlass(preferences.frostedGlass);
  usePointerGlow(preferences.pointerGlow);
  const sampleKey =
    target.tab === "tools"
      ? JSON.stringify([
          target.first,
          target.running,
          preferences.startCollapsedKinds,
          preferences.autoCollapseKinds,
          preferences.autoCollapseMinLines,
          preferences.cardRunBar,
          preferences.cardRunCollapse,
        ])
      : target.tab === "long"
        ? target.sample
        : "chat";
  const open = full || !collapsed;
  const panel = (
    <View
      style={[
        styles.frame,
        { backgroundColor: tokens.surface0, borderColor: tokens.border },
        open && { height: full ? "100%" : height },
      ]}
    >
      <View style={[styles.header, { backgroundColor: tokens.surface1 }]}>
        <View style={styles.heading}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              full
                ? "Close expanded preview"
                : collapsed
                  ? "Show live preview"
                  : "Hide live preview"
            }
            accessibilityState={{ expanded: open }}
            aria-expanded={open}
            onPress={full ? () => setFull(false) : onToggle}
            style={styles.label}
          >
            <Glyph name="Eye" size={16} color={tokens.accent} />
            <Text
              style={{
                fontFamily: tokens.fontUi,
                fontWeight: "600",
                color: tokens.foreground,
                fontSize: 14,
              }}
            >
              Live preview
            </Text>
            {!full && (
              <Glyph
                name={collapsed ? "ChevronDown" : "ChevronUp"}
                size={14}
                color={tokens.foregroundMuted}
              />
            )}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={full ? "Close preview" : "Expand preview"}
            hitSlop={5}
            style={styles.icon}
            onPress={() => setFull(!full)}
          >
            <Glyph name={full ? "X" : "Maximize2"} size={15} color={tokens.foregroundMuted} />
          </Pressable>
        </View>
        {open && (
          <Choices
            primary
            tokens={tokens}
            options={tabs}
            selected={target.tab}
            onSelect={(tab) => select(tab === "long" ? { tab, sample: "output" } : { tab })}
          />
        )}
      </View>
      {open && (
        <ScrollView
          key={sampleKey}
          ref={scroll}
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
          style={{ flex: 1, borderTopWidth: 1, borderColor: tokens.borderSubtle }}
          contentContainerStyle={styles.content}
          onContentSizeChange={
            target.tab === "chat" && target.focus === "code"
              ? () => scroll.current?.scrollToEnd({ animated: false })
              : undefined
          }
        >
          {target.tab === "chat" ? (
            <ChatExample
              preferences={preferences}
              tokens={tokens}
              wide={wide || full}
              focus={target.focus}
              scroll={scroll}
            />
          ) : target.tab === "tools" ? (
            <ToolExamples
              preferences={preferences}
              tokens={tokens}
              target={target}
              select={select}
            />
          ) : (
            <>
              <Choices
                tokens={tokens}
                options={longExamples}
                selected={target.sample}
                onSelect={(sample) => select({ tab: "long", sample })}
              />
              <LongExample
                key={String([
                  preferences.shellMaxLines,
                  preferences.codeMaxLines,
                  preferences.promptMaxLines,
                ])}
                preferences={preferences}
                tokens={tokens}
                sample={target.sample}
              />
            </>
          )}
        </ScrollView>
      )}
    </View>
  );
  return (
    <View
      ref={root}
      style={[
        styles.anchor,
        { backgroundColor: tokens.surface0 },
        wide && styles.side,
        full && { height: collapsed ? 55 : height + 10 },
      ]}
    >
      {full ? (
        <Modal visible transparent onRequestClose={() => setFull(false)}>
          <View {...hostFontEscape} accessibilityViewIsModal style={styles.overlay}>
            <View style={styles.expanded}>{panel}</View>
          </View>
        </Modal>
      ) : (
        panel
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  anchor: {
    alignSelf: "stretch",
    minWidth: 0,
    zIndex: 2,
    paddingVertical: 5,
    ...(Platform.OS === "web" ? { position: "sticky" as ViewStyle["position"], top: 0 } : {}),
  },
  side: { alignSelf: "flex-start", width: "49%", maxWidth: 600 },
  frame: { borderWidth: 1, borderRadius: radius.card, overflow: "hidden" },
  header: { paddingHorizontal: 10, paddingVertical: 7, gap: 5 },
  heading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 },
  label: { flexDirection: "row", alignItems: "center", gap: 7, flexGrow: 1, minHeight: 31 },
  icon: {
    width: 32,
    height: 31,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.block,
  },
  choices: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    padding: 2,
    gap: 2,
    borderRadius: radius.block,
  },
  choice: {
    paddingHorizontal: 8,
    paddingVertical: Platform.OS === "web" ? 7 : 10,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.block - 2,
  },
  content: { padding: 12, gap: 10 },
  overlay: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === "web" ? 20 : 48,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  expanded: { width: "100%", height: "100%", maxWidth: 820, maxHeight: 940 },
});
