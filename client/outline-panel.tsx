import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, Text, Pressable, Platform } from "react-native";
import type { PluginAgentPanelProps } from "@getpaseo/plugin/client";
import * as Host from "@getpaseo/plugin/client";
import { appendQuote, type QuoteComposer } from "./components/selection-actions";
import { useCopy } from "./components/use-copy";
import { FlatList, Icon, ScrollView, TextInput } from "@getpaseo/plugin/client/react-native";
import {
  buildThemeTokens,
  withAlpha,
  type ExtendedThemeTokens as Tokens,
} from "./components/theme-tokens";
import {
  Actions,
  Panel,
  PanelButton,
  PanelHeader,
  PanelState,
  panelText,
  type PressState,
} from "./components/panel-ui";
import { MarkdownView, RevealPathContext } from "./components/markdown/markdown-view";
import { useAgentPathOpener } from "./path-opener";
import { PlanActions } from "./plan-preview";
import { useConversationHistory } from "./conversation-history";
import { SyntaxHighlightBlock } from "./components/syntax-highlight";
import { useEnhancerPreferences } from "./preferences";
import {
  outlineEntries,
  outlineKey,
  outlineTime,
  passageText,
  searchExcerpt,
  type OutlineEntry,
} from "./conversation-outline";
import { nativeOutlineJump } from "./native-outline-jump";
import { revealOutlineCard } from "./card-runs";
import { requestCardReveal, cancelCardReveal } from "./card-state";

export const OUTLINE_PANEL_ID = "conversation-outline";
type Kind = OutlineEntry["kind"];
const KINDS: Kind[] = ["Prompt", "Question", "Plan", "Error"];
const CHAT_KINDS: Kind[] = [...KINDS, "Reply", "Tool", "Thought", "Notice"];
const touch =
  Platform.OS !== "web" ||
  (typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches);

function appearance(kind: Kind, tokens: Tokens) {
  switch (kind) {
    case "Reply":
      return { icon: "MessagesSquare", color: tokens.accent };
    case "Tool":
      return { icon: "Terminal", color: tokens.foregroundMuted };
    case "Thought":
      return { icon: "Brain", color: tokens.foregroundMuted };
    case "Notice":
      return { icon: "Info", color: tokens.foregroundMuted };
    case "Prompt":
      return { icon: "MessageSquare", color: tokens.accent };
    case "Question":
      return { icon: "HelpCircle", color: tokens.warning };
    case "Plan":
      return { icon: "ListChecks", color: tokens.success };
    case "Error":
      return { icon: "AlertCircle", color: tokens.danger };
  }
}

function Meta({ entry, tokens }: { entry: OutlineEntry; tokens: Tokens }) {
  const { icon, color } = appearance(entry.kind, tokens);
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        flexWrap: "wrap",
        columnGap: 7,
        rowGap: 4,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 5, maxWidth: "100%" }}>
        <Icon name={icon} size={14} color={color} />
        <Text style={[panelText(tokens, 11, color), { fontWeight: "600" }]}>{entry.kind}</Text>
      </View>
      {!!entry.status && (
        <Text
          style={[
            panelText(tokens, 10, tokens.foregroundMuted),
            {
              paddingHorizontal: 6,
              paddingVertical: 2,
              borderRadius: 5,
              backgroundColor: tokens.surface2,
            },
          ]}
        >
          {entry.status}
        </Text>
      )}
      <Text style={[panelText(tokens, 11, tokens.foregroundMuted), { marginLeft: "auto" }]}>
        {outlineTime(entry.timestamp)}
      </Text>
    </View>
  );
}

const EntryRow = memo(function EntryRow({
  entry,
  term,
  tokens,
  onSelect,
}: {
  entry: OutlineEntry;
  term: string;
  tokens: Tokens;
  onSelect(key: string): void;
}) {
  const excerpt = touch ? searchExcerpt(entry, term) : null;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => onSelect(outlineKey(entry))}
      style={({ pressed, hovered, focused }: PressState) => ({
        paddingHorizontal: 11,
        paddingVertical: 12,
        marginHorizontal: 5,
        gap: 6,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: focused ? tokens.accent : "transparent",
        backgroundColor: pressed ? tokens.accentBg : hovered ? tokens.surface2 : "transparent",
      })}
    >
      <Meta tokens={tokens} entry={entry} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Text numberOfLines={3} style={[panelText(tokens, 13), { flex: 1 }]}>
          {excerpt ? (
            <>
              {excerpt.before}
              <Text style={{ fontWeight: "700", backgroundColor: tokens.accentBg }}>
                {excerpt.match}
              </Text>
              {excerpt.after}
            </>
          ) : (
            entry.title
          )}
        </Text>
        <Icon name="ChevronRight" size={14} color={tokens.foregroundMuted} />
      </View>
    </Pressable>
  );
});

