import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { View, Text, Platform, Share } from "react-native";
import { ScrollView, copyText } from "@getpaseo/plugin/client/react-native";
import type { PluginClientContext, PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { MarkdownView, RevealPathContext } from "./components/markdown/markdown-view";
import { useAgentPathOpener } from "./path-opener";
import { buildThemeTokens, withAlpha, type ExtendedThemeTokens } from "./components/theme-tokens";
import {
  Panel,
  PanelHeader,
  Actions,
  PanelState,
  PanelButton,
  panelText,
} from "./components/panel-ui";
import { useEnhancerPreferences } from "./preferences";
import type { PlanData } from "../shared/contracts";
import { downloadPlanMarkdown, planExportFilename } from "./plan-export";
import { PlanComparison } from "./plan-comparison";

export const PLAN_PANEL_ID = "plan-preview";
let openPanel: PluginClientContext["openPanel"] | null = null;
const targets = new Map<string, { plan: PlanData; callId: string; agentId: string }>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export function registerPlanPanelOpener(opener: PluginClientContext["openPanel"] | null): void {
  openPanel = opener;
  if (!opener) {
    targets.clear();
    listeners.forEach((listener) => listener());
  }
}
export function openPlanPreview(
  workspaceId: string,
  callId: string,
  plan: PlanData,
  agentId: string,
): void {
  if (!openPanel) return;
  targets.set(workspaceId, { plan, callId, agentId });
  listeners.forEach((listener) => listener());
  openPanel(PLAN_PANEL_ID, { workspaceId, location: "explorer" });
}

export function updatePlanPreview(
  workspaceId: string,
  callId: string,
  plan: PlanData,
  agentId: string,
): void {
  const previous = targets.get(workspaceId);
  if (
    !previous ||
    previous.callId !== callId ||
    previous.agentId !== agentId ||
    (previous.plan.text === plan.text && previous.plan.decision === plan.decision)
  )
    return;
  targets.set(workspaceId, { ...previous, plan });
  listeners.forEach((listener) => listener());
}

const LABELS: Record<PlanData["decision"], string> = {
  proposed: "Proposed plan",
  pending: "Awaiting decision",
  approved: "Approved",
  rejected: "Rejected",
  canceled: "Canceled",
};

export function PlanBadge({ plan, tokens }: { plan: PlanData; tokens: ExtendedThemeTokens }) {
  const color =
    plan.decision === "approved"
      ? tokens.success
      : plan.decision === "rejected"
        ? tokens.danger
        : plan.decision === "pending"
          ? tokens.warning
          : tokens.foregroundMuted;
  return (
    <Text
      style={{
        color,
        fontFamily: tokens.fontUi,
        fontSize: tokens.fs(11),
        fontWeight: "600",
        paddingHorizontal: 8,
        paddingVertical: 4,
        maxWidth: "100%",
        backgroundColor: withAlpha(color, 0.1),
        borderWidth: 1,
        borderColor: withAlpha(color, 0.22),
        borderRadius: 6,
      }}
    >
      {LABELS[plan.decision]}
    </Text>
  );
}

interface PlanProps {
  plan: PlanData;
  tokens: ExtendedThemeTokens;
  agentId?: string;
  callId?: string;
}
interface ActionProps {
  markdown: string;
  tokens: ExtendedThemeTokens;
  agentId?: string;
  callId?: string;
}

export function PlanContent({
  plan,
  tokens,
  showStatus = true,
  agentId,
  callId,
}: PlanProps & { showStatus?: boolean }) {
  const preferences = useEnhancerPreferences();
  return (
    <View style={{ gap: 12 }}>
      {showStatus && (
        <View style={{ alignItems: "flex-start" }}>
          <PlanBadge plan={plan} tokens={tokens} />
        </View>
      )}
      <PlanActions markdown={plan.text} tokens={tokens} agentId={agentId} callId={callId} />
      <MarkdownView
        text={plan.text}
        tokens={tokens}
        variant={preferences.markdownVariant}
        marks={preferences.highlightMarks}
      />
    </View>
  );
}

function PlanToolbar({
  markdown,
  tokens,
  agentId,
  callId,
  comparing,
  onCompare,
}: ActionProps & {
  comparing: boolean;
  onCompare(): void;
}) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const operation = useRef(0);
  useEffect(() => {
    setFeedback(null);
    setBusy(false);
    return () => {
      operation.current++;
    };
  }, [markdown, agentId, callId]);
  useEffect(() => {
    if (!feedback || feedback.error) return;
    const timer = setTimeout(() => setFeedback(null), 2000);
    return () => clearTimeout(timer);
  }, [feedback]);
  const act = async (copy: boolean) => {
    const ticket = ++operation.current;
    setBusy(true);
    setFeedback(null);
    try {
      let message = "";
      if (copy) {
        await copyText(markdown);
        message = "Markdown copied.";
      } else if (Platform.OS === "web") {
        downloadPlanMarkdown(markdown);
        message = "Download started.";
      } else {
        const result = await Share.share({
          title: planExportFilename(markdown),
          message: markdown,
        });
        if (result.action === Share.sharedAction) message = "Markdown shared.";
      }
      if (ticket === operation.current && message) setFeedback({ text: message, error: false });
    } catch {
      if (ticket === operation.current)
        setFeedback({
          text: copy
            ? "Could not copy the plan. Please try again."
            : "Could not export the plan. Please try again.",
          error: true,
        });
    } finally {
      if (ticket === operation.current) setBusy(false);
    }
  };
  const web = Platform.OS === "web";
  return (
    <View style={{ gap: 6 }}>
      <Actions>
        <PanelButton
          tokens={tokens}
          label="Copy"
          accessibilityLabel="Copy Markdown"
          icon="Copy"
          disabled={busy}
          onPress={() => void act(true)}
        />
        <PanelButton
          tokens={tokens}
          label={web ? "Export .md" : "Share"}
          accessibilityLabel={web ? "Export .md" : "Share Markdown"}
          icon={web ? "Download" : "Share2"}
          disabled={busy}
          onPress={() => void act(false)}
        />
        {agentId && (
          <PanelButton
            tokens={tokens}
            icon={comparing ? "X" : "GitCompare"}
            expanded={comparing}
            label={comparing ? "Close" : "Compare"}
            accessibilityLabel={comparing ? "Close comparison" : "Compare with…"}
            onPress={onCompare}
          />
        )}
      </Actions>
      {feedback && (
        <Text
          accessibilityLiveRegion="polite"
          style={panelText(tokens, 12, feedback.error ? tokens.danger : tokens.success)}
        >
          {feedback.text}
        </Text>
      )}
    </View>
  );
}

