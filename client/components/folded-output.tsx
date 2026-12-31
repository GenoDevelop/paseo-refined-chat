import React, { useMemo } from "react";
import { Text, View } from "react-native";
import type { TextStyle } from "react-native";
import { planFold, useFold } from "../fold";
import { FoldBar } from "./fold-bar";
import { renderTerminalOutput, type OpenOutputPath } from "./syntax-highlight";
import { selectionCodeText } from "./selection-actions";
import type { ExtendedThemeTokens } from "./theme-tokens";

interface FoldedOutputProps {
  text: string;
  /** Lines kept visible; zero draws the whole output. */
  limit: number;
  tokens: ExtendedThemeTokens;
  textStyle: TextStyle | TextStyle[];
  /** How a run of lines is drawn; the default colours it like terminal output. */
  render?: (text: string) => React.ReactNode;
  /** Makes the paths the output names pressable; absent, they stay plain text. */
  onPath?: OpenOutputPath;
}

/**
 * Text output that folds to its start and its end. The middle of a long output
 * is rarely what the reader came for, and the end is where the error and the
 * summary are, so both ends stay and the middle sits behind one control.
 */
export function FoldedOutput({ text, limit, tokens, textStyle, render, onPath }: FoldedOutputProps) {
  const draw = render ?? ((run: string) => renderTerminalOutput(run, tokens, onPath));
  const trimmed = text.replace(/\s+$/, "");
  const lines = useMemo(() => trimmed.split("\n"), [trimmed]);
  const plan = useMemo(() => planFold(lines.length, limit, "headTail"), [lines.length, limit]);
  const { folded, open, setOpen, foldRef } = useFold(trimmed, plan);

  if (!plan || !folded) {
    return (
      <View ref={foldRef}>
        <Text selectable {...selectionCodeText} style={textStyle}>
          {draw(text)}
        </Text>
        {open ? (
          <FoldBar hidden={plan?.hidden ?? 0} open tokens={tokens} onPress={() => setOpen(false)} />
        ) : null}
      </View>
    );
  }

  return (
    <View ref={foldRef}>
      <Text selectable {...selectionCodeText} style={textStyle}>
        {draw(lines.slice(0, plan.head).join("\n"))}
      </Text>
      <FoldBar hidden={plan.hidden} open={false} tokens={tokens} onPress={() => setOpen(true)} />
      {plan.tail > 0 ? (
        <Text selectable {...selectionCodeText} style={textStyle}>
          {draw(lines.slice(lines.length - plan.tail).join("\n"))}
        </Text>
      ) : null}
    </View>
  );
}