function Search({
  tokens,
  value,
  onChange,
}: {
  tokens: Tokens;
  value: string;
  onChange(value: string): void;
}) {
  const [focused, setFocused] = useState(false);
  const input = useRef<React.ElementRef<typeof TextInput>>(null);
  return (
    <View
      style={{
        flex: 1,
        minWidth: 0,
        gap: 7,
        flexDirection: "row",
        alignItems: "center",
        borderWidth: 1,
        borderColor: focused ? tokens.accent : tokens.border,
        borderRadius: 8,
        minHeight: 34,
        paddingLeft: 9,
        paddingRight: 4,
        backgroundColor: tokens.surface1,
      }}
    >
      <Icon name="Search" size={15} color={tokens.foregroundMuted} />
      <TextInput
        ref={input}
        accessibilityLabel="Search conversation outline"
        placeholder="Search…"
        placeholderTextColor={tokens.foregroundMuted}
        value={value}
        onChangeText={onChange}
        autoCapitalize="none"
        autoCorrect={false}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={{ ...panelText(tokens, 12), flex: 1, paddingVertical: 6, paddingHorizontal: 0 }}
      />
      {!!value && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          hitSlop={4}
          onPress={() => {
            onChange("");
            input.current?.focus();
          }}
          style={{ padding: 5 }}
        >
          <Icon name="X" size={14} color={tokens.foregroundMuted} />
        </Pressable>
      )}
    </View>
  );
}

type LoadedHistory = ReturnType<typeof useConversationHistory>;
interface Scope {
  tokens: Tokens;
  agentId: string;
  serverId: string;
}

export function ConversationOutlinePanel({ params, theme, host }: PluginAgentPanelProps) {
  const preferences = useEnhancerPreferences();
  const tokens = useMemo(
    () => buildThemeTokens(theme.colors, preferences),
    [theme.colors, preferences],
  );
  return (
    <Panel tokens={tokens}>
      <Outline
        key={JSON.stringify([host.id, params.agentId])}
        tokens={tokens}
        agentId={params.agentId}
        serverId={host.id}
      />
    </Panel>
  );
}

function Outline(scope: Scope) {
  const data = useConversationHistory(scope.agentId);
  return <Entries {...scope} {...data} />;
}

