import { fileHighlightLanguage } from "../../shared/highlight-languages";
import React, { useState, useEffect, useMemo, useCallback } from "react";
import { View, Text, Pressable, StyleSheet, Modal, ScrollView, Platform, SafeAreaView } from "react-native";
import { useCopy } from "./use-copy";
import { canHighlightCode } from "../../shared/highlight-limits";
import { LINK_UNDERLINE, plainLinkProps } from "./markdown/link-style";
import { Glyph } from "./glyph";
import { frosted } from "./frosted";
import { surfaceProps } from "./view-props";
import { Pop } from "./motion";
import { useReducedMotion } from "./reduced-motion";
import { cardMetrics, radius, spacing, type ExtendedThemeTokens } from "./theme-tokens";
import { FileTypeLogo, detectFileType } from "./file-type-logo";
import { selectableSurface, unselectable } from "./selection";
import { selectionCodeSurface, selectionSurface } from "./selection-actions";
import { useHighlightedLines } from "../highlight";
import {
  diffKinds,
  type DiffKind,
  diffLineNumbers,
  intralineRanges,
  sideBySideRows,
} from "./diff-text";
import { planFold, useFold } from "../fold";
import { FoldBar } from "./fold-bar";
import {
  classifyLines,
  renderDiffBodyLine,
  renderShikiLine,
  renderSyntaxLine,
  type LineEmphasis,
} from "./syntax-line";

export { classifyLines, detectEmbedded } from "./syntax-line";
export { renderPlainOutput, renderTerminalOutput, type OpenOutputPath } from "./terminal-output";

interface SyntaxHighlightProps {
  code: string;
  language?: "typescript" | "bash" | "diff" | "json" | "python" | string;
  tokens: ExtendedThemeTokens;
  showLineNumbers?: boolean;
  /** The file line the first row sits on, for code that began mid-file. */
  startLine?: number;
  /**
   * A diff whose hunk positions are relative to a snippet rather than the file
   * draws no numbers: sequential ones would claim a place it does not know.
   */
  relativeDiff?: boolean;
  /** Lines shown before the rest folds behind a control; 0 shows them all. */
  maxLines?: number;
  filename?: string;
  compact?: boolean;
  /** The tool header already names the shell. Let short commands share a row with Copy. */
  command?: boolean;
  /** Opens the file using the current path preference. Omitted: plain label. */
  onRevealFile?: () => void;
  /** A row to mark, counted from 1 on the file's own numbering (see `startLine`). */
  highlightLine?: number;
  /** Where the marked row sits, in pixels from the top of the block, once it is laid out. */
  onHighlightPosition?: (y: number) => void;
}

/**
 * The dialect used to colour code tokens. A diff carries no dialect of its own,
 * so it borrows the one belonging to the file being patched.
 */
function dialectFor(isDiff: boolean, language: string, filename?: string): string {
  if (!isDiff) return language;
  const ext = fileHighlightLanguage(filename);
  if (ext === "python") return "python";
  if (ext === "html") return "html";
  if (ext === "css" || ext === "scss" || ext === "sass") return "css";
  return "typescript";
}

/**
 * Which tint a diff row carries, or null for context rows, hunk headers and
 * every non-diff block. Reading it for the neighbouring rows is what lets a
 * run of changes render as one shape instead of a stack of them.
 */
function diffTint(kind?: DiffKind) {
  return kind === "add" || kind === "remove" ? kind : null;
}

/** A unified hunk header, which no source file opens a line with. */
const HUNK_HEADER_RE = /^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/;
/** How far into a block a diff must announce itself before it reads as code. */
const DIFF_SCAN_LINES = 8;

/**
 * Whether a block is a unified diff whatever its label says. A tool labels a
 * patch with the file it patches often enough that the label cannot be trusted,
 * and the markers only make sense once the block is read as a diff.
 */
