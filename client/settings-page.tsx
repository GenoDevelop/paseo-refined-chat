import React, { useMemo, useRef, useState } from "react";
import { Platform, View, Pressable, Text } from "react-native";
import {
  ChoiceRow,
  ColourRow,
  FontFamilyRow,
  LimitRow,
  MultiChoiceRow,
  PercentageRow,
  Section,
  ToggleRow,
  styles,
} from "./settings-controls";
import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { COLLAPSE_KINDS, COLLAPSE_KIND_LABELS } from "./tool-collapse";
import type { CollapseKind } from "./tool-collapse";
import { SettingsPreview } from "./settings-preview";
import { previewForChange, type PreviewTarget } from "./settings-preview-model";
import { hostFontEscape } from "./components/host-font-escape";
import { buildThemeTokens } from "./components/theme-tokens";
import {
  PALETTE,
  LINE_SPACING_MIN,
  LINE_SPACING_MAX,
  resetEnhancerPreferences,
  updateEnhancerPreferences,
  useEnhancerPreferences,
  type EnhancerPreferences,
  type AccentChoice,
  type BoldColorChoice,
  type MarkColorChoice,
  type PaletteColor,
  type CodeFontPreference,
  type MonoFontPreference,
  type CardRunCollapsePreference,
  type PathOpensPreference,
  type UiFontPreference,
} from "./preferences";

/** The shared palette as swatch options, so every colour setting offers the same names. */
const PALETTE_OPTIONS = (Object.keys(PALETTE) as PaletteColor[]).map((name) => ({
  value: name,
  label: name.charAt(0).toUpperCase() + name.slice(1),
  color: PALETTE[name] as string | undefined,
}));

