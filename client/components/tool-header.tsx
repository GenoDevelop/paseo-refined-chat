import React, { useMemo } from "react";
import { View, Text, Pressable, Platform } from "react-native";
import type { ToolCalloutData } from "../../shared/contracts";
import { PlanBadge } from "../plan-preview";
import { isImagePath } from "../image-file";
import { countDiffLines, gitChangeSummary } from "./diff-text";
import { Glyph } from "./glyph";
import { Icon } from "@getpaseo/plugin/client/react-native";
import { Disclosure, ToolStatus, headerFeedback, headerRow, toolCaption } from "./tool-ui";
import { FileTypeLogo } from "./file-type-logo";
import { formatDuration } from "./duration";
import { searchableHeader } from "./card-layout";
import { captionTint, mix, radius, type ExtendedThemeTokens } from "./theme-tokens";

/** Lines in a block of text, ignoring the newline that ends the last one. */
function countLines(text: string): number {
  return text.replace(/\r?\n$/, "").split(/\r?\n/).length;
}

/** Claude reports a silent command with this sentence instead of an empty result. */
const SILENT_RESULT = /^\((?:bash )?completed with no output\)$/i;

const toolIcons: Record<ToolCalloutData["tool"], string> = {
  bash: "Terminal",
  shell: "Terminal",
  git: "Git",
  github: "GitHub",
  read: "BookOpen",
  edit: "Pencil",
  write: "FilePlus",
  thinking: "Brain",
  eval: "Play",
  ask: "CircleHelp",
  plan: "ListChecks",
  mcp: "Plug",
  task: "Bot",
  hub: "Radio",
  paseo: "Paseo",
  ast_grep: "Search",
  lsp: "Braces",
  other: "Wrench",
};

const names: Partial<Record<ToolCalloutData["tool"], string>> = {
  mcp: "MCP",
  github: "GitHub",
  ast_grep: "AST grep",
  lsp: "LSP",
};

function ToolMark({
  data,
  tokens,
  label,
}: Pick<HeaderProps, "data" | "tokens"> & { label?: string }) {
  const { tool, language } = data;
  const filePath =
    tool === "read" || tool === "edit" || tool === "write" ? data.filePath : undefined;
  // A file's logo takes the icon slot. Keep the operation next to it so the
  // same file is distinguishable across a read, a write and an edit.
  const icon = toolIcons[tool];
  const color = mix(tokens.foregroundMuted, tokens.foreground, 0.38);
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 5,
        minHeight: 20,
        minWidth: label ? 28 + tokens.fs(31) : 20,
        maxWidth: "65%",
        paddingHorizontal: label ? 5 : 2,
        paddingVertical: 2,
        backgroundColor: tokens.surface2,
        borderRadius: radius.chip,
      }}
    >
      {filePath ? (
        isImagePath(filePath) ? (
          <Icon name="Image" size={14} color={color} />
        ) : (
          <FileTypeLogo
            filename={filePath}
            language={language}
            size="sm"
            foregroundColor={tokens.foreground}
          />
        )
      ) : tool === "git" || tool === "github" || tool === "paseo" ? (
        <Glyph name={icon} size={14} color={color} />
      ) : (
        <Icon name={icon} size={14} color={color} />
      )}
      {label && (
        <Text
          selectable={Platform.OS === "web"}
          numberOfLines={1}
          style={{
            ...toolCaption(tokens),
            fontWeight: "600",
            color,
          }}
        >
          {label}
        </Text>
      )}
    </View>
  );
}

interface HeaderProps {
  data: ToolCalloutData;
  tokens: ExtendedThemeTokens;
  expanded: boolean;
  onToggle(): void;
  onOpenPlan?: () => void;
}

