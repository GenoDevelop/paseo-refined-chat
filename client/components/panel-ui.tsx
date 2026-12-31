import React from "react";
import { ActivityIndicator, Platform, Pressable, Text, View, type TextStyle } from "react-native";
import { Icon, ScrollView } from "@getpaseo/plugin/client/react-native";
import { radius, type ExtendedThemeTokens as Tokens } from "./theme-tokens";
import { hostFontEscape } from "./host-font-escape";

type Children = { tokens: Tokens; children: React.ReactNode };
export type PressState = { pressed: boolean; hovered?: boolean; focused?: boolean };

export function panelText(tokens: Tokens, size = 12, color = tokens.foreground): TextStyle {
  const fontSize = tokens.fs(size);
  return {
    fontFamily: tokens.fontUi,
    fontSize,
    lineHeight: Math.ceil(fontSize * 1.4),
    color,
    minWidth: 0,
    flexShrink: 1,
    ...(Platform.OS === "web" ? { overflowWrap: "anywhere" } : {}),
  };
}

export function Panel({ tokens, children }: Children) {
  return (
    <View
      {...hostFontEscape}
      style={{ flex: 1, minWidth: 0, minHeight: 0, backgroundColor: tokens.surface0 }}
    >
      {children}
    </View>
  );
}

/** Reserve space for the document even with a short window or very large text. */
export function PanelHeader({ tokens, children }: Children) {
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      style={{
        flexGrow: 0,
        flexShrink: 1,
        maxHeight: "48%",
        borderBottomColor: tokens.borderSubtle,
        borderBottomWidth: 1,
      }}
      contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 11, gap: 10 }}
    >
      {children}
    </ScrollView>
  );
}

export function Actions({ children }: { children: React.ReactNode }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
      {children}
    </View>
  );
}

interface ButtonProps {
  tokens: Tokens;
  label: string;
  icon: string;
  accessibilityLabel?: string;
  onPress(): void;
  disabled?: boolean;
  expanded?: boolean;
  iconOnly?: boolean;
}

export function PanelButton({
  tokens,
  label,
  icon,
  accessibilityLabel,
  onPress,
  disabled = false,
  expanded,
  iconOnly,
}: ButtonProps) {
  const color = expanded ? tokens.accent : tokens.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled, expanded }}
      aria-expanded={expanded}
      disabled={disabled}
      onPress={onPress}
      style={({ hovered, focused, pressed }: PressState) => ({
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        minHeight: Platform.OS === "web" ? 31 : 44,
        minWidth: Platform.OS === "web" ? 31 : 44,
        maxWidth: "100%",
        paddingHorizontal: iconOnly ? 5 : 9,
        paddingVertical: 5,
        borderRadius: radius.block,
        borderWidth: 1,
        opacity: disabled ? 0.52 : 1,
        borderColor:
          focused || expanded ? tokens.accent : hovered ? tokens.foregroundMuted : tokens.border,
        backgroundColor:
          expanded || pressed ? tokens.accentBg : hovered ? tokens.surface2 : tokens.surface1,
      })}
    >
      <Icon name={icon} size={14} color={expanded ? tokens.accent : tokens.foregroundMuted} />
      {!iconOnly && (
        <Text style={[panelText(tokens, 12, color), { fontWeight: "500" }]}>{label}</Text>
      )}
    </Pressable>
  );
}

export function PanelState({
  tokens,
  title,
  detail,
  icon,
  error,
  loading,
}: {
  tokens: Tokens;
  title: string;
  detail?: string;
  icon?: string;
  error?: boolean;
  loading?: boolean;
}) {
  const color = error ? tokens.danger : tokens.foregroundMuted;
  return (
    <View
      accessibilityLiveRegion="polite"
      accessibilityRole={error ? "alert" : undefined}
      style={{
        alignItems: "center",
        paddingVertical: 24,
        paddingHorizontal: 16,
        gap: 6,
        maxWidth: 440,
        alignSelf: "center",
      }}
    >
      <View
        style={{
          backgroundColor: error ? tokens.dangerBg : tokens.surface2,
          width: 36,
          height: 36,
          borderRadius: radius.card,
          alignItems: "center",
          justifyContent: "center",
          marginBottom: 4,
        }}
      >
        {loading ? (
          <ActivityIndicator size="small" color={tokens.accent} />
        ) : (
          <Icon name={icon ?? (error ? "AlertCircle" : "FileText")} size={18} color={color} />
        )}
      </View>
      <Text style={[panelText(tokens, 13), { fontWeight: "600", textAlign: "center" }]}>
        {title}
      </Text>
      {!!detail && (
        <Text
          selectable
          style={[panelText(tokens, 12, tokens.foregroundMuted), { textAlign: "center" }]}
        >
          {detail}
        </Text>
      )}
    </View>
  );
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
