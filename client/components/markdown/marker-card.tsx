import React from "react";
import { Pressable, Text, View, type TextStyle } from "react-native";
import { FileTypeLogo } from "../file-type-logo";
import { Glyph } from "../glyph";
import { radius, withAlpha, type ExtendedThemeTokens } from "../theme-tokens";
import { markerText, type CodexMarker } from "./codex-marker";
import { webLinkKeys } from "./link-style";

interface MarkerCardProps {
  marker: CodexMarker;
  tokens: ExtendedThemeTokens;
  paragraph: TextStyle;
  onPress?: () => void;
}

/** A standalone attachment or note. Only a supplied destination makes it a link. */
export function MarkerCard({ marker, tokens, paragraph, onPress }: MarkerCardProps) {
  const { target, title, body, category } = marker;
  const file = target && target.kind !== "web";
  const size = paragraph.fontSize ?? 14;
  const badge =
    target?.kind === "file" &&
    /\.(zip|7z|rar|tar|gz|pdf|docx?|xlsx?|pptx?)(?::[\d-]+)?$/i.exec(target.href)?.[1];
  const location = file ? /^(.*[\\/])[^\\/]+[\\/]?$/.exec(target.href)?.[1] : target?.href;
  const caption = [category !== title ? category : "", location].filter(Boolean).join(" · ");
  const contents = (
    <>
      <View
        style={{
          width: 34,
          height: 34,
          borderRadius: radius.block,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: onPress ? tokens.accentBg : tokens.surface2,
        }}
      >
        {badge ? (
          <Text
            style={{
              color: onPress ? tokens.accent : tokens.foregroundMuted,
              fontFamily: tokens.fontMono,
              fontWeight: "700",
              fontSize: badge.length > 3 ? 10 : 12,
            }}
          >
            {badge.toUpperCase()}
          </Text>
        ) : file ? (
          <FileTypeLogo
            filename={target.kind === "folder" ? target.href + "/" : target.href}
            size="lg"
            foregroundColor={tokens.foreground}
          />
        ) : (
          <Glyph
            name={target ? "BookOpen" : "MessageSquare"}
            size={17}
            color={onPress ? tokens.accent : tokens.foregroundMuted}
          />
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text selectable style={[paragraph, { fontWeight: "600" }]}>
          {title}
        </Text>
        {caption ? (
          <Text
            selectable
            numberOfLines={1}
            ellipsizeMode="middle"
            style={{
              fontFamily: tokens.fontUi,
              fontSize: Math.max(11, size - 2),
              lineHeight: Math.max(15, size * 1.18),
              color: tokens.foregroundMuted,
            }}
          >
            {caption}
          </Text>
        ) : null}
        {body ? (
          <Text selectable style={[paragraph, { marginTop: 2 }]}>
            {body}
          </Text>
        ) : null}
      </View>
      {onPress ? <Glyph name="ChevronRight" size={14} color={tokens.accent} /> : null}
    </>
  );
  const style = {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: radius.block,
    borderWidth: 1,
    borderColor: tokens.border,
    backgroundColor: tokens.surface1,
    width: "100%",
    maxWidth: 640,
  } as const;
  if (!onPress) return <View style={style}>{contents}</View>;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={[category, markerText(marker), target?.href].join(" · ")}
      {...webLinkKeys}
      onPress={onPress}
      style={({
        pressed,
        hovered,
        focused,
      }: {
        pressed: boolean;
        hovered?: boolean;
        focused?: boolean;
      }) => [
        style,
        (hovered || focused) && {
          backgroundColor: tokens.surface2,
          borderColor: withAlpha(tokens.accent, 0.6),
        },
        pressed && { backgroundColor: tokens.accentBg },
      ]}
    >
      {contents}
    </Pressable>
  );
}
