import React, { useMemo, useState } from "react";
import { View, Text, Pressable } from "react-native";
import { Icon } from "@getpaseo/plugin/client/react-native";
import type { ExtendedThemeTokens } from "./components/theme-tokens";
import { PanelButton, panelText, type PressState } from "./components/panel-ui";
import { SyntaxHighlightBlock } from "./components/syntax-highlight";
import { buildUnifiedDiffText } from "./components/diff-text";
import { useConversationHistory } from "./conversation-history";
import { outlineEntries, outlineKey, outlineTime } from "./conversation-outline";
import { planTitle } from "./plan";

export function PlanComparison({
  agentId,
  callId,
  markdown,
  tokens,
}: {
  agentId: string;
  callId?: string;
  markdown: string;
  tokens: ExtendedThemeTokens;
}) {
  const { history, loading, error, load } = useConversationHistory(agentId);
  const [selectedId, select] = useState<string | null>(null);
  const candidates = useMemo(
    () =>
      outlineEntries(history.rows)
        .filter((entry) => entry.kind === "Plan" && (!callId || entry.callId !== callId))
        .reverse(),
    [history.rows, callId],
  );
  const keyOf = (entry: (typeof candidates)[number]) =>
    JSON.stringify([history.epoch, outlineKey(entry)]);
  const selected = candidates.find((entry) => keyOf(entry) === selectedId);
  const diff = useMemo(
    () => (selected ? buildUnifiedDiffText(selected.body, markdown) : ""),
    [markdown, selected?.body],
  );
  const label = panelText(tokens, 12);
  const muted = panelText(tokens, 11, tokens.foregroundMuted);
  const title = planTitle(markdown);
  return (
    <View style={{ minWidth: 0, gap: 12 }}>
      <View style={{ backgroundColor: tokens.surface1, borderRadius: 8, padding: 11, gap: 3 }}>
        <Text style={muted}>Current plan (new)</Text>
        <Text selectable style={[label, { fontWeight: "600" }]}>
          {title}
        </Text>
        {selected && (
          <>
            <View style={{ height: 1, backgroundColor: tokens.borderSubtle, marginVertical: 6 }} />
            <Text style={muted}>Baseline (old)</Text>
            <Text selectable style={[label, { fontWeight: "600" }]}>
              {selected.title}
            </Text>
            <Text style={muted}>{outlineTime(selected.timestamp)}</Text>
          </>
        )}
      </View>
      {selected ? (
        <>
          <View style={{ alignItems: "flex-start", gap: 10 }}>
            <PanelButton
              tokens={tokens}
              label="Choose another plan"
              icon="ArrowLeft"
              onPress={() => select(null)}
            />
            {diff ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
                <Text style={panelText(tokens, 11, tokens.success)}>+ Added</Text>
                <Text style={panelText(tokens, 11, tokens.danger)}>− Removed</Text>
              </View>
            ) : null}
          </View>
          {diff ? (
            <SyntaxHighlightBlock
              code={diff}
              language="diff"
              filename="plan.md"
              tokens={tokens}
              showLineNumbers={false}
              compact
            />
          ) : (
            <Text style={panelText(tokens, 12, tokens.success)}>No Markdown differences.</Text>
          )}
        </>
      ) : (
        <>
          {candidates.length > 0 && (
            <Text style={label}>Choose another plan from this conversation as the baseline.</Text>
          )}
          <View style={{ gap: 6 }}>
            {candidates.map((entry) => (
              <Pressable
                key={keyOf(entry)}
                accessibilityRole="button"
                onPress={() => select(keyOf(entry))}
                style={({ pressed, hovered, focused }: PressState) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  padding: 10,
                  borderWidth: 1,
                  borderRadius: 8,
                  borderColor: focused ? tokens.accent : tokens.border,
                  backgroundColor: pressed
                    ? tokens.accentBg
                    : hovered
                      ? tokens.surface2
                      : tokens.surface1,
                })}
              >
                <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                  <Text style={[label, { fontWeight: "500" }]} numberOfLines={3}>
                    {entry.title}
                  </Text>
                  <Text style={muted}>
                    {[entry.status, outlineTime(entry.timestamp)].filter(Boolean).join(" · ")}
                  </Text>
                </View>
                <Icon name="ChevronRight" size={14} color={tokens.foregroundMuted} />
              </Pressable>
            ))}
          </View>
          {!loading && !error && !candidates.length && (
            <Text style={label}>
              {history.older
                ? "No other plans in the loaded history."
                : "No other plans found in this conversation."}
            </Text>
          )}
          {history.older && (
            <PanelButton
              tokens={tokens}
              label="Load earlier history"
              icon="History"
              disabled={loading}
              onPress={() => void load(history.cursor)}
            />
          )}
        </>
      )}
      {loading && (
        <Text style={muted} accessibilityLiveRegion="polite">
          Loading plans…
        </Text>
      )}
      {error && (
        <Text accessibilityRole="alert" style={panelText(tokens, 12, tokens.danger)}>
          {error}
        </Text>
      )}
      {error && (
        <PanelButton
          tokens={tokens}
          label="Retry"
          icon="RefreshCw"
          disabled={loading}
          onPress={() => void load()}
        />
      )}
    </View>
  );
}