export function PlanActions(props: ActionProps) {
  const [comparing, setComparing] = useState(false);
  useEffect(() => {
    setComparing(false);
  }, [props.agentId, props.callId]);
  return (
    <View style={{ gap: 10 }}>
      <PlanToolbar
        {...props}
        comparing={comparing}
        onCompare={() => setComparing((value) => !value)}
      />
      {comparing && props.agentId && <PlanComparison {...props} agentId={props.agentId} />}
    </View>
  );
}

function PlanReader({ plan, agentId, callId, tokens }: PlanProps & { agentId: string }) {
  const preferences = useEnhancerPreferences();
  const reveal = useAgentPathOpener(agentId, preferences.pathOpens);
  const [comparing, setComparing] = useState(false);
  const actions = { agentId, callId, markdown: plan.text, tokens };
  return (
    <>
      <PanelHeader tokens={tokens}>
        <View style={{ alignItems: "flex-start" }}>
          <PlanBadge plan={plan} tokens={tokens} />
        </View>
        <PlanToolbar
          {...actions}
          comparing={comparing}
          onCompare={() => setComparing((value) => !value)}
        />
      </PanelHeader>
      <ScrollView
        style={{ flex: 1, minHeight: 0, display: comparing ? "none" : "flex" }}
        contentContainerStyle={{ padding: 16 }}
      >
        <RevealPathContext.Provider value={reveal}>
          <MarkdownView
            text={plan.text}
            tokens={tokens}
            variant={preferences.markdownVariant}
            marks={preferences.highlightMarks}
          />
        </RevealPathContext.Provider>
      </ScrollView>
      {comparing && (
        <ScrollView style={{ flex: 1, minHeight: 0 }} contentContainerStyle={{ padding: 12 }}>
          <PlanComparison {...actions} />
        </ScrollView>
      )}
    </>
  );
}

export function PlanPreviewPanel({ theme, workspaceId }: PluginWorkspacePanelProps) {
  const preferences = useEnhancerPreferences();
  const tokens = useMemo(
    () => buildThemeTokens(theme.colors, preferences),
    [theme.colors, preferences],
  );
  const plan = useSyncExternalStore(
    subscribe,
    () => targets.get(workspaceId) ?? null,
    () => null,
  );
  return (
    <Panel tokens={tokens}>
      {plan ? (
        <PlanReader
          key={JSON.stringify([workspaceId, plan.agentId, plan.callId])}
          {...plan}
          tokens={tokens}
        />
      ) : (
        <ScrollView>
          <PanelState
            tokens={tokens}
            icon="ListChecks"
            title="No plan selected"
            detail="Open a plan from the conversation to read it here."
          />
        </ScrollView>
      )}
    </Panel>
  );
}
