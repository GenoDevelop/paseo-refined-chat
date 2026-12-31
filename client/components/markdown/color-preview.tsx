import React, { createContext, useCallback, useContext, useState } from "react";
import { Modal, ScrollView, View, Text, Pressable } from "react-native";
import { useCopy } from "../use-copy";
import { useReducedMotion } from "../reduced-motion";
import type { ExtendedThemeTokens } from "../theme-tokens";
import { hexMatches, hexChannels } from "./hex-color";
const ColorContext = createContext<((hex: string) => void) | null>(null);
export function ColorPreview({
  tokens,
  children,
}: {
  tokens: ExtendedThemeTokens;
  children: React.ReactNode;
}) {
  const [hex, setHex] = useState<string | null>(null);
  const { copy, copied, failed } = useCopy(hex ?? "");
  const reduced = useReducedMotion();
  const c = hex ? hexChannels(hex) : null;
  const open = useCallback((value: string) => setHex(value), []);
  return (
    <ColorContext.Provider value={open}>
      {children}
      {hex && c && (
        <Modal
          visible
          transparent
          animationType={reduced ? "none" : "fade"}
          onRequestClose={() => setHex(null)}
        >
          <View
            style={{
              flex: 1,
              justifyContent: "center",
              alignItems: "center",
              padding: 24,
              backgroundColor: "rgba(0,0,0,0.6)",
            }}
          >
            <Pressable
              accessibilityLabel="Close color preview"
              onPress={() => setHex(null)}
              style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0 }}
            />
            <ScrollView
              accessibilityViewIsModal
              contentContainerStyle={{ padding: 20, gap: 14 }}
              style={{
                flexGrow: 0,
                maxHeight: "100%",
                width: "100%",
                maxWidth: 460,
                borderRadius: 14,
                backgroundColor: tokens.surface0,
              }}
            >
              <Text selectable style={{ color: tokens.foreground, fontSize: 20 }}>
                {hex}
              </Text>
              <View style={{ height: 220, borderRadius: 8, overflow: "hidden" }}>
                {Array.from({ length: 11 }, (_, row) => (
                  <View key={row} style={{ flex: 1, flexDirection: "row" }}>
                    {Array.from({ length: 24 }, (_, col) => (
                      <View
                        key={col}
                        style={{ flex: 1, backgroundColor: (row + col) % 2 ? "#aaa" : "#fff" }}
                      />
                    ))}
                  </View>
                ))}
                <View
                  style={{
                    position: "absolute",
                    top: 0,
                    bottom: 0,
                    left: 0,
                    right: 0,
                    backgroundColor: hex,
                  }}
                />
              </View>
              <Text selectable style={{ color: tokens.foreground }}>
                RGB: {c.r}, {c.g}, {c.b} · Alpha: {Math.round(c.alpha * 100)}%
              </Text>
              <Text selectable style={{ color: tokens.foreground }}>
                HSL: {c.h}°, {c.s}%, {c.l}%
              </Text>
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Pressable accessibilityRole="button" hitSlop={8} onPress={copy}>
                  <Text style={{ color: tokens.foreground }}>
                    {failed ? "Copy unavailable" : copied ? "Copied" : "Copy HEX"}
                  </Text>
                </Pressable>
                <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setHex(null)}>
                  <Text style={{ color: tokens.foreground }}>Close</Text>
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </Modal>
      )}
    </ColorContext.Provider>
  );
}
export function ColorText({ text, prefix = "" }: { text: string; prefix?: string }) {
  const open = useContext(ColorContext),
    matches = hexMatches(text, prefix);
  if (!open || !matches.length) return <>{text}</>;
  const parts: React.ReactNode[] = [];
  let end = 0;
  for (const match of matches) {
    parts.push(
      text.slice(end, match.index),
      match.hex,
      <Text
        key={match.index}
        accessibilityRole="button"
        accessibilityLabel={`Preview color ${match.hex}`}
        onPress={() => open(match.hex)}
        style={{ color: match.hex, textShadowColor: "#888", textShadowRadius: 1 }}
      >
        {" "}
        {"\u25a0"}
      </Text>,
    );
    end = match.index + match.hex.length;
  }
  parts.push(text.slice(end));
  return <>{parts}</>;
}