function Entries({
  tokens,
  agentId,
  serverId,
  history,
  loading,
  error,
  load,
}: Scope & LoadedHistory) {
  const [query, setQuery] = useState("");
  const [enabled, setEnabled] = useState<Kind[]>(CHAT_KINDS);
  const [wholeChat, setWholeChat] = useState(false);
  const kinds = wholeChat ? CHAT_KINDS : KINDS;
  const [selection, select] = useState<{ epoch: string; id: string } | null>(null);
  const selectedId = selection?.epoch === history.epoch ? selection.id : null;
  const entries = useMemo(
    () => outlineEntries(history.rows, wholeChat).reverse(),
    [history.rows, wholeChat],
  );
  const selectedAt = selectedId
    ? entries.findIndex((entry) => outlineKey(entry) === selectedId)
    : -1;
  const selected = entries[selectedAt];
  const term = query.trim().toLowerCase();
  const { counts, matches } = useMemo(() => {
    const counts: Record<Kind, number> = {
      Prompt: 0,
      Question: 0,
      Plan: 0,
      Error: 0,
      Reply: 0,
      Tool: 0,
      Thought: 0,
      Notice: 0,
    };
    const matches: OutlineEntry[] = [];
    for (const entry of entries) {
      if (
        term &&
        !entry.title.toLowerCase().includes(term) &&
        !entry.body.toLowerCase().includes(term)
      )
        continue;
      counts[entry.kind]++;
      if (enabled.includes(entry.kind)) matches.push(entry);
    }
    return { counts, matches };
  }, [term, entries, enabled]);

  const openEntry = useCallback(
    (id: string) => select({ id, epoch: history.epoch }),
    [history.epoch],
  );
  const renderEntry = useCallback(
    ({ item }: { item: OutlineEntry }) => (
      <EntryRow entry={item} term={term} tokens={tokens} onSelect={openEntry} />
    ),
    [tokens, term, openEntry],
  );
  const separator = useCallback(
    () => (
      <View style={{ height: 1, marginHorizontal: 16, backgroundColor: tokens.borderSubtle }} />
    ),
    [tokens],
  );
  const refresh = (
    <PanelButton
      tokens={tokens}
      icon="RefreshCw"
      label="Refresh"
      iconOnly
      disabled={loading}
      onPress={() => void load()}
    />
  );
  const alert = error ? (
    <Text accessibilityRole="alert" style={panelText(tokens, 12, tokens.danger)}>
      {error}
    </Text>
  ) : null;
  const filtered = !!term || kinds.some((k) => !enabled.includes(k));
  const empty = loading ? (
    <PanelState tokens={tokens} title="Loading history…" loading />
  ) : error ? null : !kinds.some((k) => enabled.includes(k)) ? (
    <PanelState
      tokens={tokens}
      icon="ListFilter"
      title="No types selected"
      detail="Select a type above to show entries."
    />
  ) : filtered ? (
    <PanelState
      tokens={tokens}
      icon="Search"
      title="No matching entries"
      detail="Change the search or the selected types."
    />
  ) : (
    <PanelState
      tokens={tokens}
      icon="ListTree"
      title="No entries yet"
      detail="Prompts, questions, plans and errors appear here."
    />
  );

  return (
    <>
      {/* Keep the list mounted under the reader so Back preserves its scroll offset. */}
      <View style={{ flex: 1, minHeight: 0, display: selected ? "none" : "flex" }}>
        <PanelHeader tokens={tokens}>
          <View style={{ flexDirection: "row", gap: 7, alignItems: "center" }}>
            <Search tokens={tokens} value={query} onChange={setQuery} />
            {touch && (
              <PanelButton
                tokens={tokens}
                icon={wholeChat ? "ListTree" : "MessagesSquare"}
                label={wholeChat ? "Outline" : "Find in chat"}
                expanded={wholeChat}
                onPress={() => setWholeChat(!wholeChat)}
              />
            )}
            {refresh}
          </View>
          <Actions>
            {kinds.map((kind) => {
              const checked = enabled.includes(kind);
              const look = appearance(kind, tokens);
              const color = checked ? look.color : tokens.foregroundMuted;
              const toggle = () =>
                setEnabled((previous) =>
                  previous.includes(kind)
                    ? previous.filter((value) => value !== kind)
                    : [...previous, kind],
                );
              return (
                <Pressable
                  key={kind}
                  accessibilityRole="checkbox"
                  accessibilityLabel={"Show " + kind + " entries (" + counts[kind] + ")"}
                  accessibilityState={{ checked }}
                  aria-checked={checked}
                  onPress={toggle}
                  {...(Platform.OS === "web" && {
                    onKeyDown(event: React.KeyboardEvent) {
                      if (event.key !== " " || event.defaultPrevented) return;
                      event.preventDefault();
                      event.stopPropagation();
                      if (!event.repeat) toggle();
                    },
                  })}
                  style={({ hovered, focused, pressed }: PressState) => ({
                    flexDirection: "row",
                    flexGrow: 1,
                    flexShrink: 1,
                    alignItems: "center",
                    gap: 6,
                    flexBasis: 42 + tokens.fs(57 + String(counts[kind]).length * 7),
                    minWidth: "43%",
                    maxWidth: "100%",
                    minHeight: touch ? 42 : 30,
                    paddingHorizontal: 8,
                    paddingVertical: 5,
                    borderWidth: 1,
                    borderRadius: 7,
                    borderColor:
                      focused || hovered ? color : checked ? withAlpha(color, 0.26) : tokens.border,
                    backgroundColor: pressed
                      ? tokens.surface2
                      : checked
                        ? withAlpha(color, 0.1)
                        : "transparent",
                  })}
                >
                  <Icon name={checked ? "Check" : "Circle"} size={13} color={color} />
                  <Text style={[panelText(tokens, 11, color), { flex: 1, fontWeight: "500" }]}>
                    {kind}
                  </Text>
                  <Text
                    style={[
                      panelText(tokens, 11, color),
                      { fontVariant: ["tabular-nums"], fontWeight: "600" },
                    ]}
                  >
                    {counts[kind]}
                  </Text>
                </Pressable>
              );
            })}
          </Actions>
          <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
            <Text
              accessibilityLiveRegion="polite"
              style={panelText(tokens, 11, tokens.foregroundMuted)}
            >
              {filtered ? matches.length + " of " : ""}
              {entries.length}
              {entries.length === 1 ? " entry" : " entries"}
            </Text>
            <Text style={[panelText(tokens, 11, tokens.foregroundMuted), { marginLeft: "auto" }]}>
              {loading ? "Updating…" : "Newest first"}
            </Text>
          </View>
          {alert}
        </PanelHeader>
        <FlatList
          key={JSON.stringify([history.epoch, term, enabled, wholeChat])}
          style={{ flex: 1, minHeight: 0 }}
          data={matches}
          keyExtractor={outlineKey}
          renderItem={renderEntry}
          keyboardShouldPersistTaps="handled"
          ItemSeparatorComponent={separator}
          ListEmptyComponent={empty}
          ListFooterComponent={
            history.older ? (
              <View style={{ padding: 12 }}>
                <PanelButton
                  tokens={tokens}
                  label="Load earlier history"
                  icon="History"
                  disabled={loading}
                  onPress={() => void load(history.cursor)}
                />
              </View>
            ) : null
          }
        />
      </View>
      {selected && (
        <EntryDetails
          key={selectedId}
          entry={selected}
          contextActions={
            touch &&
            (wholeChat ? (
              <>
                <PanelButton
                  tokens={tokens}
                  label="Previous message"
                  iconOnly
                  icon="ChevronLeft"
                  disabled={selectedAt + 1 >= entries.length}
                  onPress={() => openEntry(outlineKey(entries[selectedAt + 1]!))}
                />
                <PanelButton
                  tokens={tokens}
                  label="Next message"
                  iconOnly
                  icon="ChevronRight"
                  disabled={selectedAt <= 0}
                  onPress={() => openEntry(outlineKey(entries[selectedAt - 1]!))}
                />
              </>
            ) : (
              <PanelButton
                tokens={tokens}
                label="View in context"
                icon="MessagesSquare"
                onPress={() => setWholeChat(true)}
              />
            ))
          }
          tokens={tokens}
          agentId={agentId}
          serverId={serverId}
          epoch={history.epoch}
          onBack={() => select(null)}
          refresh={refresh}
          alert={alert}
        />
      )}
    </>
  );
}