function looksLikeUnifiedDiff(lines: string[]): boolean {
  const limit = Math.min(lines.length, DIFF_SCAN_LINES);
  for (let idx = 0; idx < limit; idx += 1) {
    const line = lines[idx] ?? "";
    if (HUNK_HEADER_RE.test(line)) return true;
    if (line.startsWith("diff --git ")) return true;
    if (line.startsWith("--- ") && (lines[idx + 1] ?? "").startsWith("+++ ")) return true;
  }
  return false;
}

/** Leave an empty line for each header so source tokens keep their row index. */
function strippedDiffCode(lines: string[], kinds: DiffKind[]): string {
  return lines.map((line, i) => (kinds[i] === "meta" ? "" : line.slice(1))).join("\n");
}

/** Count hidden lines without splitting them into a second array of strings. */
function codeWindow(code: string, limit: number) {
  const full = code.replace(/\r?\n$/, "");
  if (limit <= 0) return { full, preview: full, plan: null };
  let count = 1;
  let end = full.length;
  for (let at = full.indexOf("\n"); at >= 0; at = full.indexOf("\n", at + 1)) {
    if (count === limit) end = full[at - 1] === "\r" ? at - 1 : at;
    count++;
  }
  const plan = planFold(count, limit, "head");
  return { full, preview: plan ? full.slice(0, end) : full, plan };
}

/** At large font sizes a narrow pane can fit just the gutters. Keep the two
 * sides aligned and allow panning across the rows, leaving controls in place. */
function CodeRows({ minWidth, children }: { minWidth: number; children: React.ReactNode }) {
  const [width, setWidth] = useState(0);
  return (
    <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {width > 0 && width < minWidth ? (
        <ScrollView horizontal>
          <View style={{ width: minWidth }}>{children}</View>
        </ScrollView>
      ) : (
        children
      )}
    </View>
  );
}

