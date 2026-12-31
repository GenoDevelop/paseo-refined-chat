import React, { useMemo } from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { useCopy } from "./use-copy";
import { Glyph } from "./glyph";
import { unselectable } from "./selection";
import { formatMessageTime } from "./message-time";
import { radius } from "./theme-tokens";
import type { ExtendedThemeTokens } from "./theme-tokens";

/**
 * The host's own reply footer — copy, fork and the turn's time — is drawn by
 * the stream layout, not by the message renderer: it walks up from the newest
 * item looking for a `assistant_message` stream item
 * (`agent-stream/layout.ts:102`). A transformed item is projected as
 * `kind: "plugin"` (`plugins/timeline/projection.ts:96`), so once this plugin
 * renders the reply the host finds no assistant and draws no footer.
 *
 * This is the part a plugin can rebuild. Fork is not: it needs the daemon
 * client and a timeline cursor (`hooks/use-fork-agent.ts`), and the plugin SDK
 * exposes neither. Turning "Assistant markdown" off in settings hands the reply
 * back to the host, which brings the full footer with it.
 */
interface AssistantFooterProps {
  /** The reply, copied verbatim — the same text the host would copy. */
  text: string;
  at: Date;
  tokens: ExtendedThemeTokens;
}

export function AssistantFooter({ text, at, tokens }: AssistantFooterProps) {
  const { copy, copied, failed } = useCopy(text);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          flexWrap: "wrap",
          marginTop: 6,
        },
        copyButton: {
          // Pull the button's own padding back so its icon starts on the text
          // column, the way the host footer does.
          marginLeft: -6,
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
          paddingHorizontal: 6,
          paddingVertical: 3,
          borderRadius: radius.block,
          backgroundColor: copied ? tokens.successBg : "transparent",
        },
        copyLabel: {
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(11),
          fontWeight: "500",
          color: failed ? tokens.danger : copied ? tokens.success : tokens.foregroundMuted,
          ...unselectable,
        },
        time: {
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(11),
          color: tokens.foregroundSubtle,
          ...unselectable,
        },
      }),
    [tokens, copied, failed],
  );

  // The label is recomputed on each render rather than ticked: the footer
  // re-renders whenever the turn does, and a stale minute is not worth a timer.
  const time = formatMessageTime(at);

  return (
    <View style={styles.container}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={copied ? "Reply copied" : "Copy reply"}
        onPress={copy}
        hitSlop={6}
        style={styles.copyButton}
      >
        <Glyph
          name={copied ? "Check" : "Copy"}
          size={12}
          color={copied ? tokens.success : tokens.foregroundMuted}
        />
        <Text accessibilityLiveRegion="polite" style={styles.copyLabel}>{failed ? "Copy failed" : copied ? "Copied" : "Copy"}</Text>
      </Pressable>
      <Text style={styles.time}>{time}</Text>
    </View>
  );
}
