import React, { useEffect } from "react";
import { Pressable, Text, View } from "react-native";
import { Icon } from "@getpaseo/plugin/client/react-native";
import { Disclosure, ToolStatus, toolCaption } from "./tool-ui";
import { unselectable } from "./selection";
import {
  applyCollapseRule,
  compactKinds,
  closeRun,
  freshView,
  openRun,
  useRunView,
  type RunView,
} from "../card-runs";
import type { CardRunCollapsePreference } from "../preferences";
import type { CollapseKind } from "../tool-collapse";
import { captionTint, radius, withAlpha, type ExtendedThemeTokens } from "./theme-tokens";

interface RunBarProps {
  agentId: string;
  /** The key the card of this row reported to the run store. */
  cardKey: string;
  enabled: boolean;
  rule: CardRunCollapsePreference;
  /** Kinds whose failed cards do not keep a run open: they start collapsed. */
  startCollapsed: readonly CollapseKind[];
  tokens: ExtendedThemeTokens;
}

/**
 * A bar over the first card of a run of consecutive cards: what the cards did,
 * how they are doing, and one press that hides all the others or shows them
 * again. The host draws each card in a row of its own, so the bar cannot wrap
 * them; the transformers project the hidden ones to no row instead.
 */
export function RunBar({ agentId, cardKey, enabled, rule, startCollapsed, tokens }: RunBarProps) {
  const run = useRunView(agentId, cardKey, enabled);
  useEffect(() => {
    if (!enabled || !run?.leads) return;
    // Applying the rule changes the store, which re-renders every bar. Done in
    // the effect, a history with many runs chains one update after another until
    // React gives up (error 185), so it waits for the commit to end.
    const timer = setTimeout(() => {
      // The order shown may be a moment old; a decision to hide cards uses the present one.
      const now = freshView(agentId, cardKey);
      if (now?.leads) applyCollapseRule(cardKey, now, rule, startCollapsed);
    }, 0);
    return () => clearTimeout(timer);
  }, [enabled, run, agentId, cardKey, rule, startCollapsed]);
  if (!enabled || !run?.leads || (!run.closed && !run.hide.length)) return null;

  return (
    <RunBarButton
      run={run}
      tokens={tokens}
      onPress={() => (run.closed ? openRun(cardKey) : closeRun(cardKey, run))}
    />
  );
}

/** The settings sample uses the same button without registering any timeline rows. */
export function RunBarButton({
  run,
  tokens,
  onPress,
}: {
  run: Pick<RunView, "summary" | "kinds" | "count" | "closed" | "running" | "failed">;
  tokens: ExtendedThemeTokens;
  onPress(): void;
}) {
  const status = run.failed > 0 ? `${run.failed} failed` : run.running ? "Working" : null;
  const count = `${run.count} ${run.count === 1 ? "step" : "steps"}`;
  const accent = captionTint(tokens, tokens.accent);
  const caption = toolCaption(tokens);
  const [width, setWidth] = React.useState<number>();
  // Only measure the group bar, never each individual row in the transcript.
  const roomy = width !== undefined && width >= tokens.fs(480);
  const stacked = width !== undefined && width < 40 + tokens.fs(status ? 192 : 130);
  const summary = compactKinds(run.kinds);
  return (
    <Pressable
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      onPress={onPress}
      accessibilityRole="button"
      aria-expanded={!run.closed}
      accessibilityState={{ expanded: !run.closed }}
      hitSlop={3}
      accessibilityLabel={[
        count,
        run.summary,
        status,
        run.failed && run.running ? "Working" : null,
        run.closed ? "Show all" : "Hide all",
      ]
        .filter(Boolean)
        .join(". ")}
      style={({
        pressed,
        hovered,
        focused,
      }: {
        pressed: boolean;
        hovered?: boolean;
        focused?: boolean;
      }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        marginVertical: 3,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: radius.block,
        borderWidth: 1,
        borderColor: focused || pressed ? accent : withAlpha(accent, hovered ? 0.46 : 0.2),
        backgroundColor:
          hovered || pressed ? tokens.accentBg : withAlpha(accent, tokens.isDark ? 0.07 : 0.055),
      })}
    >
      <Icon name="Layers" size={15} color={accent} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            flexWrap: "wrap",
            columnGap: 8,
            rowGap: 2,
          }}
        >
          <Text
            style={[
              caption,
              { fontSize: tokens.fs(12), color: tokens.foreground, fontWeight: "600" },
              unselectable,
            ]}
          >
            {count}
          </Text>
          {!stacked && summary ? (
            <Text
              numberOfLines={1}
              style={[
                caption,
                {
                  flex: 1,
                  fontSize: tokens.fs(11.5),
                  borderLeftWidth: 1,
                  borderLeftColor: withAlpha(accent, 0.24),
                  paddingLeft: 8,
                },
                unselectable,
              ]}
            >
              {summary}
            </Text>
          ) : null}
          {status && (
            <ToolStatus
              text={status}
              tokens={tokens}
              failed={run.failed > 0}
              running={run.running}
            />
          )}
        </View>
        {stacked && summary ? (
          <Text style={[caption, unselectable]} numberOfLines={1}>
            {summary}
          </Text>
        ) : null}
      </View>
      {roomy && (
        <Text style={[caption, { color: accent, fontWeight: "500" }, unselectable]}>
          {run.closed ? "Expand" : "Collapse"}
        </Text>
      )}
      <Disclosure expanded={!run.closed} tokens={tokens} />
    </Pressable>
  );
}