export function SyntaxHighlightBlock({
  code,
  language: hint,
  tokens,
  showLineNumbers = false,
  startLine = 1,
  relativeDiff = false,
  maxLines = 0,
  filename,
  compact = false,
  command = false,
  onRevealFile,
  highlightLine,
  onHighlightPosition,
}: SyntaxHighlightProps) {
  const language = hint ?? (filename ? (fileHighlightLanguage(filename) ?? "text") : "typescript");
  const { copy, copied, failed } = useCopy(code);
  const reducedMotion = useReducedMotion();
  const [split, setSplit] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    if (!fullscreen || Platform.OS !== "web" || typeof document === "undefined") return;
    // Keep host shortcuts out of the way. Modal owns Escape on keyup. Closing
    // on keydown too would send that keyup to the dialog behind the diff.
    const guard = (event: KeyboardEvent) => {
      if (event.key === "Escape") event.stopPropagation();
    };
    document.addEventListener("keydown", guard, true);
    return () => document.removeEventListener("keydown", guard, true);
  }, [fullscreen]);
  // The marked row's offset inside the code area and the code area's inside the
  // block: layout reports each separately and in no fixed order.
  const [rowY, setRowY] = useState<number | null>(null);
  const [areaY, setAreaY] = useState<number | null>(null);
  useEffect(() => {
    if (rowY !== null && areaY !== null) onHighlightPosition?.(areaY + rowY);
  }, [rowY, areaY, onHighlightPosition]);

  const { full, preview, plan } = useMemo(() => codeWindow(code, maxLines), [code, maxLines]);
  const { folded, open, setOpen: setFoldOpen, foldRef } = useFold(code, plan);
  const visible = folded && !fullscreen ? preview : full;
  const lines = useMemo(() => visible.split(/\r?\n/), [visible]);
  // Only inspect a short prefix to classify even a one-line folded preview.
  const isDiff = useMemo(
    () => language === "diff" || looksLikeUnifiedDiff(full.split(/\r?\n/, DIFF_SCAN_LINES + 1)),
    [language, full],
  );
  const plain = /^(?:text|txt|plaintext)$/i.test(language.trim());
  const highlight = useMemo(
    () => (isDiff || !plain) && canHighlightCode(visible),
    [visible, isDiff, plain],
  );
  const kinds = useMemo(() => (isDiff ? diffKinds(lines) : undefined), [isDiff, lines]);
  const diffNumbers = useMemo(
    () => (showLineNumbers && kinds && !relativeDiff ? diffLineNumbers(lines, kinds) : undefined),
    [kinds, relativeDiff, lines, showLineNumbers],
  );
  const digits = useMemo(() => {
    if (!showLineNumbers || (isDiff && relativeDiff)) return 0;
    const largest = diffNumbers
      ? diffNumbers.reduce((max, row) => Math.max(max, row.oldLine ?? 0, row.newLine ?? 0), 0)
      : startLine + lines.length - 1;
    return Math.max(2, String(largest).length);
  }, [showLineNumbers, isDiff, relativeDiff, diffNumbers, startLine, lines.length]);
  const gutter = digits ? Math.ceil(tokens.fs(8 * digits + 8, "code")) : 0;
  const minRowWidth = (isDiff ? 2 : 1) * gutter + tokens.fs(isDiff && split ? 160 : 80, "code");
  const intraline = useMemo(
    () => (kinds && highlight ? intralineRanges(lines, kinds) : undefined),
    [kinds, highlight, lines],
  );
  const codeLanguage = useMemo(
    () => dialectFor(isDiff, language, filename),
    [isDiff, language, filename],
  );
  // The devicon already names the language. The text badge only earns its
  // place when no brand mark exists for the file.
  const showLanguageBadge = useMemo(
    () => detectFileType(filename, language) === "generic",
    [filename, language],
  );
  const lineDialects = useMemo(
    () => (highlight ? classifyLines(lines, codeLanguage) : []),
    [highlight, lines, codeLanguage],
  );
  const diffBodyCode = useMemo(
    () => (kinds && highlight ? strippedDiffCode(lines, kinds) : undefined),
    [kinds, highlight, lines],
  );
  // Grammar-accurate colours arrive from the daemon one round trip late, and
  // never for a language it has no grammar for. Until then, and after a failed
  // call, the rows below fall back to the tokeniser in this file.
  const highlightResult = useHighlightedLines(
    highlight
      ? {
          code: visible,
          // A provider can label a diff with its source grammar even without a path.
          language: isDiff && plain ? "diff" : language,
          filename,
          dark: tokens.isDark,
          diffBodyCode,
        }
      : null,
  );
  const shikiLines = highlightResult?.lines;
  const diffBodyLines = highlightResult?.diffLines;

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          ...selectableSurface,
          backgroundColor: tokens.surfaceCodeGlass,
          borderRadius: radius.block,
          borderWidth: compact ? 0 : 1,
          borderColor: tokens.borderSubtle,
          overflow: "hidden",
        },
        command: {
          flexDirection: "row-reverse",
          flexWrap: "wrap",
          alignItems: "flex-start",
        },
        commandCopy: {
          maxWidth: "100%",
          paddingHorizontal: spacing.sm,
          paddingVertical: spacing.xs,
        },
        commandCode: {
          maxWidth: "100%",
          flexGrow: 1,
          flexShrink: 1,
        },
        header: {
          flexDirection: "row",
          alignItems: "center",
          flexWrap: "wrap",
          justifyContent: "space-between",
          gap: 6,
          paddingHorizontal: compact ? spacing.sm : spacing.card,
          paddingVertical: spacing.xs,
          borderBottomWidth: 1,
          borderBottomColor: tokens.borderSubtle,
          backgroundColor: tokens.surface1,
        },
        // A long path wraps onto further lines instead of running under the
        // copy button, so the file name stays readable at any pane width.
        headerLeft: {
          flexDirection: "row",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 8,
          flexShrink: 1,
          minWidth: 0,
        },
        filename: {
          fontSize: tokens.fs(12),
          lineHeight: tokens.fs(17),
          fontFamily: tokens.fontUi,
          fontWeight: "600",
          color: tokens.foregroundMuted,
          flexShrink: 1,
          ...(Platform.OS === "web" ? { overflowWrap: "anywhere" } : {}),
        },
        filenameButton: {
          flexShrink: 1,
          minWidth: 0,
        },
        filenameLink: {
          color: tokens.accent,
          textDecorationLine: LINK_UNDERLINE,
          ...unselectable,
        },
        langBadge: {
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(cardMetrics.caption),
          fontWeight: "500",
          textTransform: "uppercase",
          letterSpacing: 0.5,
          color: tokens.foregroundSubtle,
          backgroundColor: tokens.surface2,
          paddingHorizontal: 6,
          paddingVertical: 2,
          borderRadius: radius.chip,
          flexShrink: 1,
        },
        actions: {
          flexDirection: "row",
          flexWrap: "wrap",
          flexShrink: 1,
          justifyContent: "flex-end",
          gap: 4,
          maxWidth: "100%",
        },
        action: {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          minHeight: Platform.OS === "web" ? 24 : cardMetrics.minHeaderHeight - spacing.sm,
          gap: 4,
          paddingHorizontal: 8,
          paddingVertical: 3,
          borderRadius: radius.block,
          backgroundColor: tokens.surface2,
          maxWidth: "100%",
        },
        copy: {
          // Reserve the width of the longer label so confirmation never
          // pushes a neighbouring action onto another line.
          minWidth: tokens.fs(40) + 32,
        },
        actionText: {
          fontFamily: tokens.fontUi,
          fontSize: tokens.fs(cardMetrics.caption),
          color: tokens.foregroundMuted,
          flexShrink: 1,
          fontWeight: "500",
          ...unselectable,
        },
        codeArea: {
          padding: compact ? spacing.sm : spacing.card,
        },
        lineRow: {
          flexDirection: "row",
          alignItems: "flex-start",
          minHeight: tokens.fs(18, "code"),
        },
        lineNumber: {
          width: gutter,
          fontSize: tokens.fs(12, "code"),
          lineHeight: tokens.fs(18, "code"),
          fontFamily: tokens.fontMono,
          color: tokens.foregroundMuted,
          textAlign: "right",
          paddingRight: tokens.fs(8, "code"),
          ...unselectable,
        },
        lineContent: {
          flex: 1,
          minWidth: 0,
          ...(Platform.OS === "web" ? { overflowWrap: "anywhere" } : {}),
          fontSize: tokens.fs(12, "code"),
          lineHeight: tokens.fs(18, "code"),
          fontFamily: tokens.fontCode,
          color: tokens.foreground,
        },
      }),
    [tokens, compact, gutter],
  );

  const renderLine = useCallback(
    (idx: number, side?: "old" | "new") => {
      const line = lines[idx] ?? "";
      const shikiLine = shikiLines?.[idx];
      // The patched file's tokens, and only for a line the file owns. A
      // chrome line keeps the diff rendering it has today.
      const bodyLine = kinds && kinds[idx] !== "meta" ? diffBodyLines?.[idx] : undefined;
      const kind = diffTint(kinds?.[idx]);
      const spans = intraline?.get(idx);
      // The part of the row that changed gets a stronger tint of the same
      // colour, so a one-word edit reads as one word, not as two lines.
      const emphasis: LineEmphasis | undefined =
        spans && kind
          ? {
              ranges: spans,
              bg:
                kind === "add"
                  ? tokens.syntax.diffAddEmphasisBg
                  : tokens.syntax.diffRemoveEmphasisBg,
            }
          : undefined;
      const marked = highlightLine !== undefined && startLine + idx === highlightLine;
      const lineBg =
        kind === "add"
          ? tokens.syntax.diffAddBg
          : kind === "remove"
            ? tokens.syntax.diffRemoveBg
            : marked
              ? tokens.accentBg
              : "transparent";

      // Adjacent added and removed rows form one hunk. Only the hunk's
      // outer edges round, so a delete-to-add transition stays flush.
      const previousKind = diffTint(kinds?.[idx - 1]);
      const nextKind = diffTint(kinds?.[idx + 1]);
      const opensRun = kind !== null && previousKind === null;
      const closesRun = kind !== null && nextKind === null;
      const corner = radius.chip;

      return (
        <View
          key={idx}
          onLayout={
            marked && !side && !fullscreen
              ? (event) => setRowY(event.nativeEvent.layout.y)
              : undefined
          }
          style={[
            styles.lineRow,
            {
              backgroundColor: lineBg,
              borderTopLeftRadius: opensRun ? corner : 0,
              borderTopRightRadius: opensRun ? corner : 0,
              borderBottomLeftRadius: closesRun ? corner : 0,
              borderBottomRightRadius: closesRun ? corner : 0,
            },
          ]}
        >
          {side && showLineNumbers && diffNumbers ? (
            <Text style={styles.lineNumber}>
              {diffNumbers[idx]?.[side === "old" ? "oldLine" : "newLine"] ?? ""}
            </Text>
          ) : showLineNumbers && !(isDiff && relativeDiff) && diffNumbers ? (
            // Two columns, as a unified diff has two files: a removed row
            // sits only in the old one, an added row only in the new one.
            <>
              <Text style={styles.lineNumber}>{diffNumbers[idx]?.oldLine ?? ""}</Text>
              <Text style={styles.lineNumber}>{diffNumbers[idx]?.newLine ?? ""}</Text>
            </>
          ) : showLineNumbers && !(isDiff && relativeDiff) ? (
            <Text style={styles.lineNumber}>{startLine + idx}</Text>
          ) : null}
          <Text selectable style={styles.lineContent}>
            {!highlight
              ? line
              : bodyLine
                ? renderDiffBodyLine(line, bodyLine, tokens, emphasis)
                : shikiLine && (!kinds || kinds[idx] === "meta")
                  ? renderShikiLine(shikiLine, tokens)
                  : renderSyntaxLine(
                      line,
                      isDiff,
                      language,
                      lineDialects[idx] ?? codeLanguage,
                      tokens,
                      emphasis,
                    )}
          </Text>
        </View>
      );
    },
    [
      lines,
      kinds,
      shikiLines,
      diffBodyLines,
      intraline,
      tokens,
      highlightLine,
      startLine,
      fullscreen,
      styles,
      showLineNumbers,
      diffNumbers,
      isDiff,
      relativeDiff,
      highlight,
      language,
      lineDialects,
      codeLanguage,
    ],
  );
  const renderContent = useCallback(
    (visibleLines: string[]) => {
      if (!split || !isDiff) return visibleLines.map((_, idx) => renderLine(idx));
      const target = highlightLine === undefined ? -1 : highlightLine - startLine;
      return sideBySideRows(visibleLines, kinds).map((row, idx) =>
        row.header !== undefined ? (
          renderLine(row.header)
        ) : (
          <View
            key={`pair-${idx}`}
            style={{ flexDirection: "row", alignItems: "stretch" }}
            onLayout={
              !fullscreen && (row.old === target || row.new === target)
                ? (event) => setRowY(event.nativeEvent.layout.y)
                : undefined
            }
          >
            <View
              style={{
                flex: 1,
                minWidth: 0,
                borderRightWidth: 1,
                borderColor: tokens.borderSubtle,
              }}
            >
              {row.old !== undefined ? renderLine(row.old, "old") : null}
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              {row.new !== undefined ? renderLine(row.new, "new") : null}
            </View>
          </View>
        ),
      );
    },
    [split, isDiff, renderLine, kinds, tokens.borderSubtle, highlightLine, startLine, fullscreen],
  );

  // A copy result, a position measurement or a hidden streamed line need not
  // rebuild the visible row tree. The modal can read the entire patch without
  // unfolding the transcript behind it.
  const transcriptRows = folded && plan ? plan.head : lines.length;
  const content = useMemo(
    () => renderContent(transcriptRows < lines.length ? lines.slice(0, transcriptRows) : lines),
    [renderContent, lines, transcriptRows],
  );
  const modalContent = useMemo(
    () => (fullscreen && transcriptRows < lines.length ? renderContent(lines) : content),
    [fullscreen, transcriptRows, lines, renderContent, content],
  );

  const copyColor = failed ? tokens.danger : copied ? tokens.success : tokens.foregroundMuted;
  const commandRow = command && !isDiff;
  const copyButton = (
    <Pressable
      onPress={copy}
      style={[styles.action, styles.copy]}
      accessibilityRole="button"
      accessibilityLabel={
        failed ? "Copy failed" : copied ? "Copied" : isDiff ? "Copy diff" : "Copy code"
      }
      accessibilityLiveRegion="polite"
    >
      <Pop trigger={copied}>
        <Glyph name={copied ? "Check" : "Copy"} size={12} color={copyColor} />
      </Pop>
      <Text style={[styles.actionText, { color: copyColor }]}>
        {failed ? "Failed" : copied ? "Copied" : "Copy"}
      </Text>
    </Pressable>
  );
  const renderHeader = (expanded: boolean) =>
    filename || language ? (
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <FileTypeLogo
            filename={filename}
            language={language}
            size="sm"
            foregroundColor={tokens.foreground}
          />
          {filename ? (
            onRevealFile ? (
              <Pressable
                onPress={onRevealFile}
                accessibilityRole="link"
                accessibilityLabel={`Show ${filename}`}
                hitSlop={4}
                style={styles.filenameButton}
              >
                <Text
                  numberOfLines={expanded ? 2 : undefined}
                  style={[styles.filename, styles.filenameLink]}
                  {...plainLinkProps()}
                >
                  {filename}
                </Text>
              </Pressable>
            ) : (
              <Text selectable numberOfLines={expanded ? 2 : undefined} style={styles.filename}>
                {filename}
              </Text>
            )
          ) : null}
          {showLanguageBadge ? (
            <Text selectable style={styles.langBadge}>
              {language}
            </Text>
          ) : null}
        </View>
        <View style={styles.actions}>
          {isDiff ? (
            <Pressable
              onPress={() => setSplit(!split)}
              style={styles.action}
              accessibilityRole="button"
              accessibilityLabel={split ? "Switch to inline diff" : "Switch to side by side diff"}
            >
              <Text style={styles.actionText}>{split ? "Inline" : "Side by side"}</Text>
            </Pressable>
          ) : null}
          {copyButton}
          {isDiff ? (
            <Pressable
              onPress={() => setFullscreen(!expanded)}
              style={styles.action}
              accessibilityRole="button"
              accessibilityLabel={expanded ? "Close fullscreen diff" : "Open fullscreen diff"}
            >
              <Text style={styles.actionText}>{expanded ? "Close" : "Fullscreen"}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    ) : null;

  return (
    <>
      <View
        ref={foldRef}
        {...surfaceProps(frosted, selectionSurface)}
        style={[styles.container, commandRow && styles.command]}
      >
        {commandRow ? <View style={styles.commandCopy}>{copyButton}</View> : renderHeader(false)}

        <View
          {...selectionCodeSurface}
          style={[styles.codeArea, commandRow && styles.commandCode]}
          onLayout={
            onHighlightPosition && highlightLine !== undefined
              ? (event) => setAreaY(event.nativeEvent.layout.y)
              : undefined
          }
        >
          <CodeRows minWidth={minRowWidth}>{content}</CodeRows>
          {plan && (folded || open) ? (
            <FoldBar
              hidden={plan.hidden}
              open={open}
              tokens={tokens}
              onPress={() => setFoldOpen(!open)}
            />
          ) : null}
        </View>
      </View>
      {fullscreen ? (
        <Modal
          visible
          animationType={reducedMotion ? "none" : "fade"}
          onRequestClose={() => setFullscreen(false)}
        >
          <SafeAreaView style={{ flex: 1, backgroundColor: tokens.surface0 }} accessibilityViewIsModal>
            <ScrollView style={{flexGrow:0, maxHeight:"45%"}}>{renderHeader(true)}</ScrollView>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1 }}>
              <View {...selectionCodeSurface} style={styles.codeArea}>
                <CodeRows minWidth={minRowWidth}>{modalContent}</CodeRows>
              </View>
            </ScrollView>
          </SafeAreaView>
        </Modal>
      ) : null}
    </>
  );
}