function EntryDetails({
  contextActions,
  entry,
  tokens,
  agentId,
  serverId,
  epoch,
  onBack,
  refresh,
  alert,
}: Scope & {
  contextActions: React.ReactNode;
  entry: OutlineEntry;
  epoch: string;
  onBack(): void;
  refresh: React.ReactNode;
  alert: React.ReactNode;
}) {
  const preferences = useEnhancerPreferences();
  const openPath = useAgentPathOpener(agentId, preferences.pathOpens);
  const [message, setMessage] = useState("");
  const [jumping, setJumping] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const revealKey = entry.callId ? agentId + ":" + entry.callId : undefined;
  useEffect(
    () => () => {
      pending.current?.abort();
      pending.current = null;
    },
    [],
  );

  const jump = async () => {
    if (pending.current) {
      pending.current.abort();
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setMessage("");
    setJumping(true);
    let result: string | null = "Jump canceled.";
    const reveal = () => {
      if (!controller.signal.aborted) revealOutlineCard(entry.callId);
    };
    const cancelReveal = () => {
      if (revealKey) cancelCardReveal(revealKey);
    };
    controller.signal.addEventListener("abort", cancelReveal, { once: true });
    try {
      if (revealKey) requestCardReveal(revealKey);
      reveal();
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      if (!controller.signal.aborted) {
        result = await nativeOutlineJump(
          serverId,
          agentId,
          epoch,
          entry,
          controller.signal,
          reveal,
        );
      }
    } catch {
      result = "Could not locate the entry in this conversation.";
    } finally {
      controller.signal.removeEventListener("abort", cancelReveal);
      if (pending.current === controller) {
        if (result) cancelReveal();
        pending.current = null;
        setMessage(result ?? "");
        setJumping(false);
      }
    }
  };

  if (selecting && preferences.selectionActions) {
    return (
      <SelectPassage
        entry={entry}
        agentId={agentId}
        tokens={tokens}
        close={() => setSelecting(false)}
      />
    );
  }

  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <PanelHeader tokens={tokens}>
        <Actions>
          <PanelButton
            tokens={tokens}
            label="Outline"
            accessibilityLabel="Back to outline"
            icon="ArrowLeft"
            onPress={onBack}
          />
          {contextActions}
          {touch && preferences.selectionActions && (
            <PanelButton
              tokens={tokens}
              label="Select text"
              icon="TextSelect"
              iconOnly
              onPress={() => setSelecting(true)}
            />
          )}
          {!touch && Platform.OS === "web" && !!(entry.callId || entry.messageId) && (
            <PanelButton
              tokens={tokens}
              label={jumping ? "Cancel jump" : "Find in chat"}
              icon={jumping ? "X" : "LocateFixed"}
              onPress={() => void jump()}
            />
          )}
          <View style={{ marginLeft: "auto" }}>{refresh}</View>
        </Actions>
        <Meta tokens={tokens} entry={entry} />
        {message && (
          <Text
            accessibilityLiveRegion="polite"
            style={panelText(tokens, 12, tokens.foregroundMuted)}
          >
            {message}
          </Text>
        )}
        {alert}
      </PanelHeader>
      <ScrollView
        style={{ flex: 1, minHeight: 0 }}
        contentContainerStyle={{ padding: 14, gap: 12 }}
      >
        {entry.kind === "Plan" && (
          <PlanActions
            markdown={entry.body}
            tokens={tokens}
            agentId={agentId}
            callId={entry.callId}
          />
        )}
        {entry.kind === "Error" || entry.kind === "Tool" ? (
          <SyntaxHighlightBlock code={entry.body} tokens={tokens} compact />
        ) : (
          <RevealPathContext.Provider value={openPath}>
            <MarkdownView
              text={entry.body}
              tokens={tokens}
              variant={preferences.markdownVariant}
              marks={preferences.highlightMarks}
            />
          </RevealPathContext.Provider>
        )}
      </ScrollView>
    </View>
  );
}

