import { useReducedMotion } from "./components/reduced-motion";
import React, { useEffect, useRef, useState } from "react";
import { Animated, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Glyph } from "./components/glyph";
import { radius, spacing, type ExtendedThemeTokens } from "./components/theme-tokens";
import {
  HEX_COLOR,
  LINE_LIMIT_MAX,
  TYPOGRAPHY_SCALE_MIN,
  TYPOGRAPHY_SCALE_MAX,
  sanitizeFontFamily,
} from "./preferences";
const HUE_STEPS = 24;

/** One hue at the picker's fixed saturation and lightness, as hex. */
function hueToHex(hue: number): string {
  const saturation = 0.72;
  const lightness = 0.55;
  const a = saturation * Math.min(lightness, 1 - lightness);
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12;
    const value = lightness - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(255 * value)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

/**
 * A colour picker from the runtime's own primitives: a strip of hue steps for
 * a quick pick and a hex field for an exact colour. The plugin sandbox admits
 * no SVG for a gradient, and twenty-four steps read as continuous at this width.
 */
function ColourPicker({
  hex,
  onChange,
  onDraft,
  tokens,
}: {
  hex: string;
  onChange(hex: string): void;
  onDraft?(hex?: string): void;
  tokens: ExtendedThemeTokens;
}) {
  const [draft, setDraft] = useState(hex);
  useEffect(() => setDraft(hex), [hex]);
  const valid = HEX_COLOR.test(draft);

  function commit() {
    onDraft?.();
    if (valid) onChange(draft.toLowerCase());
    else setDraft(hex);
  }

  return (
    <View style={styles.picker}>
      <View style={styles.hueStrip}>
        {Array.from({ length: HUE_STEPS }, (_, index) => {
          const hue = Math.round((360 / HUE_STEPS) * index);
          const color = hueToHex(hue);
          return (
            <Pressable
              key={hue}
              accessibilityRole="button"
              accessibilityLabel={`Hue ${hue} degrees`}
              onPress={() => onChange(color)}
              style={[styles.hueChip, { backgroundColor: color }]}
            />
          );
        })}
      </View>
      <View style={styles.percentInputRow}>
        <View
          style={[
            styles.swatch,
            styles.pickerSwatch,
            { backgroundColor: valid ? draft : tokens.border },
          ]}
        />
        <TextInput
          value={draft}
          onChangeText={(text) => {
            setDraft(text);
            onDraft?.(HEX_COLOR.test(text) ? text : undefined);
          }}
          onBlur={commit}
          onSubmitEditing={commit}
          accessibilityLabel="Hex colour"
          maxLength={7}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          placeholder="#6366f1"
          placeholderTextColor={tokens.foregroundSubtle}
          style={[
            styles.percentInput,
            styles.hexInput,
            {
              color: tokens.foreground,
              backgroundColor: tokens.surface2,
              borderColor: valid ? tokens.border : tokens.danger,
              fontFamily: tokens.fontUi,
            },
          ]}
        />
      </View>
    </View>
  );
}

/**
 * A choice row whose options carry a swatch; Custom reveals the colour picker.
 * With `enabled` given the row carries a switch, and the colours show only
 * while it is on.
 */
export function ColourRow<T extends string>({
  title,
  description,
  value,
  options,
  customHex,
  enabled,
  onEnabled,
  onChange,
  onCustomHex,
  onDraft,
  tokens,
}: {
  title: string;
  description: string;
  value: T | "custom";
  options: ReadonlyArray<{
    value: T;
    label: string;
    color: string | undefined;
  }>;
  customHex: string;
  enabled?: boolean;
  onEnabled?(next: boolean): void;
  onChange(value: T | "custom"): void;
  onCustomHex(hex: string): void;
  onDraft?(hex?: string): void;
  tokens: ExtendedThemeTokens;
}) {
  const all: ReadonlyArray<{
    value: T | "custom";
    label: string;
    color: string | undefined;
  }> = [...options, { value: "custom", label: "Custom", color: customHex }];
  return (
    <View style={[styles.row, { borderTopColor: tokens.borderSubtle }]}>
      <View style={styles.toggleRow}>
        <View style={styles.toggleText}>
          <Text style={[styles.rowTitle, { color: tokens.foreground, fontFamily: tokens.fontUi }]}>
            {title}
          </Text>
          <Text
            style={[
              styles.rowDescription,
              { color: tokens.foregroundMuted, fontFamily: tokens.fontUi },
            ]}
          >
            {description}
          </Text>
        </View>
        {onEnabled ? (
          <Toggle value={enabled ?? true} onChange={onEnabled} label={title} tokens={tokens} />
        ) : null}
      </View>
      {enabled === false ? null : (
        <View style={styles.options}>
          {all.map((option) => {
            const selected = option.value === value;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="button"
                accessibilityLabel={`${title}: ${option.label}`}
                accessibilityState={{ selected }}
                onPress={() => onChange(option.value)}
                style={[
                  styles.option,
                  styles.swatchOption,
                  {
                    backgroundColor: selected ? tokens.accentBg : tokens.surface2,
                    borderColor: selected ? tokens.accent : tokens.borderSubtle,
                  },
                ]}
              >
                <View style={[styles.swatch, { backgroundColor: option.color ?? tokens.border }]} />
                <Text
                  style={[
                    styles.optionLabel,
                    {
                      color: selected ? tokens.accent : tokens.foregroundMuted,
                      fontFamily: tokens.fontUi,
                    },
                  ]}
                >
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
      {enabled !== false && value === "custom" ? (
        <ColourPicker hex={customHex} onChange={onCustomHex} onDraft={onDraft} tokens={tokens} />
      ) : null}
    </View>
  );
}

const TRACK_WIDTH = 38;
const TRACK_HEIGHT = 22;
const KNOB = 16;

/**
 * An on/off control that reads as one. A pair of buttons states the value
 * twice — the label and the selection — and a reader has to compare them to
 * learn which way it is set.
 */
function Toggle({
  value,
  onChange,
  label,
  tokens,
}: {
  value: boolean;
  onChange(next: boolean): void;
  label: string;
  tokens: ExtendedThemeTokens;
}) {
  const reduced = useReducedMotion();
  const position = useRef(new Animated.Value(value ? 1 : 0)).current;

  useEffect(() => {
    if (reduced) {
      position.setValue(value ? 1 : 0);
      return;
    }
    const animation = Animated.timing(position, {
      toValue: value ? 1 : 0,
      duration: 140,
      useNativeDriver: Platform.OS !== "web",
    });
    animation.start();
    return () => animation.stop();
  }, [value, position, reduced]);

  return (
    <Pressable
      accessibilityRole="switch"
      hitSlop={10}
      // React Native Web does not map `accessibilityState.checked` onto a
      // Pressable, so the ARIA attribute is set directly as well.
      aria-checked={value}
      accessibilityState={{ checked: value }}
      accessibilityLabel={label}
      onPress={() => onChange(!value)}
      style={[
        styles.track,
        {
          backgroundColor: value ? tokens.accent : tokens.surface2,
          borderColor: value ? tokens.accent : tokens.border,
        },
      ]}
    >
      <Animated.View
        style={[
          styles.knob,
          {
            backgroundColor: value ? tokens.accentForeground : tokens.foregroundMuted,
            transform: [
              {
                translateX: position.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, TRACK_WIDTH - KNOB - 6],
                }),
              },
            ],
          },
        ]}
      />
    </Pressable>
  );
}

/** A row whose control is a toggle: text on the left, switch on the right. */
export function ToggleRow({
  title,
  description,
  value,
  onChange,
  tokens,
}: {
  title: string;
  description: string;
  value: boolean;
  onChange(next: boolean): void;
  tokens: ExtendedThemeTokens;
}) {
  return (
    <View style={[styles.row, styles.toggleRow, { borderTopColor: tokens.borderSubtle }]}>
      <View style={styles.toggleText}>
        <Text style={[styles.rowTitle, { color: tokens.foreground, fontFamily: tokens.fontUi }]}>
          {title}
        </Text>
        <Text
          style={[
            styles.rowDescription,
            { color: tokens.foregroundMuted, fontFamily: tokens.fontUi },
          ]}
        >
          {description}
        </Text>
      </View>
      <Toggle value={value} onChange={onChange} label={title} tokens={tokens} />
    </View>
  );
}

function OptionButton({
  label,
  selected,
  disabled = false,
  onPress,
  tokens,
}: {
  label: string;
  selected: boolean;
  disabled?: boolean;
  onPress(): void;
  tokens: ExtendedThemeTokens;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.option,
        disabled && styles.dimmed,
        {
          backgroundColor: selected ? tokens.accentBg : tokens.surface2,
          borderColor: selected ? tokens.accent : tokens.borderSubtle,
        },
      ]}
    >
      <Text
        style={[
          styles.optionLabel,
          {
            color: selected ? tokens.accent : tokens.foregroundMuted,
            fontFamily: tokens.fontUi,
          },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** A free-text family name, applied on blur or Enter, shown as typed. */
export function FontFamilyRow({
  value,
  onChange,
  onDraft,
  tokens,
}: {
  value: string;
  onChange(value: string): void;
  onDraft?(value?: string): void;
  tokens: ExtendedThemeTokens;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    onDraft?.();
    const clean = sanitizeFontFamily(draft);
    setDraft(clean);
    if (clean !== value) onChange(clean);
  };
  return (
    <View style={[styles.row, { borderTopColor: tokens.borderSubtle }]}>
      <Text style={[styles.rowTitle, { color: tokens.foreground, fontFamily: tokens.fontUi }]}>
        Custom code font
      </Text>
      <Text
        style={[
          styles.rowDescription,
          { color: tokens.foregroundMuted, fontFamily: tokens.fontUi },
        ]}
      >
        The name of one installed font, for example JetBrains Mono. If it is not installed, code
        uses Paseo's Code font.
      </Text>
      <TextInput
        value={draft}
        onChangeText={(text) => {
          setDraft(text);
          onDraft?.(sanitizeFontFamily(text));
        }}
        onBlur={commit}
        onSubmitEditing={commit}
        accessibilityLabel="Custom code font"
        maxLength={80}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        placeholder="JetBrains Mono"
        placeholderTextColor={tokens.foregroundSubtle}
        style={[
          styles.percentInput,
          styles.familyInput,
          {
            color: tokens.foreground,
            backgroundColor: tokens.surface2,
            borderColor: tokens.border,
            fontFamily: tokens.fontUi,
          },
        ]}
      />
    </View>
  );
}

export function ChoiceRow<T extends string>({
  title,
  description,
  value,
  options,
  onChange,
  tokens,
}: {
  title: string;
  description: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange(value: T): void;
  tokens: ExtendedThemeTokens;
}) {
  return (
    <View style={[styles.row, { borderTopColor: tokens.borderSubtle }]}>
      <Text style={[styles.rowTitle, { color: tokens.foreground, fontFamily: tokens.fontUi }]}>
        {title}
      </Text>
      <Text
        style={[
          styles.rowDescription,
          { color: tokens.foregroundMuted, fontFamily: tokens.fontUi },
        ]}
      >
        {description}
      </Text>
      <View style={styles.options}>
        {options.map((option) => (
          <OptionButton
            key={option.value}
            label={option.label}
            selected={value === option.value}
            onPress={() => onChange(option.value)}
            tokens={tokens}
          />
        ))}
      </View>
    </View>
  );
}

/** A row of independent choices, each switched on or off; the selected ones are active. */
export function MultiChoiceRow<T extends string>({
  title,
  description,
  value,
  options,
  lockedValues = [],
  lockedHint,
  onChange,
  tokens,
}: {
  title: string;
  description: string;
  value: readonly T[];
  options: ReadonlyArray<{ value: T; label: string }>;
  /** Choices another setting already settles: shown dimmed and not selectable. */
  lockedValues?: readonly T[];
  lockedHint?: string;
  onChange(value: T[]): void;
  tokens: ExtendedThemeTokens;
}) {
  return (
    <View style={[styles.row, { borderTopColor: tokens.borderSubtle }]}>
      <Text style={[styles.rowTitle, { color: tokens.foreground, fontFamily: tokens.fontUi }]}>
        {title}
      </Text>
      <Text
        style={[
          styles.rowDescription,
          { color: tokens.foregroundMuted, fontFamily: tokens.fontUi },
        ]}
      >
        {description}
      </Text>
      <View style={styles.options}>
        {options.map((option) => {
          const selected = value.includes(option.value);
          return (
            <OptionButton
              key={option.value}
              label={option.label}
              selected={selected}
              disabled={lockedValues.includes(option.value)}
              onPress={() =>
                onChange(
                  options
                    .map((entry) => entry.value)
                    .filter((entry) =>
                      entry === option.value ? !selected : value.includes(entry),
                    ),
                )
              }
              tokens={tokens}
            />
          );
        })}
      </View>
      {lockedHint && lockedValues.length > 0 ? (
        <Text
          style={[
            styles.rowDescription,
            { color: tokens.foregroundMuted, fontFamily: tokens.fontUi },
          ]}
        >
          {lockedHint}
        </Text>
      ) : null}
    </View>
  );
}

/** User-editable percent instead of fixed Small/Large presets. */
export function PercentageRow({
  title,
  description,
  value,
  onChange,
  onDraft,
  tokens,
  min = TYPOGRAPHY_SCALE_MIN,
  max = TYPOGRAPHY_SCALE_MAX,
}: {
  title: string;
  description: string;
  value: number;
  onChange(value: number): void;
  onDraft?(value?: number): void;
  tokens: ExtendedThemeTokens;
  min?: number;
  max?: number;
}) {
  const format = (scale: number) => String(Math.round(scale * 10000) / 100);
  const [draft, setDraft] = useState(() => format(value));
  const [invalid, setInvalid] = useState(false);

  // A reset or a change from elsewhere should update the editor immediately.
  useEffect(() => {
    setDraft(format(value));
    setInvalid(false);
  }, [value]);

  function parse(text: string) {
    const input = text.trim().replace(/%$/, "").trim().replace(",", ".");
    const percent = input ? Number(input) : NaN;
    if (!Number.isFinite(percent) || percent < min * 100 || percent > max * 100) return;
    return Math.round(percent * 100) / 10000;
  }

  function commit() {
    onDraft?.();
    const next = parse(draft);
    if (next === undefined) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setDraft(format(next));
    if (next !== value) onChange(next);
  }

  return (
    <View style={[styles.row, { borderTopColor: tokens.borderSubtle }]}>
      <Text style={[styles.rowTitle, { color: tokens.foreground, fontFamily: tokens.fontUi }]}>
        {title}
      </Text>
      <Text
        style={[
          styles.rowDescription,
          { color: tokens.foregroundMuted, fontFamily: tokens.fontUi },
        ]}
      >
        {description}
      </Text>
      <View style={styles.percentInputRow}>
        <TextInput
          value={draft}
          onChangeText={(next) => {
            setDraft(next);
            setInvalid(false);
            onDraft?.(parse(next));
          }}
          onBlur={commit}
          onSubmitEditing={commit}
          accessibilityLabel={title}
          accessibilityHint="Enter a percentage and press Enter to apply"
          keyboardType="decimal-pad"
          returnKeyType="done"
          maxLength={9}
          style={[
            styles.percentInput,
            {
              color: tokens.foreground,
              backgroundColor: tokens.surface2,
              borderColor: invalid ? tokens.danger : tokens.border,
              fontFamily: tokens.fontUi,
            },
          ]}
        />
        <Text style={[styles.percentUnit, { color: tokens.foreground, fontFamily: tokens.fontUi }]}>
          %
        </Text>
      </View>
      {invalid ? (
        <Text style={[styles.rowDescription, { color: tokens.danger }]}>
          Enter a value from {Math.round(min * 100)}% to {Math.round(max * 100)}
          %.
        </Text>
      ) : null}
    </View>
  );
}

/**
 * A limit that can be switched off. Off is stored as zero, so saved settings
 * keep their meaning; switching on again restores the last number used.
 */
export function LimitRow({
  title,
  description,
  value,
  fallback,
  unit = "lines",
  disabled = false,
  onChange,
  onDraft,
  tokens,
}: {
  title: string;
  description: string;
  value: number;
  /** The number a switch-on uses when none was set this session. */
  fallback: number;
  unit?: string;
  /** Dimmed and inert when another setting makes this one moot. */
  disabled?: boolean;
  onChange(value: number): void;
  onDraft?(value?: number): void;
  tokens: ExtendedThemeTokens;
}) {
  const [draft, setDraft] = useState(() => String(value));
  const [invalid, setInvalid] = useState(false);
  const lastOn = useRef(value > 0 ? value : fallback);
  if (value > 0) lastOn.current = value;

  useEffect(() => {
    setDraft(String(value));
    setInvalid(false);
  }, [value]);

  function parse(text: string) {
    const lines = Number(text.trim());
    return Number.isInteger(lines) && lines >= 1 && lines <= LINE_LIMIT_MAX ? lines : undefined;
  }

  function commit() {
    onDraft?.();
    const lines = parse(draft);
    if (lines === undefined) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setDraft(String(lines));
    if (lines !== value) onChange(lines);
  }

  const on = value > 0;
  return (
    <View
      style={[styles.row, { borderTopColor: tokens.borderSubtle }, disabled && styles.dimmed]}
      pointerEvents={disabled ? "none" : "auto"}
    >
      <View style={styles.toggleRow}>
        <View style={styles.toggleText}>
          <Text style={[styles.rowTitle, { color: tokens.foreground, fontFamily: tokens.fontUi }]}>
            {title}
          </Text>
          <Text
            style={[
              styles.rowDescription,
              { color: tokens.foregroundMuted, fontFamily: tokens.fontUi },
            ]}
          >
            {description}
          </Text>
        </View>
        <Toggle
          value={on}
          onChange={(next) => onChange(next ? lastOn.current : 0)}
          label={title}
          tokens={tokens}
        />
      </View>
      {on ? (
        <View style={styles.percentInputRow}>
          <TextInput
            value={draft}
            onChangeText={(next) => {
              setDraft(next);
              setInvalid(false);
              onDraft?.(parse(next));
            }}
            onBlur={commit}
            onSubmitEditing={commit}
            accessibilityLabel={`${title}: number of ${unit}`}
            accessibilityHint={`Enter a number of ${unit} and press Enter to apply`}
            keyboardType="number-pad"
            returnKeyType="done"
            maxLength={5}
            editable={!disabled}
            style={[
              styles.percentInput,
              {
                color: tokens.foreground,
                backgroundColor: tokens.surface2,
                borderColor: invalid ? tokens.danger : tokens.border,
                fontFamily: tokens.fontUi,
              },
            ]}
          />
          <Text
            style={[styles.percentUnit, { color: tokens.foreground, fontFamily: tokens.fontUi }]}
          >
            {unit}
          </Text>
        </View>
      ) : null}
      {invalid ? (
        <Text style={[styles.rowDescription, { color: tokens.danger }]}>
          Enter a whole number from 1 to {LINE_LIMIT_MAX}.
        </Text>
      ) : null}
    </View>
  );
}

const SECTIONS_KEY = "paseo/refined-chat/settings-sections/v1";

function readSectionState(): Record<string, boolean> {
  try {
    const stored = (globalThis as { localStorage?: Storage }).localStorage?.getItem(SECTIONS_KEY);
    const parsed: unknown = stored ? JSON.parse(stored) : {};
    return parsed && typeof parsed === "object" ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

/**
 * A titled group of settings that folds. Whether it is open is remembered on
 * this client, apart from the settings themselves, so Reset defaults does not
 * rearrange the page.
 */
export function Section({
  id,
  title,
  description,
  defaultOpen,
  tokens,
  children,
}: {
  id: string;
  title: string;
  description: string;
  defaultOpen: boolean;
  tokens: ExtendedThemeTokens;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(() => readSectionState()[id] ?? defaultOpen);

  function toggle() {
    const next = !open;
    setOpen(next);
    try {
      (globalThis as { localStorage?: Storage }).localStorage?.setItem(
        SECTIONS_KEY,
        JSON.stringify({ ...readSectionState(), [id]: next }),
      );
    } catch {
      // Storage can be disabled: the section still folds for this session.
    }
  }

  return (
    <View
      style={[
        styles.card,
        {
          borderColor: tokens.borderSubtle,
          backgroundColor: tokens.surfaceGlass,
          // The accent edge and tinted header set each group apart from the next.
          borderLeftWidth: 3,
          borderLeftColor: tokens.accent,
        },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        aria-expanded={open}
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${title}, ${open ? "collapse" : "expand"}`}
        onPress={toggle}
        style={[
          styles.sectionHeader,
          { backgroundColor: open ? tokens.surface2 : tokens.surface1 },
        ]}
      >
        <View style={styles.sectionText}>
          <Text
            style={[styles.sectionTitle, { color: tokens.foreground, fontFamily: tokens.fontUi }]}
          >
            {title}
          </Text>
          <Text
            style={[
              styles.rowDescription,
              { color: tokens.foregroundMuted, fontFamily: tokens.fontUi },
            ]}
          >
            {description}
          </Text>
        </View>
        <Glyph name={open ? "ChevronUp" : "ChevronDown"} size={16} color={tokens.accent} />
      </Pressable>
      {open ? children : null}
    </View>
  );
}

export const styles = StyleSheet.create({
  // No `flex: 1` here. The host mounts a settings screen inside a plain
  // column `View` (app `plugins/settings/index.tsx:107`), and React Native Web
  // compiles `flex: 1` to `flex: 1 1 0%` — a zero basis in a container that
  // sizes to its content, so the whole page collapses to nothing.
  container: { alignSelf: "stretch", padding: 16, gap: 12 },
  dimmed: { opacity: 0.4 },
  toggleRow: { flexDirection: "row", alignItems: "center", gap: spacing.card },
  // The text column takes the slack so a long description wraps instead of
  // pushing the switch off the card.
  toggleText: { flex: 1, minWidth: 0, gap: spacing.xs },
  track: {
    width: TRACK_WIDTH,
    height: TRACK_HEIGHT,
    borderRadius: TRACK_HEIGHT / 2,
    borderWidth: 1,
    padding: 2,
    justifyContent: "center",
  },
  knob: { width: KNOB, height: KNOB, borderRadius: KNOB / 2 },
  intro: { padding: 14, borderWidth: 1, borderRadius: radius.card, gap: 4 },
  title: { fontSize: 16, fontWeight: "700" },
  description: { fontSize: 13, lineHeight: 18 },
  card: { borderWidth: 1, borderRadius: radius.card, overflow: "hidden" },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
  },
  sectionText: { flex: 1, minWidth: 0, gap: 3 },
  sectionTitle: { fontSize: 15, fontWeight: "600" },
  row: { padding: spacing.section, gap: 6, borderTopWidth: 1 },
  rowTitle: { fontSize: 14, fontWeight: "600" },
  rowDescription: { fontSize: 12.5, lineHeight: 18 },
  percentInputRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  percentInput: {
    minWidth: 94,
    height: 38,
    borderWidth: 1,
    borderRadius: radius.block,
    paddingHorizontal: 10,
    fontSize: 15,
    textAlign: "right",
  },
  percentUnit: { fontSize: 14, fontWeight: "600" },
  options: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  option: {
    borderWidth: 1,
    borderRadius: radius.block,
    paddingHorizontal: 10,
    paddingVertical: Platform.OS === "web" ? 7 : 10,
  },
  optionLabel: { fontSize: 12, fontWeight: "600" },
  swatch: { width: 12, height: 12, borderRadius: radius.chip },
  swatchOption: { flexDirection: "row", alignItems: "center", gap: 6 },
  picker: { gap: 10 },
  hueStrip: {
    flexDirection: "row",
    height: Platform.OS === "web" ? 24 : 36,
    borderRadius: radius.chip,
    overflow: "hidden",
  },
  hueChip: { flex: 1 },
  pickerSwatch: { width: 18, height: 18 },
  hexInput: { flexShrink: 1, minWidth: 96, textAlign: "left" },
  familyInput: { width: "100%", maxWidth: 280, alignSelf: "flex-start", textAlign: "left" },
  reset: {
    alignSelf: "flex-start",
    borderWidth: 1,
    borderRadius: radius.block,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  resetText: { fontSize: 12, fontWeight: "600" },
});
