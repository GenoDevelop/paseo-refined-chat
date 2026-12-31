import { formatDuration } from "./duration";
import { searchableHeader, useCardLayout } from "./card-layout";
import { useReducedMotion } from "./reduced-motion";
import React, { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { saveCardState, savedCardState } from "../card-state";
import { View, Text, Pressable, StyleSheet, Animated, Platform } from "react-native";
import { Glyph } from "./glyph";
import { frosted } from "./frosted";
import { surfaceProps } from "./view-props";
import { glowing } from "./glow";
import { Glow } from "./motion";
import { PulseDot } from "./pulse-dot";
import { Breathe } from "./breathe";
import { radius } from "./theme-tokens";
import { Disclosure, cardFrame, headerFeedback, headerRow, toolCaption } from "./tool-ui";
import { selectionSurface } from "./selection-actions";
import type { ExtendedThemeTokens } from "./theme-tokens";
import type { ReasoningTraceData, ReasoningStep } from "../../shared/contracts";
import { SyntaxHighlightBlock } from "./syntax-highlight";

interface ReasoningTraceProps {
  data: ReasoningTraceData;
  tokens: ExtendedThemeTokens;
  defaultExpanded?: boolean;
  /** Folds the trace once the thought ends, unless the reader opened or closed it. */
  autoCollapse?: boolean;
  /** Keeps the open state across being hidden and shown again; see `card-state`. */
  stateKey?: string;
  rememberAutomatic?: boolean;
}

export function ReasoningTrace({
  data,
  tokens,
  defaultExpanded = false,
  autoCollapse = false,
  stateKey,
  rememberAutomatic = true,
}: ReasoningTraceProps) {
  const saved = savedCardState(stateKey);
  const reduced = useReducedMotion();
  const restored = saved?.touched || rememberAutomatic ? saved : undefined;
  const [isExpanded, setIsExpanded] = useState(restored?.expanded ?? defaultExpanded);
  const [touched, setTouched] = useState(restored?.touched ?? false);
  useEffect(() => {
    if (touched || rememberAutomatic) saveCardState(stateKey, { expanded: isExpanded, touched });
  }, [stateKey, isExpanded, touched, rememberAutomatic]);
  const toggle = useCallback(() => {
    setTouched(true);
    setIsExpanded((previous) => !previous);
  }, []);
  const [activeStepId, setActiveStepId] = useState<string | null>(null);

  const layout = useCardLayout(isExpanded, toggle);
  const durationFormatted = formatDuration(data.durationMs);
  const isThinking = data.status === "thinking";

  const title = isThinking
    ? "Thinking in progress…"
    : data.durationMs > 0
      ? `Thought for ${durationFormatted}`
      : "Reasoning summary";
  const model = data.agentModel !== "Reasoning Trace" ? data.agentModel : "";
  const meta = [
    data.steps.length > 0 && `${data.steps.length} ${data.steps.length === 1 ? "step" : "steps"}`,
    data.totalTokens > 0 && `${data.totalTokens.toLocaleString()} tokens`,
  ]
    .filter(Boolean)
    .join(" · ");

  // A trace that was open only because it streamed folds once the thought ends.
  const wasThinking = useRef(isThinking);
  useEffect(() => {
    const finished = wasThinking.current && !isThinking;
    wasThinking.current = isThinking;
    if (finished && autoCollapse && !touched) setIsExpanded(false);
  }, [isThinking, autoCollapse, touched]);

  // The rail is drawn to measured tick positions rather than a percentage of
  // the container: step rows have different heights, so a fraction of the
  // total would stop between ticks instead of on one.
  const [tickCentres, setTickCentres] = useState<number[]>([]);
  const recordTick = useCallback((index: number, y: number) => {
    setTickCentres((current) => {
      // The dot is 14px tall at top: 4, so its centre sits 11px into the row.
      const centre = y + 11;
      if (current[index] === centre) return current;
      const next = current.slice();
      next[index] = centre;
      return next;
    });
  }, []);

  // The rail reaches the newest step that has started, so it advances one tick
  // at a time as the stream produces them.
  const reachedIndex = useMemo(() => {
    let last = -1;
    data.steps.forEach((step, index) => {
      if (step.status === "completed" || step.status === "active") last = index;
    });
    return last;
  }, [data.steps]);

  const railHeight = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const target = reachedIndex >= 0 ? (tickCentres[reachedIndex] ?? 0) : 0;
    if (reduced) {
      railHeight.setValue(target);
      return;
    }
    const animation = Animated.timing(railHeight, {
      toValue: target,
      duration: 220,
      useNativeDriver: false,
    });
    animation.start();
    return () => {
      animation.stop();
    };
  }, [reachedIndex, tickCentres, railHeight, reduced]);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        wrapper: cardFrame(tokens),
        heading: {
          flex: 1,
          minWidth: 0,
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          columnGap: 8,
          rowGap: 2,
        },
        iconBubble: {
          width: 20,
          height: 20,
          borderRadius: radius.chip,
          backgroundColor: isThinking ? tokens.accentBg : tokens.surface2,
          alignItems: "center",
          justifyContent: "center",
        },
        titleText: {
          flexGrow: 1,
          flexShrink: 1,
          minWidth: 0,
          ...(Platform.OS === "web" ? { overflowWrap: "anywhere" } : {}),
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(12.5),
          fontWeight: "600",
          color: tokens.foreground,
        },
        body: {
          paddingHorizontal: 12,
          paddingTop: 8,
          paddingBottom: 4,
          borderTopWidth: 1,
          borderTopColor: tokens.borderSubtle,
          backgroundColor: tokens.surfaceGlass,
        },
        timelineContainer: {
          position: "relative",
          paddingLeft: 20,
        },
        timelineRail: {
          position: "absolute",
          left: 6,
          top: 8,
          width: 2,
          backgroundColor: tokens.borderSubtle,
        },
        stepItem: {
          marginBottom: 10,
          position: "relative",
        },
        stepDot: {
          position: "absolute",
          left: -20,
          top: 4,
          width: 14,
          height: 14,
          alignItems: "center",
          justifyContent: "center",
        },
        stepHeader: {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingVertical: 2,
        },
        stepTitleRow: {
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          flex: 1,
        },
        stepTitle: {
          flexShrink: 1,
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(13),
          fontWeight: "600",
          color: tokens.foreground,
        },
        stepDuration: {
          fontSize: tokens.fs(11),
          color: tokens.foregroundSubtle,
          fontFamily: tokens.fontUi,
        },
        stepContent: {
          fontFamily: tokens.fontUi,
          marginTop: 6,
          fontSize: tokens.fs(12),
          lineHeight: tokens.fs(18),
          color: tokens.foregroundMuted,
        },
        footer: {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "flex-end",
          paddingTop: 8,
          marginTop: 8,
          borderTopWidth: 1,
          borderTopColor: tokens.borderSubtle,
        },
        footerText: {
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(11),
          color: tokens.foregroundSubtle,
        },
        collapseLink: {
          flexDirection: "row",
          alignItems: "center",
          gap: 3,
        },
      }),
    [tokens, isThinking],
  );

  return (
    <View
      {...surfaceProps(frosted, glowing(tokens.isDark), selectionSurface)}
      ref={layout.ref}
      style={styles.wrapper}
    >
      <Pressable
        {...searchableHeader}
        accessibilityRole="button"
        aria-expanded={isExpanded}
        accessibilityState={{ expanded: isExpanded }}
        accessibilityLabel={[title, model, meta].filter(Boolean).join(", ")}
        onPress={toggle}
        style={(state) => [
          headerRow,
          { backgroundColor: tokens.surface1 },
          headerFeedback(tokens, state),
        ]}
      >
        <View style={styles.iconBubble}>
          <Breathe active={isThinking}>
            <Glyph
              name="Brain"
              size={14}
              color={isThinking ? tokens.accent : tokens.foregroundMuted}
            />
          </Breathe>
        </View>
        <View style={styles.heading}>
          <Text selectable numberOfLines={2} style={styles.titleText}>
            {title}
          </Text>
          {model ? (
            <Text selectable numberOfLines={1} style={toolCaption(tokens)}>
              {model}
            </Text>
          ) : null}
          {meta ? (
            <Text selectable style={toolCaption(tokens)}>
              {meta}
            </Text>
          ) : null}
        </View>
        {isThinking && <PulseDot color={tokens.accent} size={5} />}
        <Disclosure expanded={isExpanded} tokens={tokens} />
      </Pressable>

      {isExpanded && (
        <View style={styles.body}>
          <View onLayout={layout.measure} style={styles.timelineContainer}>
            <Animated.View style={[styles.timelineRail, { height: railHeight }]} />

            {data.steps.map((step, stepIndex) => {
              const isStepActive = step.status === "active";
              const isStepDone = step.status === "completed";
              const isDetailOpen = activeStepId === step.id || isStepActive;

              return (
                <View
                  key={step.id}
                  style={styles.stepItem}
                  onLayout={(event) => recordTick(stepIndex, event.nativeEvent.layout.y)}
                >
                  <View style={styles.stepDot}>
                    {/* Done gets the filled disc and tick. A step that has not
                        finished is an empty gray circle, and the rail growing up
                        to it already says which one is current. */}
                    {isStepDone ? (
                      <Glyph name="CheckCircle" size={13} color={tokens.success} />
                    ) : (
                      <Glow active={isStepActive} color={tokens.accent} size={22}>
                        <Glyph
                          name="Circle"
                          size={13}
                          color={isStepActive ? tokens.accent : tokens.foregroundSubtle}
                        />
                      </Glow>
                    )}
                  </View>

                  <Pressable
                    disabled={!step.codeSnippet || isStepActive}
                    accessibilityRole={step.codeSnippet ? "button" : undefined}
                    accessibilityState={step.codeSnippet ? { expanded: isDetailOpen } : undefined}
                    onPress={() => setActiveStepId(activeStepId === step.id ? null : step.id)}
                    style={styles.stepHeader}
                  >
                    <View style={styles.stepTitleRow}>
                      <Text selectable style={styles.stepTitle}>
                        {step.title ? `${step.number}. ${step.title}` : `Step ${step.number}`}
                      </Text>
                    </View>
                    {step.durationMs ? (
                      <Text selectable style={styles.stepDuration}>
                        {formatDuration(step.durationMs)}
                      </Text>
                    ) : null}
                  </Pressable>

                  {step.content ? (
                    <Text selectable style={styles.stepContent}>
                      {step.content}
                    </Text>
                  ) : null}

                  {step.codeSnippet && isDetailOpen && (
                    <SyntaxHighlightBlock
                      code={step.codeSnippet.code}
                      language={step.codeSnippet.language}
                      filename={step.codeSnippet.filename}
                      tokens={tokens}
                      compact
                    />
                  )}
                </View>
              );
            })}
          </View>

          {layout.long && (
            <View style={styles.footer}>
              <Pressable
                onPress={layout.collapse}
                style={styles.collapseLink}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Collapse"
              >
                <Text selectable={false} style={styles.footerText}>
                  Collapse
                </Text>
                <Glyph name="ChevronUp" size={13} color={tokens.foregroundSubtle} />
              </Pressable>
            </View>
          )}
        </View>
      )}
    </View>
  );
}