/** Settings content mounted by Paseo under the selected host's Plugin settings. */
export function BeautifulChatSettingsPage({ theme }: PluginSurfaceProps) {
  const preferences = useEnhancerPreferences();
  const [wide, setWide] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [target, select] = useState<PreviewTarget>({ tab: "chat" });
  // Only fully valid input is previewed. Saving still happens on Enter or blur.
  const [draft, setDraft] = useState<{
    source: EnhancerPreferences;
    patch: Partial<EnhancerPreferences>;
  }>();
  const preview = useMemo(
    () => (draft?.source === preferences ? { ...preferences, ...draft.patch } : preferences),
    [draft, preferences],
  );
  const previewTokens = useMemo(
    () => buildThemeTokens(theme.colors, preview),
    [preview, theme.colors],
  );
  const side = wide && !collapsed;

  function showChange(patch: Partial<EnhancerPreferences>) {
    const next = previewForChange(patch, preferences);
    if (next) select(next);
  }
  function apply(patch: Partial<EnhancerPreferences>) {
    setDraft(undefined);
    showChange(patch);
    updateEnhancerPreferences(patch);
  }
  function previewField<K extends keyof EnhancerPreferences>(key: K) {
    return (value?: EnhancerPreferences[K]) => {
      if (value === undefined) {
        setDraft(undefined);
        return;
      }
      const patch: Partial<EnhancerPreferences> = { [key]: value };
      setDraft({ source: preferences, patch });
      showChange(patch);
    };
  }
  // Switching bold colour off stores "inherit"; switching on restores the last colour.
  const accentChoice = useRef<Exclude<AccentChoice, "host">>("violet");
  if (preferences.accent !== "host") accentChoice.current = preferences.accent;
  const boldChoice = useRef<Exclude<BoldColorChoice, "inherit">>("sky");
  if (preferences.boldColor !== "inherit") boldChoice.current = preferences.boldColor;
  const tokens = useMemo(
    () => buildThemeTokens(theme.colors, preferences),
    [preferences, theme.colors],
  );

  return (
    <View
      {...hostFontEscape}
      onLayout={(event) => setWide(event.nativeEvent.layout.width >= 716)}
      style={[
        styles.container,
        { backgroundColor: tokens.surface0, flexDirection: side ? "row-reverse" : "column" },
      ]}
    >
      <SettingsPreview
        tokens={previewTokens}
        preferences={preview}
        target={target}
        select={select}
        wide={side}
        collapsed={collapsed}
        onToggle={() => setCollapsed((value) => !value)}
      />
      <View style={[{ gap: 12, minWidth: 0 }, side && { flex: 1 }]}>
        <View
          style={[
            styles.intro,
            {
              borderColor: tokens.borderSubtle,
              backgroundColor: tokens.surface1,
            },
          ]}
        >
          <Text style={[styles.title, { color: tokens.foreground, fontFamily: tokens.fontUi }]}>
            Refined Chat presentation
          </Text>
          <Text
            style={[
              styles.description,
              { color: tokens.foregroundMuted, fontFamily: tokens.fontUi },
            ]}
          >
            {Platform.OS === "web"
              ? "Changes are saved in this browser when storage is available."
              : "Paseo saves these settings on the connected computer for this device type."}
          </Text>
        </View>

        <Section
          id="appearance"
          title="Appearance"
          description="Colour, fonts and surfaces."
          defaultOpen={true}
          tokens={tokens}
        >
          <ColourRow<Exclude<AccentChoice, "host" | "custom">>
            title="Custom accent colour"
            description="Use a custom accent or follow the Paseo theme."
            enabled={preferences.accent !== "host"}
            onEnabled={(on) => apply({ accent: on ? accentChoice.current : "host" })}
            value={preferences.accent === "host" ? accentChoice.current : preferences.accent}
            options={PALETTE_OPTIONS}
            customHex={preferences.accentCustomColor}
            onDraft={previewField("accentCustomColor")}
            onChange={(accent) => apply({ accent })}
            onCustomHex={(accentCustomColor) => apply({ accent: "custom", accentCustomColor })}
            tokens={tokens}
          />

          <ColourRow<Exclude<BoldColorChoice, "custom">>
            title="Colour bold text"
            description="Give bold text in replies its own colour."
            enabled={preferences.boldColor !== "inherit"}
            onEnabled={(on) =>
              apply({
                boldColor: on ? boldChoice.current : "inherit",
              })
            }
            value={preferences.boldColor === "inherit" ? boldChoice.current : preferences.boldColor}
            options={PALETTE_OPTIONS}
            customHex={preferences.boldCustomColor}
            onDraft={previewField("boldCustomColor")}
            onChange={(boldColor) => apply({ boldColor })}
            onCustomHex={(boldCustomColor) => apply({ boldColor: "custom", boldCustomColor })}
            tokens={tokens}
          />

          <ChoiceRow<UiFontPreference>
            title="Interface font"
            description={Platform.OS === "web" ? "Use Inter or the system font." : "This app uses the system interface font."}
            value={preferences.uiFont}
            options={[
              { value: "inter", label: "Inter" },
              { value: "system", label: "System" },
            ]}
            onChange={(uiFont) => apply({ uiFont })}
            tokens={tokens}
          />

          <ChoiceRow<MonoFontPreference>
            title="Code font"
            description={Platform.OS === "web" ? "Applies to code, diffs, terminal output and file paths." : "Uses the device monospace font or a custom font installed on this device."}
            value={preferences.monoFont}
            options={[
              { value: "iosevka", label: "Iosevka" },
              { value: "paseo", label: "Paseo" },
              { value: "custom", label: "Custom" },
            ]}
            onChange={(monoFont) => apply({ monoFont })}
            tokens={tokens}
          />

          {preferences.monoFont === "custom" ? (
            <FontFamilyRow
              value={preferences.monoCustomFont}
              onDraft={previewField("monoCustomFont")}
              onChange={(monoCustomFont) => apply({ monoCustomFont })}
              tokens={tokens}
            />
          ) : null}

          <ChoiceRow<CodeFontPreference>
            title="Code glyphs"
            description={Platform.OS === "web" ? "Choose joined or separate code symbols in Iosevka." : "Code ligatures depend on the font installed on this device."}
            value={preferences.codeFont}
            options={[
              { value: "code", label: "Ligatures" },
              { value: "plain", label: "Literal" },
            ]}
            onChange={(codeFont) => apply({ codeFont })}
            tokens={tokens}
          />

          <ToggleRow
            title="Frosted glass"
            description="Blur the background behind cards on supported devices."
            value={preferences.frostedGlass}
            onChange={(frostedGlass) => apply({ frostedGlass })}
            tokens={tokens}
          />

          <ToggleRow
            title="Pointer glow"
            description="Follow the pointer with a soft light on desktop and web. Respects reduced motion."
            value={preferences.pointerGlow}
            onChange={(pointerGlow) => apply({ pointerGlow })}
            tokens={tokens}
          />
        </Section>
        <Section
          id="sizes"
          title="Text size and spacing"
          description="100% is the default. Decimal values such as 112.5 are supported."
          defaultOpen={true}
          tokens={tokens}
        >
          <PercentageRow
            title="Assistant replies"
            description="Scale Markdown text, headings and lists."
            value={preferences.replyScale}
            onDraft={previewField("replyScale")}
            onChange={(replyScale) => apply({ replyScale })}
            tokens={tokens}
          />

          <PercentageRow
            title="Reply line spacing"
            description="Adjust line height independently from 80% to 200%."
            value={preferences.replySpacing}
            onDraft={previewField("replySpacing")}
            onChange={(replySpacing) => apply({ replySpacing })}
            tokens={tokens}
            min={LINE_SPACING_MIN}
            max={LINE_SPACING_MAX}
          />

          <PercentageRow
            title="Tool cards"
            description="Scale tool headers, prompts, reasoning, status labels and checklists."
            value={preferences.toolScale}
            onDraft={previewField("toolScale")}
            onChange={(toolScale) => apply({ toolScale })}
            tokens={tokens}
          />

          <PercentageRow
            title="Code and terminal"
            description="Scale code blocks, diffs, line numbers and output. Inline code follows reply text."
            value={preferences.codeScale}
            onDraft={previewField("codeScale")}
            onChange={(codeScale) => apply({ codeScale })}
            tokens={tokens}
          />
        </Section>
        <Section
          id="replies"
          title="Replies and prompts"
          description="Message formatting, links and attachments."
          defaultOpen={true}
          tokens={tokens}
        >
          <ToggleRow
            title="Assistant markdown"
            description="Format replies in Refined Chat. Turn off to use Paseo’s renderer, including Mermaid diagrams."
            value={preferences.assistantMarkdown}
            onChange={(assistantMarkdown) => apply({ assistantMarkdown })}
            tokens={tokens}
          />

          <ChoiceRow
            title="Markdown style"
            description="Document adds space between blocks. Compact fits more on screen. Terminal uses your code font."
            value={preferences.markdownVariant}
            options={[
              { value: "document", label: "Document" },
              { value: "compact", label: "Compact" },
              { value: "terminal", label: "Terminal" },
            ]}
            onChange={(markdownVariant) => apply({ markdownVariant })}
            tokens={tokens}
          />

          <ChoiceRow<PathOpensPreference>
            title="File paths in replies"
            description="Open files in a read-only panel or in the file manager. Folders open in the file manager."
            value={preferences.pathOpens}
            options={[
              { value: "panel", label: "Side panel" },
              { value: "manager", label: "File manager" },
            ]}
            onChange={(pathOpens) => apply({ pathOpens })}
            tokens={tokens}
          />

          <ColourRow<Exclude<MarkColorChoice, "custom">>
            title="Highlight marks"
            description="Highlight ==text== when it appears in a reply. Off leaves the marks visible."
            enabled={preferences.highlightMarks}
            onEnabled={(highlightMarks) => apply({ highlightMarks })}
            value={preferences.markColor}
            options={PALETTE_OPTIONS}
            customHex={preferences.markCustomColor}
            onDraft={previewField("markCustomColor")}
            onChange={(markColor) => apply({ markColor })}
            onCustomHex={(markCustomColor) => apply({ markColor: "custom", markCustomColor })}
            tokens={tokens}
          />

          <ToggleRow
            title="Enhanced prompt bubble"
            description="Show your prompts with image thumbnails from Paseo attachments, including Claude and remote sessions."
            value={preferences.enhancedUserBubble}
            onChange={(enhancedUserBubble) => apply({ enhancedUserBubble })}
            tokens={tokens}
          />

          <ToggleRow
            title="Selection actions"
            description={Platform.OS === "web" ? "Select text to copy it or quote it in this chat. Code keeps its formatting." : "Open an entry in Outline and choose Select text to copy a passage or add it to this chat’s draft."}
            value={preferences.selectionActions}
            onChange={(selectionActions) => apply({ selectionActions })}
            tokens={tokens}
          />
        </Section>
        <Section
          id="tools"
          title="Tool card folding"
          description="Which cards fold, and when."
          defaultOpen={true}
          tokens={tokens}
        >
          <ToggleRow
            title="Bar over runs of cards"
            description="Group consecutive tool and reasoning cards under a summary. Press it to collapse or expand the group."
            value={preferences.cardRunBar}
            onChange={(cardRunBar) => apply({ cardRunBar })}
            tokens={tokens}
          />

          {preferences.cardRunBar && (
            <ChoiceRow<CardRunCollapsePreference>
              title="Collapse runs of cards"
              description="Never leaves you in control. When finished keeps active cards visible. Always folds groups as they grow. Manual choices take priority."
              value={preferences.cardRunCollapse}
              options={[
                { value: "never", label: "Never" },
                { value: "finished", label: "When finished" },
                { value: "always", label: "Always" },
              ]}
              onChange={(cardRunCollapse) => apply({ cardRunCollapse })}
              tokens={tokens}
            />
          )}

          <MultiChoiceRow<CollapseKind>
            title="Cards that start collapsed"
            description="Keep these cards closed even while running or after a failure. The header still shows the status."
            value={preferences.startCollapsedKinds}
            options={COLLAPSE_KINDS.map((kind) => ({
              value: kind,
              label: COLLAPSE_KIND_LABELS[kind],
            }))}
            onChange={(startCollapsedKinds) => apply({ startCollapsedKinds })}
            tokens={tokens}
          />

          <MultiChoiceRow<CollapseKind>
            title="Cards to collapse when finished"
            description="Fold successful calls and answered questions. Failed calls and cards you opened stay open."
            value={preferences.autoCollapseKinds}
            options={COLLAPSE_KINDS.map((kind) => ({
              value: kind,
              label: COLLAPSE_KIND_LABELS[kind],
            }))}
            lockedValues={preferences.startCollapsedKinds}
            lockedHint="Dimmed cards already start collapsed."
            onChange={(autoCollapseKinds) => apply({ autoCollapseKinds })}
            tokens={tokens}
          />

          <LimitRow
            title="Only fold longer cards"
            description="Fold selected cards only when their content reaches this many lines."
            value={preferences.autoCollapseMinLines}
            onDraft={previewField("autoCollapseMinLines")}
            fallback={10}
            disabled={preferences.autoCollapseKinds.every((kind) =>
              preferences.startCollapsedKinds.includes(kind),
            )}
            onChange={(autoCollapseMinLines) => apply({ autoCollapseMinLines })}
            tokens={tokens}
          />
        </Section>
        <Section
          id="limits"
          title="Long content"
          description="Choose how many lines to show. Blocks with fewer than five lines to hide stay open."
          defaultOpen={true}
          tokens={tokens}
        >
          <LimitRow
            title="Long terminal output"
            description="Keep the first and last lines visible, including the final result."
            fallback={20}
            value={preferences.shellMaxLines}
            onDraft={previewField("shellMaxLines")}
            onChange={(shellMaxLines) => apply({ shellMaxLines })}
            tokens={tokens}
          />

          <LimitRow
            title="Long code and diffs"
            description="Show the first lines of code, diffs and structured results."
            fallback={30}
            value={preferences.codeMaxLines}
            onDraft={previewField("codeMaxLines")}
            onChange={(codeMaxLines) => apply({ codeMaxLines })}
            tokens={tokens}
          />

          <LimitRow
            title="Long prompts"
            description="Show the start of your message. Wrapped lines are estimated at 70 characters each."
            fallback={15}
            value={preferences.promptMaxLines}
            onDraft={previewField("promptMaxLines")}
            onChange={(promptMaxLines) => apply({ promptMaxLines })}
            tokens={tokens}
          />
        </Section>
        <Section
          id="advanced"
          title="Advanced"
          description="Safety and host integration. Most readers never need these."
          defaultOpen={false}
          tokens={tokens}
        >
          <ToggleRow
            title="Load remote images automatically (at your own risk)"
            description="By default you choose which images to load. Automatic loading lets agent-provided links send requests that can expose your IP address and chat data to another server."
            value={preferences.loadRemoteImages}
            onChange={(loadRemoteImages) => apply({ loadRemoteImages })}
            tokens={tokens}
          />

          <ToggleRow
            title="Preview files outside the project (at your own risk)"
            description="Allow the preview panel to read files beyond the working directory. Opening a link suggested by an agent may reveal private files on screen or in screenshots. File size limits still apply."
            value={preferences.previewOutsideProject}
            onChange={(previewOutsideProject) => apply({ previewOutsideProject })}
            tokens={tokens}
          />

          <ToggleRow
            title="Let Paseo fold tool calls and turns"
            description="Use Paseo’s own cards when its chat display folds tools or turns. Folded turns also use Paseo’s reply styles. Reload the plugin after changing either setting."
            value={preferences.yieldToHostFolding}
            onChange={(yieldToHostFolding) => apply({ yieldToHostFolding })}
            tokens={tokens}
          />
        </Section>

        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setDraft(undefined);
            select({ tab: "chat" });
            resetEnhancerPreferences();
          }}
          style={[styles.reset, { borderColor: tokens.borderSubtle }]}
        >
          <Text
            style={[styles.resetText, { color: tokens.foregroundMuted, fontFamily: tokens.fontUi }]}
          >
            Reset defaults
          </Text>
        </Pressable>
      </View>
    </View>
  );
}
