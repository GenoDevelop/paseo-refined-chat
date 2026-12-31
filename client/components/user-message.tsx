import { PromptAttachment, PromptThumbnail } from "./prompt-attachment";
import type { PromptImageFile } from "../prompt-images";
import { IOSSelectableProse } from "./ios-selectable-prose";
import React, { useMemo } from "react";
import { View, Text, Pressable, StyleSheet, Platform, useWindowDimensions } from "react-native";
import { useCopy } from "./use-copy";
import { Glyph } from "./glyph";
import { Pop } from "./motion";
import { formatMessageTime } from "./message-time";
import { captionTint, mix, radius } from "./theme-tokens";
import type { ExtendedThemeTokens } from "./theme-tokens";
import { selectableSurface } from "./selection";
import { selectionSurface } from "./selection-actions";
import { planFold, useFold } from "../fold";
import { FoldBar } from "./fold-bar";
import { promptFigures, type TurnUsage } from "./prompt-usage";

export type { TurnUsage } from "./prompt-usage";

/** Typical characters per row of a prompt, used only to decide whether to fold. */
const CHARS_PER_ROW = 70;

interface UserMessageProps {
  text: string;
  timestamp?: Date;
  /** Pasted or attached images, as anything `<Image>` accepts. */
  images?: string[];
  imageFiles?: PromptImageFile[];
  attachmentPending?: boolean;
  tokens: ExtendedThemeTokens;
  /** Absent until the turn reports usage, and absent entirely for turns this
   * client did not observe live — usage is not persisted on timeline items. */
  usage?: TurnUsage | null;
  /** True while the turn is still running, so the figures are still climbing. */
  pending?: boolean;
  /** Lines of the prompt shown before the rest folds; zero shows all. */
  maxLines?: number;
}

