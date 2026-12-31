import React from "react";
import { Text, View, type TextStyle, type ViewStyle } from "react-native";
import { Glyph } from "./glyph";
import { Rotate } from "./motion";
import { PulseDot } from "./pulse-dot";
import { selectableSurface, unselectable } from "./selection";
import {
  cardMetrics,
  captionTint,
  radius,
  withAlpha,
  type ExtendedThemeTokens as Tokens,
} from "./theme-tokens";

/** Keep the same reading order and disclosure target for tools and reasoning. */
export function cardFrame(tokens: Tokens): ViewStyle {
  return {
    ...selectableSurface,
    marginVertical: 3,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: tokens.border,
    backgroundColor: tokens.surfaceGlass,
    overflow: "hidden",
  };
}

export const headerRow: ViewStyle = {
  flexDirection: "row",
  alignItems: "center",
  minHeight: cardMetrics.minHeaderHeight,
  paddingHorizontal: 10,
  paddingVertical: 4,
  gap: 7,
};

type Interaction = { pressed: boolean; hovered?: boolean; focused?: boolean };

export function headerFeedback(tokens: Tokens, { pressed, hovered, focused }: Interaction) {
  if (pressed || focused) return { backgroundColor: tokens.accentBg };
  if (hovered) return { backgroundColor: tokens.surface2 };
  return undefined;
}

export function toolCaption(tokens: Tokens): TextStyle {
  return {
    fontFamily: tokens.fontUi,
    fontSize: tokens.fs(cardMetrics.caption),
    fontVariant: ["tabular-nums"],
    color: captionTint(tokens, tokens.foregroundMuted),
    flexShrink: 1,
    minWidth: 0,
  };
}

export function Disclosure({ expanded, tokens }: { expanded: boolean; tokens: Tokens }) {
  return (
    <Rotate active={expanded} degrees={90}>
      <Glyph
        name="ChevronRight"
        size={14}
        color={expanded ? tokens.foreground : tokens.foregroundMuted}
      />
    </Rotate>
  );
}

export function ToolStatus({
  tokens,
  text,
  failed = false,
  running = false,
}: {
  tokens: Tokens;
  text: string;
  failed?: boolean;
  running?: boolean;
}) {
  const tone = failed ? tokens.danger : running ? tokens.accent : tokens.foregroundMuted;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        flexShrink: 1,
        maxWidth: "100%",
        gap: 5,
        backgroundColor: withAlpha(tone, 0.1),
        borderRadius: radius.chip,
        paddingHorizontal: 5,
        paddingVertical: 1,
      }}
    >
      {running && <PulseDot color={captionTint(tokens, tokens.accent)} size={5} />}
      <Text
        style={[
          toolCaption(tokens),
          {
            color: captionTint(tokens, tone),
            fontWeight: "600",
          },
          unselectable,
        ]}
      >
        {text}
      </Text>
    </View>
  );
}
