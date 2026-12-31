import React, { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { saveCardState, savedCardState, subscribeCardReveal } from "../card-state";
import { View, Text, Pressable, StyleSheet } from "react-native";
import type { TextStyle, ViewStyle, ViewProps } from "react-native";
import { Glyph } from "./glyph";
import { frosted } from "./frosted";
import { surfaceProps } from "./view-props";
import { glowing } from "./glow";
import { Rotate } from "./motion";
import { PulseDot } from "./pulse-dot";
import { ToolHeader } from "./tool-header";
import { useCardLayout } from "./card-layout";
import { radius, spacing, cardMetrics } from "./theme-tokens";
import type { ExtendedThemeTokens } from "./theme-tokens";
import { HubCallout } from "./hub-callout";
import { PaseoToolCallout } from "./paseo-tool-callouts";
import { SyntaxHighlightBlock, renderPlainOutput } from "./syntax-highlight";
import { FoldedOutput } from "./folded-output";
import type { PathKind } from "./markdown/file-path";
import { hasTypedToolBody, separateCardError } from "../tool-card-data";
import { FileToolBody } from "./file-tool-body";
import { GitHubBody } from "./github-body";
import type { ImageFile } from "../image-file";
import { cardFrame } from "./tool-ui";
import { unselectable } from "./selection";
import { selectionCodeText, selectionSurface } from "./selection-actions";
import type { ToolCalloutData } from "../../shared/contracts";
import { sameAnswer } from "../ask-question";
import { PlanContent } from "../plan-preview";
import { RevealPathContext } from "./markdown/markdown-view";
import { hasAskAnswers, shouldAutoCollapse } from "../tool-collapse";
import type { AutoCollapseRules } from "../tool-collapse";

interface ToolCalloutProps {
  data: ToolCalloutData;
  onOpenPlan?: () => void;
  planAgentId?: string;
  tokens: ExtendedThemeTokens;
  defaultExpanded?: boolean;
  /**
   * Folds a card back up as soon as it finishes. A card the user has opened
   * or closed themselves keeps its state, and a failed call always stays open.
   */
  autoCollapse?: AutoCollapseRules;
  /** Keeps the open state across being hidden and shown again; see `card-state`. */
  stateKey?: string;
  rememberAutomatic?: boolean;
  revealKey?: string;
  /**
   * Opens a path: in the side panel when it is a file there, otherwise in the
   * machine's own file manager. `kind` is passed when the text already says
   * which, so the opener does not have to ask the disk.
   */
  onRevealPath?: (path: string, kind?: PathKind) => void;
  /**
   * The image this call read, when it read one. `undefined` keeps the code
   * block, so a harness with no daemon still renders the card; `null` means
   * the read is in flight.
   */
  imageFile?: ImageFile | null;
  /**
   * The file line a computed edit diff starts on. Undefined or null leaves the
   * diff without line numbers, since its own positions are relative.
   */
  editLine?: number | null;
  /** The agent's working directory: a file path inside it is shown relative to it. */
  cwd?: string | null;
  /** Lines of command output shown before the middle folds; 0 shows all. */
  shellMaxLines?: number;
  /** Lines of code and diffs shown before the rest folds; 0 shows all. */
  codeMaxLines?: number;
}

export function ToolCallout({
  data,
  onOpenPlan,
  planAgentId,
  tokens,
  defaultExpanded = true,
  autoCollapse,
  stateKey,
  rememberAutomatic = true,
  revealKey,
  onRevealPath,
  imageFile,
  editLine,
  cwd,
  shellMaxLines = 0,
  codeMaxLines = 0,
}: ToolCalloutProps) {
  const saved = savedCardState(stateKey);
  const restored = saved?.touched || rememberAutomatic ? saved : undefined;
  const [expanded, setExpanded] = useState(restored?.expanded ?? defaultExpanded);
  const [touched, setTouched] = useState(restored?.touched ?? false);
  useEffect(() => {
    if (touched || rememberAutomatic) saveCardState(stateKey, { expanded, touched });
  }, [stateKey, expanded, touched, rememberAutomatic]);
  useEffect(() => {
    if (!revealKey) return;
    return subscribeCardReveal(revealKey, () => {
      setTouched(true);
      setExpanded(true);
    });
  }, [revealKey]);

  const hasTypedBody = hasTypedToolBody(data);

  const isRunning = data.status === "running";
  // A running call is still printing, so folding it would move the page under
  // the reader as it grows.
  const shellLimit = isRunning ? 0 : shellMaxLines;
  const codeLimit = isRunning ? 0 : codeMaxLines;

  // A user who pressed the card owns its state from then on; auto-collapse
  // only ever folds a card nobody has touched.
  const toggleExpanded = useCallback(() => {
    setTouched(true);
    setExpanded((previous) => !previous);
  }, []);

  const layout = useCardLayout(expanded, toggleExpanded);
  const previousStatus = useRef(data.status);
  const answered = data.tool === "ask" && hasAskAnswers(data);
  const previouslyAnswered = useRef(answered);
  useEffect(() => {
    const wasRunning = previousStatus.current === "running";
    // Codex reports a completed tool before the user answers its async question.
    const justAnswered = answered && !previouslyAnswered.current;
    previousStatus.current = data.status;
    previouslyAnswered.current = answered;
    if (touched) return;
    if (autoCollapse && (wasRunning || justAnswered) && shouldAutoCollapse(data, autoCollapse)) {
      setExpanded(false);
    }
  }, [autoCollapse, touched, data, answered]);

  // Only a real shell call can "complete without output". A git op or an
  // unmapped tool that prints nothing is not a silent command, so neither
  // inherits the shell sentence.
  const isShellCall = data.tool === "bash" || data.tool === "shell";

  const canceled = data.status === "canceled";
  const failed = data.status === "failed";
  const fileTool = data.tool === "read" || data.tool === "write" || data.tool === "edit";
  const error = data.error;
  const separateError = separateCardError(data);
  const askQuestions = data.askQuestions ?? [];

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: cardFrame(tokens),
        collapseBar: {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "flex-end",
          gap: 4,
          paddingHorizontal: spacing.card,
          paddingVertical: 6,
        },
        collapseBarText: {
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(cardMetrics.caption),
          fontWeight: "500",
          color: tokens.foregroundMuted,
          ...unselectable,
        },
        body: {
          paddingVertical: spacing.sm,
          paddingHorizontal: 10,
          gap: spacing.sm,
          borderTopWidth: 1,
          borderTopColor: tokens.borderSubtle,
        },
        terminalWindow: {
          gap: spacing.sm,
        },
        terminalPrompt: {
          fontSize: tokens.fs(12, "code"),
          fontFamily: tokens.fontMono,
          color: tokens.foreground,
        },
        evalOutput: {
          padding: 8,
          borderRadius: radius.block,
          backgroundColor: tokens.surfaceCode,
          borderLeftWidth: 2,
          borderLeftColor: tokens.borderSubtle,
          gap: 3,
          ...tokens.boxShadow,
        },
        evalOutputLabel: {
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(cardMetrics.caption),
          color: tokens.foregroundSubtle,
          textTransform: "lowercase",
        },
        evalOutputText: {
          fontFamily: tokens.fontMono,
          fontSize: tokens.fs(11.5, "code"),
          lineHeight: tokens.fs(17, "code"),
          color: tokens.foregroundMuted,
        },
        terminalOutput: {
          fontFamily: tokens.fontMono,
          fontSize: tokens.fs(11.5, "code"),
          lineHeight: tokens.fs(17, "code"),
          color: tokens.foregroundMuted,
        },
        silentCommandText: {
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(11),
          color: tokens.foregroundSubtle,
          fontStyle: "italic",
        },
        // Ask tool options
        askContainer: {
          gap: 8,
        },
        askQuestionText: {
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(13),
          fontWeight: "600",
          lineHeight: tokens.fs(19),
          color: tokens.foreground,
          marginBottom: 6,
        },
        askQuestionGap: {
          marginTop: 14,
          paddingTop: 12,
          borderTopWidth: 1,
          borderTopColor: tokens.borderSubtle,
        },
        askPrompt: {
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(11),
          color: tokens.foregroundSubtle,
          marginBottom: 4,
        },
        askOptionLabelChosen: {
          color: tokens.foreground,
          fontWeight: "600",
        },
        askAnswerRow: {
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 8,
          marginTop: 6,
          paddingTop: 6,
          borderTopWidth: 1,
          borderTopColor: tokens.borderSubtle,
        },
        askAnswerKey: {
          flexShrink: 1,
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(cardMetrics.caption),
          color: tokens.foregroundSubtle,
          textTransform: "uppercase",
          letterSpacing: 0.4,
        },
        askAnswerValue: {
          flexGrow: 1,
          flexShrink: 1,
          flexBasis: tokens.fs(82),
          minWidth: 0,
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(12.5),
          fontWeight: "600",
          color: tokens.success,
        },
        askOptionCard: {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          padding: 10,
          borderRadius: radius.block,
          borderWidth: 1,
          borderColor: tokens.borderSubtle,
          backgroundColor: tokens.surface1,
          ...tokens.boxShadow,
        },
        askOptionCardSelected: {
          borderColor: tokens.accent,
          backgroundColor: tokens.accentBg,
        },
        askOptionLeft: {
          flexDirection: "column",
          gap: 2,
          flex: 1,
        },
        askOptionLabelRow: {
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 6,
        },
        askOptionLabel: {
          flexShrink: 1,
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(13),
          fontWeight: "600",
          color: tokens.foreground,
        },
        recommendedBadge: {
          flexShrink: 1,
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(cardMetrics.caption),
          fontWeight: "600",
          color: tokens.success,
          backgroundColor: tokens.successBg,
          paddingHorizontal: 6,
          paddingVertical: 1,
          borderRadius: radius.chip,
        },
        askOptionDesc: {
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(11),
          color: tokens.foregroundMuted,
        },
        // Thinking container
        thinkingContainer: {
          padding: 10,
          borderRadius: radius.block,
          backgroundColor: tokens.surfaceCode,
          borderLeftWidth: 2,
          borderLeftColor: tokens.accent,
          gap: 6,
          ...tokens.boxShadow,
        },
        thinkingHeader: {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
        },
        thinkingTitle: {
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(12),
          fontWeight: "600",
          color: tokens.foreground,
        },
        thinkingTokenBadge: {
          fontSize: tokens.fs(cardMetrics.caption),
          fontFamily: tokens.fontUi,
          color: tokens.foregroundSubtle,
          backgroundColor: tokens.surface2,
          paddingHorizontal: 5,
          paddingVertical: 1,
          borderRadius: radius.chip,
        },
        thinkingText: {
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(12),
          lineHeight: tokens.fs(18),
          color: tokens.foregroundMuted,
        },
        thinkingStepsList: {
          marginTop: 4,
          gap: 4,
          paddingTop: 6,
          borderTopWidth: 1,
          borderTopColor: tokens.borderSubtle,
        },
        thinkingStepRow: {
          flexDirection: "row",
          alignItems: "flex-start",
          gap: 6,
        },
        thinkingStepText: {
          fontFamily: tokens.fontUi,
          flex: 1,
          fontSize: tokens.fs(12),
          lineHeight: tokens.fs(16),
          color: tokens.foregroundMuted,
        },
        // MCP container
        mcpContainer: { gap: spacing.sm },
        mcpHeader: {
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 6,
        },
        mcpServerBadge: {
          flexShrink: 1,
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(11),
          fontWeight: "700",
          color: tokens.accent,
          backgroundColor: tokens.accentBg,
          paddingHorizontal: 6,
          paddingVertical: 2,
          borderRadius: radius.chip,
        },
        mcpToolName: {
          flexShrink: 1,
          fontSize: tokens.fs(12.5),
          fontWeight: "600",
          color: tokens.foreground,
          fontFamily: tokens.fontUi,
        },
        mcpTransportBadge: {
          flexShrink: 1,
          fontSize: tokens.fs(cardMetrics.caption),
          fontFamily: tokens.fontUi,
          color: tokens.foregroundSubtle,
          backgroundColor: tokens.surface2,
          paddingHorizontal: 6,
          paddingVertical: 1,
          borderRadius: radius.chip,
        },
        mcpSectionTitle: {
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(cardMetrics.caption),
          fontWeight: "700",
          textTransform: "uppercase",
          letterSpacing: 0.5,
          color: tokens.foregroundSubtle,
        },
        mcpErrorBox: {
          padding: 8,
          borderRadius: radius.block,
          backgroundColor: tokens.dangerBg,
          borderWidth: 1,
          borderColor: tokens.dangerBorder,
          ...tokens.boxShadow,
        },
        mcpErrorText: {
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(11),
          color: tokens.danger,
        },
      }),
    [tokens],
  );

  return (
    <View
      ref={layout.ref}
      {...surfaceProps(frosted, glowing(tokens.isDark), selectionSurface, {
        dataSet: { outlineCardOpen: expanded ? "true" : "false" },
      } as unknown as ViewProps)}
      style={[styles.container, failed && { borderColor: tokens.dangerBorder }]}
    >
      <ToolHeader
        data={data}
        expanded={expanded}
        tokens={tokens}
        onToggle={toggleExpanded}
        onOpenPlan={onOpenPlan}
      />

      {expanded && (
        <>
          <View onLayout={layout.measure} style={styles.body}>
            {data.tool === "edit" && (failed || canceled) && (
              <Text
                selectable
                style={{
                  color: failed ? tokens.danger : tokens.foregroundMuted,
                  fontFamily: tokens.fontUi,
                  fontSize: tokens.fs(12),
                }}
              >
                {failed ? "Not applied" : "Edit canceled"}
                {data.diff ? " · Attempted changes below" : ""}
              </Text>
            )}
            {separateError && (
              <FoldedOutput
                text={separateError}
                limit={shellLimit}
                tokens={tokens}
                textStyle={[styles.terminalOutput, { color: tokens.danger }]}
                onPath={onRevealPath}
                render={(text) => renderPlainOutput(text, tokens.danger, onRevealPath)}
              />
            )}
            {(data.tool === "bash" || data.tool === "shell" || data.tool === "git") && (
              <View style={styles.terminalWindow}>
                {(data.shell?.command || data.command) && (
                  <SyntaxHighlightBlock
                    code={`$ ${data.shell?.command || data.command}`}
                    language="bash"
                    tokens={tokens}
                    compact
                    command
                  />
                )}

                {data.shell?.stdout && (
                  <FoldedOutput
                    text={data.shell.stdout}
                    limit={shellLimit}
                    tokens={tokens}
                    textStyle={styles.terminalOutput}
                    onPath={onRevealPath}
                  />
                )}
                {data.shell?.stderr && (
                  <FoldedOutput
                    text={data.shell.stderr}
                    limit={shellLimit}
                    tokens={tokens}
                    textStyle={[styles.terminalOutput, { color: tokens.danger }]}
                    render={(run) => renderPlainOutput(run, tokens.danger, onRevealPath)}
                  />
                )}
                {data.output && !data.shell?.stdout && (
                  <FoldedOutput
                    text={data.output}
                    limit={shellLimit}
                    tokens={tokens}
                    textStyle={styles.terminalOutput}
                    onPath={onRevealPath}
                  />
                )}
                {!data.shell?.stdout && !data.shell?.stderr && !data.output && !error && (
                  <Text selectable style={styles.silentCommandText}>
                    {isRunning
                      ? "Waiting for command output…"
                      : canceled
                        ? "Command canceled."
                        : failed
                          ? "Command failed without output."
                          : isShellCall
                            ? "Command completed without output."
                            : "The call returned no output."}
                  </Text>
                )}
              </View>
            )}

            {data.tool === "github" && (
              <GitHubBody
                data={data.github}
                tokens={tokens}
                running={isRunning}
                shellMaxLines={shellLimit}
                codeMaxLines={codeLimit}
              />
            )}

            {data.tool === "thinking" && (
              <View style={styles.thinkingContainer}>
                <View style={styles.thinkingHeader}>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    <Glyph name="Brain" size={13} color={tokens.accent} />
                    <Text selectable style={styles.thinkingTitle}>
                      {data.thinking?.status === "thinking"
                        ? "Live Reasoning Stream…"
                        : "Reasoning Completed"}
                    </Text>
                  </View>
                  {data.thinking?.tokenCount ? (
                    <Text selectable style={styles.thinkingTokenBadge}>
                      {data.thinking.tokenCount} tokens
                    </Text>
                  ) : null}
                </View>

                <Text selectable style={styles.thinkingText}>
                  {data.thinking?.text ||
                    data.code ||
                    data.output ||
                    "Analyzing constraints and formulating steps..."}
                </Text>
                {data.thinking?.steps && data.thinking.steps.length > 0 && (
                  <View style={styles.thinkingStepsList}>
                    {data.thinking.steps.map((step, idx) => (
                      <View key={idx} style={styles.thinkingStepRow}>
                        <Text
                          selectable
                          style={{
                            fontSize: tokens.fs(11),
                            color: tokens.foregroundSubtle,
                            fontFamily: tokens.fontMono,
                          }}
                        >
                          {idx + 1}.
                        </Text>
                        <Text
                          selectable
                          style={[styles.thinkingStepText, { color: tokens.foreground }]}
                        >
                          {step}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            )}

            {data.tool === "mcp" && data.mcp && (
              <View style={styles.mcpContainer}>
                <View style={styles.mcpHeader}>
                  <Text selectable style={styles.mcpServerBadge}>
                    {data.mcp.server}
                  </Text>
                  <Text selectable style={styles.mcpToolName}>
                    {data.mcp.tool}
                  </Text>
                  {data.mcp.transport && (
                    <Text selectable style={styles.mcpTransportBadge}>
                      {data.mcp.transport}
                    </Text>
                  )}
                </View>
                <View style={{ gap: 4 }}>
                  <Text selectable style={styles.mcpSectionTitle}>
                    Input Parameters
                  </Text>
                  <SyntaxHighlightBlock
                    code={JSON.stringify(data.mcp.arguments, null, 2)}
                    language="json"
                    tokens={tokens}
                    maxLines={codeLimit}
                    compact
                  />
                </View>

                {data.mcp.result !== undefined && (
                  <View style={{ gap: 4, marginTop: 4 }}>
                    <Text selectable style={styles.mcpSectionTitle}>
                      Response Payload
                    </Text>
                    <SyntaxHighlightBlock
                      code={
                        typeof data.mcp.result === "string"
                          ? data.mcp.result
                          : JSON.stringify(data.mcp.result, null, 2)
                      }
                      language={typeof data.mcp.result === "string" ? "typescript" : "json"}
                      tokens={tokens}
                      maxLines={codeLimit}
                      compact
                    />
                  </View>
                )}

                {data.mcp.error && (
                  <View style={styles.mcpErrorBox}>
                    <Text selectable style={styles.mcpErrorText}>
                      Error: {data.mcp.error}
                    </Text>
                  </View>
                )}
              </View>
            )}

            {fileTool && (
              <FileToolBody
                data={data}
                cwd={cwd}
                tokens={tokens}
                editLine={editLine}
                imageFile={imageFile}
                onRevealPath={onRevealPath}
                maxLines={codeLimit}
              />
            )}

            {data.tool === "eval" && (
              <View style={{ gap: 10 }}>
                {(
                  data.cells ?? [
                    {
                      code: data.code || "",
                      language: data.language || "typescript",
                      output: data.output,
                    },
                  ]
                ).map((cell, idx) => (
                  <View key={idx} style={{ gap: 4 }}>
                    {cell.code ? (
                      <SyntaxHighlightBlock
                        code={cell.code}
                        language={cell.language}
                        filename={cell.title || "Persistent Kernel Cell"}
                        tokens={tokens}
                        maxLines={codeLimit}
                        showLineNumbers
                        compact
                      />
                    ) : null}
                    {cell.output ? (
                      <View style={styles.evalOutput}>
                        <Text selectable style={styles.evalOutputLabel}>
                          stdout
                        </Text>
                        <FoldedOutput
                          text={cell.output}
                          limit={shellLimit}
                          tokens={tokens}
                          textStyle={styles.evalOutputText}
                          onPath={onRevealPath}
                        />
                      </View>
                    ) : null}
                  </View>
                ))}
              </View>
            )}

            {data.tool === "plan" && data.plan && (
              <RevealPathContext.Provider value={onRevealPath ?? null}>
                <PlanContent
                  plan={data.plan}
                  tokens={tokens}
                  agentId={planAgentId}
                  callId={data.id}
                  showStatus={false}
                />
              </RevealPathContext.Provider>
            )}

            {data.tool === "ask" && !askQuestions.length && data.askTranscript && (
              <View style={styles.askContainer}>
                {data.askTranscript.split(/\n\s*\n/).map((paragraph, index) => {
                  const [heading, ...body] = paragraph.split("\n");
                  return (
                    <View key={index} style={index > 0 ? styles.askQuestionGap : undefined}>
                      <Text selectable style={styles.askQuestionText}>
                        {heading}
                      </Text>
                      {body.length > 0 && (
                        <View style={styles.askOptionCard}>
                          <Text selectable style={styles.askAnswerValue}>
                            {body.join("\n")}
                          </Text>
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>
            )}

            {data.tool === "ask" && askQuestions.length > 0 && (
              <View style={styles.askContainer}>
                {askQuestions.map((asked, questionIndex) => {
                  const answered = asked.answers.length > 0;
                  // A reply that matches no offered label is free text the user
                  // typed, so it is labelled as such rather than as a pick.
                  const typedReply =
                    answered &&
                    !asked.answers.some((answer) =>
                      asked.options.some((option) => sameAnswer(option.label, answer)),
                    );
                  return (
                    <View
                      key={questionIndex}
                      style={questionIndex > 0 ? styles.askQuestionGap : undefined}
                    >
                      {asked.question ? (
                        <Text selectable style={styles.askQuestionText}>
                          {asked.header ? `${asked.header}: ` : ""}
                          {asked.question}
                        </Text>
                      ) : null}
                      {asked.options.length > 0 ? (
                        <Text selectable style={styles.askPrompt}>
                          {answered
                            ? "Options offered:"
                            : isRunning
                              ? "Waiting for a decision:"
                              : "Options offered, no answer recorded:"}
                        </Text>
                      ) : null}
                      {asked.options.map((opt) => {
                        // The answer is whatever the tool reported, so a label
                        // match marks the chosen row. A typed reply matches
                        // nothing and is shown on its own line below.
                        const isChosen = asked.answers.some((answer) =>
                          sameAnswer(answer, opt.label),
                        );
                        return (
                          <View
                            key={opt.id}
                            style={[styles.askOptionCard, isChosen && styles.askOptionCardSelected]}
                          >
                            <View style={styles.askOptionLeft}>
                              <View style={styles.askOptionLabelRow}>
                                <Text
                                  selectable
                                  style={[
                                    styles.askOptionLabel,
                                    isChosen && styles.askOptionLabelChosen,
                                  ]}
                                >
                                  {opt.label}
                                </Text>
                                {opt.recommended ? (
                                  <Text selectable style={styles.recommendedBadge}>
                                    Recommended
                                  </Text>
                                ) : null}
                              </View>
                              {opt.description ? (
                                <Text selectable style={styles.askOptionDesc}>
                                  {opt.description}
                                </Text>
                              ) : null}
                            </View>
                            {isChosen ? (
                              <Glyph name="CheckCircle" size={16} color={tokens.success} />
                            ) : (
                              <Glyph name="Circle" size={14} color={tokens.foregroundSubtle} />
                            )}
                          </View>
                        );
                      })}
                      {answered ? (
                        <View style={styles.askAnswerRow}>
                          <Text selectable style={styles.askAnswerKey}>
                            {typedReply ? "typed" : "answered"}
                          </Text>
                          <Text selectable style={styles.askAnswerValue}>
                            {asked.answers.join(", ")}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            )}

            {data.tool === "task" && data.subagent && (
              <SubagentBatch batch={data.subagent} running={isRunning} tokens={tokens} />
            )}
            {data.tool === "hub" && data.hub && <HubCallout data={data.hub} tokens={tokens} />}
            {data.tool === "paseo" && data.paseo && (
              <PaseoToolCallout embedded data={data.paseo} tokens={tokens} codeMaxLines={codeLimit} />
            )}

            {!hasTypedBody && (!separateError || data.output) && (
              <View style={styles.terminalWindow}>
                {data.output ? (
                  <FoldedOutput
                    text={data.output}
                    limit={shellLimit}
                    tokens={tokens}
                    textStyle={styles.terminalOutput}
                    onPath={onRevealPath}
                  />
                ) : (
                  <Text selectable style={styles.silentCommandText}>
                    {isRunning ? "Waiting for output…" : "The call returned no output."}
                  </Text>
                )}
              </View>
            )}
          </View>

          {/* The fold control also lives at the bottom edge: a long output
              pushes the header a screen away, so the reader who reached the
              end can close the card without scrolling back up. */}
          {layout.long && (
            <Pressable
              onPress={layout.collapse}
              hitSlop={6}
              style={styles.collapseBar}
              accessibilityRole="button"
              accessibilityLabel="Collapse"
            >
              <Text selectable={false} style={styles.collapseBarText}>
                Collapse
              </Text>
              <Glyph name="ChevronUp" size={14} color={tokens.foregroundSubtle} />
            </Pressable>
          )}
        </>
      )}
    </View>
  );
}

/**
 * A brief's status belongs to the spawned agent, not to the spawn call, so it
 * reads on the same three colours the card header uses and stays muted for
 * anything else the hub may report later.
 */
function subagentTone(status: string, tokens: ExtendedThemeTokens): { fg: string; bg: string } {
  if (status === "running") return { fg: tokens.accent, bg: tokens.accentBg };
  if (status === "completed") return { fg: tokens.success, bg: tokens.successBg };
  if (status === "failed") return { fg: tokens.danger, bg: tokens.dangerBg };
  return { fg: tokens.foregroundMuted, bg: tokens.surface2 };
}

/** The agent type always shows; the status only once the batch reports one. */
function SubagentChips({
  agent,
  tokens,
  styles,
}: {
  agent: { agentType: string; status?: string };
  tokens: ExtendedThemeTokens;
  styles: SubagentStyles;
}) {
  const status = agent.status;
  const tone = status ? subagentTone(status, tokens) : undefined;

  return (
    <>
      <Text selectable style={[styles.chip, styles.typeChip]}>
        {agent.agentType}
      </Text>
      {status && tone ? (
        <Text selectable style={[styles.chip, { color: tone.fg, backgroundColor: tone.bg }]}>
          {status}
        </Text>
      ) : null}
    </>
  );
}

/**
 * One `task` call spawns a batch, so the card reads as a roster: one row per
 * brief, every brief clamped to two lines, and the shared preamble folded away
 * until it is asked for. A brief runs to hundreds of words, and six of them
 * printed whole would bury the rest of the transcript.
 */
function SubagentBatch({
  batch,
  running,
  tokens,
}: {
  batch: NonNullable<ToolCalloutData["subagent"]>;
  running: boolean;
  tokens: ExtendedThemeTokens;
}) {
  const [contextOpen, setContextOpen] = useState(false);
  const styles = useSubagentStyles(tokens);

  const agents = batch.agents;
  const count = agents.length;
  // A batch of one is a single delegation rather than a list, so its name
  // leads the header and the row below carries the brief on its own.
  const only = count === 1 ? agents[0] : undefined;
  const headline = only ? only.name : count === 0 ? "subagents" : `${count} subagents`;
  const pending =
    count === 0
      ? "spawning subagents…"
      : count === 1
        ? "spawning 1 subagent…"
        : `spawning ${count} subagents…`;

  return (
    <View style={styles.batch}>
      <View style={styles.head}>
        <Glyph name="Bot" size={13} color={tokens.accent} />
        <Text selectable style={styles.headline} numberOfLines={1}>
          {headline}
        </Text>
        {only ? <SubagentChips agent={only} tokens={tokens} styles={styles} /> : null}
      </View>

      {batch.context ? (
        <View style={styles.contextBox}>
          <Pressable
            onPress={() => setContextOpen((previous) => !previous)}
            accessibilityRole="button"
            style={styles.contextToggle}
          >
            <Rotate active={contextOpen}>
              <Glyph name="ChevronDown" size={12} color={tokens.foregroundMuted} />
            </Rotate>
            <Text style={styles.contextLabel}>shared context</Text>
          </Pressable>
          <Text selectable style={styles.contextBody} numberOfLines={contextOpen ? undefined : 2}>
            {batch.context}
          </Text>
        </View>
      ) : null}

      {agents.map((agent, index) => (
        <View key={`${agent.name}-${index}`} style={styles.row}>
          {only ? null : (
            <View style={styles.rowHead}>
              <Text selectable style={styles.name} numberOfLines={1}>
                {agent.name}
              </Text>
              <SubagentChips agent={agent} tokens={tokens} styles={styles} />
            </View>
          )}
          <Text selectable style={styles.brief} numberOfLines={2}>
            {agent.task}
          </Text>
        </View>
      ))}

      {running ? (
        <View style={styles.pending}>
          <PulseDot color={tokens.accent} size={5} />
          <Text style={styles.pendingText}>{pending}</Text>
        </View>
      ) : null}
    </View>
  );
}

/* ------------------------------------------------------------------- styles */

interface SubagentStyles {
  batch: ViewStyle;
  head: ViewStyle;
  contextBox: ViewStyle;
  contextToggle: ViewStyle;
  row: ViewStyle;
  rowHead: ViewStyle;
  pending: ViewStyle;
  headline: TextStyle;
  chip: TextStyle;
  typeChip: TextStyle;
  contextLabel: TextStyle;
  contextBody: TextStyle;
  name: TextStyle;
  brief: TextStyle;
  pendingText: TextStyle;
}

function useSubagentStyles(tokens: ExtendedThemeTokens): SubagentStyles {
  return useMemo(
    () =>
      StyleSheet.create({
        batch: {
          padding: 10,
          borderRadius: radius.block,
          backgroundColor: tokens.surface1,
          borderWidth: 1,
          borderColor: tokens.borderSubtle,
          gap: 8,
          ...tokens.boxShadow,
        },
        head: {
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
        },
        headline: {
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(13),
          fontWeight: "700",
          color: tokens.foreground,
          flexShrink: 1,
        },
        chip: {
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(cardMetrics.caption),
          fontWeight: "700",
          textTransform: "lowercase",
          paddingHorizontal: 6,
          paddingVertical: 1,
          borderRadius: radius.chip,
        },
        typeChip: {
          color: tokens.foregroundSubtle,
          backgroundColor: tokens.surface2,
        },
        contextBox: {
          gap: 4,
          padding: 8,
          borderRadius: radius.block,
          backgroundColor: tokens.surface0,
        },
        contextToggle: {
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
        },
        contextLabel: {
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(cardMetrics.caption),
          fontWeight: "700",
          letterSpacing: 0.4,
          textTransform: "lowercase",
          color: tokens.foregroundSubtle,
          ...unselectable,
        },
        contextBody: {
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(12),
          lineHeight: tokens.fs(17),
          color: tokens.foregroundSubtle,
        },
        row: {
          gap: 3,
        },
        rowHead: {
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
        },
        name: {
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(12.5),
          fontWeight: "600",
          color: tokens.foreground,
          flexShrink: 1,
        },
        brief: {
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(12),
          lineHeight: tokens.fs(16),
          color: tokens.foregroundMuted,
        },
        pending: {
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
        },
        pendingText: {
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(11),
          fontWeight: "500",
          color: tokens.accent,
          ...unselectable,
        },
      }),
    [tokens],
  );
}