/** Keep the right-aligned bubble fitted to its content as usage arrives below. */
export function UserMessage({
  text,
  timestamp,
  images,
  imageFiles,
  attachmentPending,
  tokens,
  usage,
  pending = false,
  maxLines = 0,
}: UserMessageProps) {
  const { copy, copied, failed } = useCopy(text);
  const hasText = text.trim().length > 0;

  // A prompt with a pasted file would push the thread far apart, so a long one
  // keeps its first lines behind a control. Copy still takes the whole prompt.
  // A long paragraph has no line breaks, so each line counts as many rows as
  // it would wrap to; the clamp itself then counts the real wrapped rows.
  const window = useWindowDimensions();
  const columns = Math.max(
    8,
    Math.min(
      CHARS_PER_ROW,
      Math.floor((window.width * 0.82 - 48) / (tokens.fs(14) * 0.52 * (window.fontScale || 1))),
    ),
  );
  const estimatedRows = useMemo(
    () =>
      text
        .replace(/\s+$/, "")
        .split("\n")
        .reduce((rows, line) => rows + Math.max(1, Math.ceil(line.length / columns)), 0),
    [text, columns],
  );
  const plan = useMemo(() => planFold(estimatedRows, maxLines, "head"), [estimatedRows, maxLines]);
  const { folded, open, setOpen, foldRef } = useFold(text, plan);

  const styles = useMemo(() => {
    const caption = {
      fontFamily: tokens.fontUi,
      fontSize: tokens.fs(11),
      color: tokens.userTextMuted,
      flexShrink: 1,
      minWidth: 0,
    };
    return StyleSheet.create({
      container: {
        alignSelf: "flex-end",
        maxWidth: "82%",
        minWidth: 0,
        alignItems: "flex-end",
        gap: 3,
        ...selectableSurface,
      },
      bubble: {
        maxWidth: "100%",
        minWidth: 0,
        gap: 6,
        paddingVertical: 8,
        paddingHorizontal: 11,
        borderRadius: radius.card,
        borderBottomRightRadius: radius.chip,
        borderWidth: 1,
        backgroundColor: tokens.userSurface,
        borderColor: tokens.userBorder,
      },
      footer: {
        flexDirection: "row-reverse",
        flexWrap: "wrap",
        alignItems: "center",
        maxWidth: "100%",
        columnGap: 10,
        rowGap: 2,
      },
      metaRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "flex-end",
        flexWrap: "wrap",
        maxWidth: "100%",
        columnGap: 6,
        rowGap: 2,
      },
      label: {
        ...caption,
        color: captionTint(tokens, tokens.foregroundMuted),
        fontWeight: "600",
      },
      copyButton: {
        alignItems: "center",
        justifyContent: "center",
        width: 24,
        height: 21,
        borderRadius: radius.chip,
      },
      clock: { ...caption, textAlign: "right", fontVariant: ["tabular-nums"] },
      text: {
        fontFamily: tokens.fontUi,
        fontSize: tokens.fs(14),
        lineHeight: tokens.fs(20),
        color: tokens.userText,
        ...(Platform.OS === "web" ? { overflowWrap: "anywhere" } : {}),
      },
      imageRow: {
        flexDirection: "row",
        alignItems: "flex-start",
        flexWrap: "wrap",
        gap: 7,
      },
      usageRow: {
        paddingHorizontal: 7,
        paddingVertical: 3,
        borderRadius: radius.chip,
        backgroundColor: tokens.surface1,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "flex-end",
        flexWrap: "wrap",
        maxWidth: "100%",
        columnGap: 10,
        rowGap: 3,
      },
      usageKey: { ...caption, maxWidth: "100%", textAlign: "right" },
      usageValue: {
        fontVariant: ["tabular-nums"],
        fontWeight: "500",
        color: mix(tokens.userTextMuted, tokens.userText, 0.47),
      },
    });
  }, [tokens]);

  const hasImages = Boolean(images?.length || imageFiles?.length);
  const figures = promptFigures(usage);
  const counting = Boolean(usage && pending);

  return (
    <View ref={foldRef} {...selectionSurface} style={styles.container}>
      <View style={styles.bubble}>
        {!hasText && !hasImages && (
          <Text accessibilityLiveRegion="polite" style={styles.text}>
            {attachmentPending ? "Loading attachment…" : "Attachment unavailable"}
          </Text>
        )}
        {hasText ? (
          Platform.OS !== "ios" || (plan && folded) ? (
            <Text
              selectable={Platform.OS !== "android" || !plan || !folded}
              style={styles.text}
              numberOfLines={plan && folded ? maxLines : undefined}
            >
              {text}
            </Text>
          ) : (
            <IOSSelectableProse
              markdown={text.replace(/([\\`*_{}\[\]()#+.!>|~-])/g, "\\$1")}
              textStyle={styles.text}
            >
              <Text selectable style={styles.text}>
                {text}
              </Text>
            </IOSSelectableProse>
          )
        ) : null}
        {hasText && plan ? (
          <FoldBar
            hidden={plan.hidden}
            open={open}
            tokens={tokens}
            closedLabel="Show full prompt"
            onPress={() => setOpen(!open)}
          />
        ) : null}

        {hasImages && (
          <View style={styles.imageRow}>
            {images?.map((uri, index) => (
              <PromptThumbnail
                key={index}
                uri={uri}
                label="Attached image"
                action={`Enlarge attached image ${index + 1}`}
                tokens={tokens}
              />
            ))}
            {imageFiles?.map((file) => (
              <PromptAttachment
                key={JSON.stringify([file.id, file.path, file.mimeType, file.size])}
                file={file}
                tokens={tokens}
              />
            ))}
          </View>
        )}
      </View>
      <View style={styles.footer}>
        <View style={styles.metaRow}>
          <Text selectable style={styles.clock}>
            <Text style={styles.label}>You</Text>
            {timestamp ? `  ${formatMessageTime(timestamp)}` : ""}
          </Text>
          {failed && (
            <Text
              accessibilityRole="alert"
              style={[styles.clock, { color: captionTint(tokens, tokens.danger) }]}
            >
              Copy failed
            </Text>
          )}
          {hasText && (
            <Pressable
              onPress={copy}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={copied ? "Prompt copied" : "Copy prompt"}
              accessibilityLiveRegion="polite"
              style={({
                pressed,
                hovered,
                focused,
              }: {
                pressed: boolean;
                hovered?: boolean;
                focused?: boolean;
              }) => [
                styles.copyButton,
                (hovered || focused) && { backgroundColor: tokens.surface2 },
                pressed && { backgroundColor: tokens.accentBg },
                copied && { backgroundColor: tokens.successBg },
                failed && { backgroundColor: tokens.dangerBg },
              ]}
            >
              <Pop trigger={copied}>
                <Glyph
                  name={copied ? "Check" : "Copy"}
                  size={13}
                  color={
                    copied
                      ? captionTint(tokens, tokens.success)
                      : failed
                        ? tokens.danger
                        : tokens.userTextMuted
                  }
                />
              </Pop>
            </Pressable>
          )}
        </View>
        {(figures.length > 0 || counting) && (
          <View style={styles.usageRow}>
            {figures.map(({ label, value }) => (
              <Text key={label} selectable style={styles.usageKey}>
                {label} <Text style={styles.usageValue}>{value}</Text>
              </Text>
            ))}
            {counting ? (
              <Text selectable style={styles.usageKey}>
                counting…
              </Text>
            ) : null}
          </View>
        )}
      </View>
    </View>
  );
}