export function ToolHeader({ data, tokens, expanded, onToggle, onOpenPlan }: HeaderProps) {
  const isSuccess = data.status === "completed";
  const isRunning = data.status === "running";
  const isFailed = data.status === "failed";
  // An edit's header carries how much it changed, so a collapsed card still
  // says whether it touched one line or fifty.
  // A write is all additions, so its header says how long the new file is.
  // A failed call changed nothing, so it claims no change: its diff is what
  // the agent tried, and counting it would read as an edit that landed.
  const diffStat = useMemo(() => {
    if (!isSuccess) return undefined;
    if (data.tool === "edit" && data.diff) return countDiffLines(data.diff);
    if (data.tool === "write" && data.code && !isImagePath(data.filePath)) {
      return { added: countLines(data.code), removed: 0 };
    }
    return undefined;
  }, [isSuccess, data.tool, data.diff, data.code, data.filePath]);

  // A read's header says how many lines came back. An image read has no lines
  // to count, and a read still streaming would show a number that keeps moving.
  const readLines = useMemo(() => {
    if (data.tool !== "read" || !data.code || !isSuccess || isImagePath(data.filePath)) {
      return undefined;
    }
    return countLines(data.code);
  }, [data.tool, data.code, data.filePath, isSuccess]);

  // A folded command card says what the command did: what git changed, or how
  // much it printed. A failed call carries its exit code instead, and a call
  // that wrote to stderr only has no count worth showing.
  const shellSummary = useMemo(() => {
    if (!isSuccess || (data.tool !== "bash" && data.tool !== "shell" && data.tool !== "git")) {
      return undefined;
    }
    if (data.exitCode !== undefined && data.exitCode !== 0) return undefined;
    if (data.shell?.stderr) return undefined;
    const output = data.shell?.stdout || data.output;
    const stat = output && gitChangeSummary(output);
    if (stat) return stat;
    const text = output?.trim() ?? "";
    if (!text || SILENT_RESULT.test(text)) return "no output";
    const count = countLines(text);
    return `${count} ${count === 1 ? "line" : "lines"}`;
  }, [isSuccess, data.tool, data.exitCode, data.shell?.stderr, data.shell?.stdout, data.output]);

  const caption = toolCaption(tokens);
  const failedExit = data.exitCode !== undefined && data.exitCode !== 0;
  const status = isFailed
    ? "Failed"
    : data.status === "canceled"
      ? "Canceled"
      : isRunning
        ? "Running"
        : "";
  const result = [status, failedExit ? `exit ${data.exitCode}` : ""].filter(Boolean).join(" · ");
  const duration = data.durationMs ? formatDuration(data.durationMs) : "";
  const range =
    readLines === undefined
      ? ""
      : data.startLine !== undefined
        ? readLines === 1
          ? `line ${data.startLine}`
          : `lines ${data.startLine}–${data.startLine + readLines - 1}`
        : `${readLines} ${readLines === 1 ? "line" : "lines"}`;
  const meta = [range, typeof shellSummary === "string" && shellSummary, duration]
    .filter(Boolean)
    .join(" · ");
  const changes = typeof shellSummary === "object" ? shellSummary : diffStat;
  const showDiff = changes && (changes.added > 0 || changes.removed > 0);
  const delta = { ...caption, fontFamily: tokens.fontMono, fontWeight: "600" } as const;
  const hasTitle = !(data.tool === "ask" && expanded);
  // A file named "Read me.md" still needs its operation beside the file logo.
  const named = !data.filePath && data.title.split(/[\s:]/, 1)[0]?.toLowerCase() === data.tool;
  const label =
    data.tool === "other" || (hasTitle && named)
      ? undefined
      : (names[data.tool] ?? data.tool.charAt(0).toUpperCase() + data.tool.slice(1));
  const command = data.tool === "shell" || data.tool === "bash" || data.tool === "git";
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        flexWrap: "wrap",
        backgroundColor: tokens.surface1,
      }}
    >
      <Pressable
        {...searchableHeader}
        onPress={onToggle}
        accessibilityRole="button"
        aria-expanded={expanded}
        accessibilityState={{ expanded }}
        accessibilityLabel={[
          label,
          data.title,
          result,
          meta,
          data.plan?.decision,
          showDiff && `${changes.added} added, ${changes.removed} removed`,
        ]
          .filter(Boolean)
          .join(", ")}
        style={(state) => [
          headerRow,
          { flexGrow: 1, flexShrink: 1, flexBasis: 226, minWidth: 0 },
          headerFeedback(tokens, state),
        ]}
      >
        <View
          style={{
            flex: 1,
            minWidth: 0,
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            columnGap: 6,
            rowGap: 2,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              flexGrow: 1,
              flexShrink: 1,
              flexBasis: tokens.fs(!hasTitle ? 65 : data.plan ? 140 : 166),
              minWidth: 0,
              gap: 8,
            }}
          >
            <ToolMark data={data} tokens={tokens} label={label} />
            {hasTitle && (
              <Text
                selectable={Platform.OS === "web"}
                numberOfLines={1}
                ellipsizeMode={data.filePath ? "middle" : "tail"}
                style={{
                  fontFamily: command ? tokens.fontMono : tokens.fontUi,
                  fontSize: tokens.fs(12.5),
                  fontWeight: command ? "500" : "600",
                  color: tokens.foreground,
                  flex: 1,
                  minWidth: 0,
                }}
              >
                {data.title}
              </Text>
            )}
          </View>
          {data.plan || showDiff || meta || result ? (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                flexWrap: "wrap",
                flexShrink: 1,
                maxWidth: "100%",
                columnGap: 6,
                rowGap: 2,
              }}
            >
              {data.plan && <PlanBadge plan={data.plan} tokens={tokens} />}
              {showDiff && changes.added > 0 && (
                <Text style={{ ...delta, color: captionTint(tokens, tokens.success) }}>
                  +{changes.added}
                </Text>
              )}
              {showDiff && changes.removed > 0 && (
                <Text style={{ ...delta, color: captionTint(tokens, tokens.danger) }}>
                  −{changes.removed}
                </Text>
              )}
              {meta ? (
                <Text
                  selectable
                  style={[
                    caption,
                    showDiff && {
                      borderLeftWidth: 1,
                      borderLeftColor: tokens.border,
                      paddingLeft: 5,
                    },
                  ]}
                >
                  {meta}
                </Text>
              ) : null}
              {result && !(data.plan?.decision === "canceled" && result === "Canceled") ? (
                <ToolStatus
                  text={result}
                  tokens={tokens}
                  failed={isFailed || failedExit}
                  running={isRunning}
                />
              ) : null}
            </View>
          ) : null}
        </View>
        <Disclosure expanded={expanded} tokens={tokens} />
      </Pressable>
      {onOpenPlan && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open plan in side panel"
          style={(state) => [
            headerRow,
            {
              alignSelf: "stretch",
              minHeight: 0,
              maxWidth: "100%",
              paddingVertical: 6,
              gap: 5,
            },
            headerFeedback(tokens, state),
          ]}
          onPress={onOpenPlan}
        >
          <Icon name="PanelRightOpen" size={14} color={captionTint(tokens, tokens.accent)} />
          <Text
            style={{ ...caption, color: captionTint(tokens, tokens.accent), fontWeight: "500" }}
          >
            Open panel
          </Text>
        </Pressable>
      )}
    </View>
  );
}