// Older Paseo versions support clipboard actions only. Never resolve a
// composer using global focus, which may have moved to another conversation.
const useChatComposers =
  (
    Host as {
      useComposers?: (selector: { agentId: string }) => readonly QuoteComposer[];
    }
  ).useComposers ?? (() => []);

function SelectPassage({
  entry,
  agentId,
  tokens,
  close,
}: {
  entry: OutlineEntry;
  agentId: string;
  tokens: Tokens;
  close(): void;
}) {
  // Keep the passage stable if the history refreshes while the selection handles move.
  const [text] = useState(() => passageText(entry.body));
  const [selected, setSelected] = useState("");
  const [feedback, setFeedback] = useState("");
  const composers = useChatComposers({ agentId });
  const { copy, copied, failed } = useCopy(selected);
  const code = entry.kind === "Tool" || entry.kind === "Error";
  const empty = !selected.trim();
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <PanelHeader tokens={tokens}>
        <Actions>
          <PanelButton
            tokens={tokens}
            label="Back to message"
            iconOnly
            icon="ArrowLeft"
            onPress={close}
          />
          <PanelButton
            tokens={tokens}
            label={copied ? "Copied" : failed ? "Copy failed" : "Copy"}
            icon="Copy"
            disabled={empty}
            onPress={() => void copy()}
          />
          <PanelButton
            tokens={tokens}
            label="Add to chat"
            icon="Quote"
            disabled={empty || composers.length !== 1}
            onPress={() => {
              setFeedback(
                appendQuote(composers, selected, code)
                  ? "Added to draft."
                  : "Could not add to draft. Use Copy.",
              );
            }}
          />
        </Actions>
        <Text
          accessibilityLiveRegion="polite"
          style={panelText(tokens, 12, tokens.foregroundMuted)}
        >
          {feedback ||
            (composers.length === 1
              ? "Hold and drag to select text."
              : "Select text to copy. No unique chat draft is available.")}
        </Text>
      </PanelHeader>
      <TextInput
        accessibilityLabel="Select a passage"
        multiline
        showSoftInputOnFocus={false}
        autoCorrect={false}
        spellCheck={false}
        autoComplete="off"
        value={text}
        onSelectionChange={({
          nativeEvent: {
            selection: { start, end },
          },
        }) => {
          setSelected(text.slice(Math.min(start, end), Math.max(start, end)));
          setFeedback("");
        }}
        style={{
          ...panelText(tokens, 14),
          fontFamily: code ? tokens.fontCode : tokens.fontUi,
          flex: 1,
          minHeight: 0,
          textAlignVertical: "top",
          padding: 14,
        }}
      />
    </View>
  );
}
