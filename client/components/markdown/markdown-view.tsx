import { isArchivePath, sandboxFilePath } from "../../sandbox-path";
import { markerText, type CodexMarker } from "./codex-marker";
import { MarkerCard } from "./marker-card";
import { ColorPreview, ColorText } from "./color-preview";
import { IOSSelectableProse, selectableProseMarkdown, isSelectableProseBlock } from "../ios-selectable-prose";
import React, { createContext, memo, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Alert, View, Text, Pressable, ScrollView, Platform, StyleSheet } from "react-native";
import type { TextStyle, ViewStyle } from "react-native";
import { Glyph } from "../glyph";
import { radius, withAlpha, type ExtendedThemeTokens } from "../theme-tokens";
import { selectableSurface, unselectable } from "../selection";
import { selectionSurface } from "../selection-actions";
import { SyntaxHighlightBlock } from "../syntax-highlight";
import { openLink } from "../open-link";
import { pathKind, type PathKind } from "./file-path";
import { labelMisleads, linkProps, pathLinkProps, plainLinkProps, webLinkKeys } from "./link-style";
import { headingSlugs, parseFileLink } from "../../file-link";
import { inlineToText as inlineText, parseMarkdownStream, type MarkdownSnapshot, type MdAlign, type MdBlock, type MdInline, type MdListItem } from "./parse";
import { ReplyImage, THUMB_HEIGHT, THUMB_WIDTH } from "../reply-image";
import { isImagePath, useImageFile } from "../../image-file";
import { useEnhancerPreferences } from "../../preferences";
import { useRemoteImageInfo } from "../../remote-image-info";

/**
 * The assistant's own prose, drawn by the plugin instead of the host. Three
 * variants exist because one rhythm cannot serve both a one-line answer and a
 * ten-section report; the user picks the one that matches their thread.
 */
export type MarkdownVariant = "document" | "compact" | "terminal";

export const MARKDOWN_VARIANTS: readonly MarkdownVariant[] = ["document", "compact", "terminal"];

export interface MarkdownViewProps {
  text: string;
  tokens: ExtendedThemeTokens;
  variant: MarkdownVariant;
  /** Draws `==text==` as a highlighter mark; off keeps the equals signs as typed. */
  marks?: boolean;
  /**
   * A line of the source (counted from 1) to mark: the block that holds it is
   * tinted, and `onLinePosition` gets its offset from the top of the text.
   */
  line?: number;
  /** A heading's slug to mark instead, as `#usage` in a link names it. */
  anchor?: string;
  onLinePosition?: (y: number) => void;
}

type MdTableBlock = Extract<MdBlock, { kind: "table" }>;

interface VariantMetrics {
  bodySize: number;
  bodyLineHeight: number;
  /** Body text on the mono family, which also drives table column estimates. */
  mono: boolean;
  blockGap: number;
  headingSizes: readonly [number, number, number, number];
  headingGap: number;
  /** Draws a rule under h1 and h2. */
  headingRule: boolean;
  /** Prefixes headings with their own `#` run instead of relying on size. */
  headingHash: boolean;
  markerWidth: number;
  itemGap: number;
  indentStep: number;
  tableGap: number;
  columnMin: number;
  columnMax: number;
  glyphSize: number;
  codeCompact: boolean;
  codeLineNumbers: boolean;
}

const VARIANT_METRICS: Record<MarkdownVariant, VariantMetrics> = {
  // document: for a long answer read top to bottom. Wide leading and big ruled
  // headings buy scanability with vertical space, so a section can be found
  // without reading it.
  document: {
    bodySize: 14,
    bodyLineHeight: 22,
    mono: false,
    blockGap: 12,
    headingSizes: [22, 18, 16, 13],
    headingGap: 8,
    headingRule: true,
    headingHash: false,
    markerWidth: 20,
    itemGap: 4,
    indentStep: 18,
    tableGap: 12,
    columnMin: 60,
    columnMax: 320,
    glyphSize: 14,
    codeCompact: false,
    codeLineNumbers: false,
  },
  // compact: for a short reply in a crowded thread. Spacing is tight and
  // headings stay near body size, so a three-line answer reads as one bubble
  // rather than a document.
  compact: {
    bodySize: 13,
    bodyLineHeight: 19,
    mono: false,
    blockGap: 7,
    headingSizes: [16.5, 14.5, 13.5, 12],
    headingGap: 4,
    headingRule: false,
    headingHash: false,
    markerWidth: 15,
    itemGap: 2,
    indentStep: 13,
    tableGap: 12,
    columnMin: 48,
    columnMax: 240,
    glyphSize: 11,
    codeCompact: true,
    codeLineNumbers: false,
  },
  // terminal: for an answer that is mostly code. Body text joins the code on
  // the mono family at a tight line height, headings keep their literal `##`
  // marker, and fences carry line numbers so prose and code read as one log.
  terminal: {
    bodySize: 12.5,
    bodyLineHeight: 17.5,
    mono: true,
    blockGap: 9,
    headingSizes: [14.5, 13.5, 12.5, 12],
    headingGap: 7,
    headingRule: false,
    headingHash: true,
    markerWidth: 18,
    itemGap: 1,
    indentStep: 16,
    tableGap: 14,
    columnMin: 52,
    columnMax: 280,
    glyphSize: 11,
    codeCompact: false,
    codeLineNumbers: true,
  },
};

// One marker per level, so a nested item is distinguishable from its parent
// even when the indent is clipped by a narrow card.
const BULLETS = ["\u2022", "\u25e6", "\u2023"] as const;
const HASH_LABELS = ["# ", "## ", "### ", "#### "] as const;
const HEADING_KEYS = ["h1", "h2", "h3", "h4"] as const;
const INDENT_KEYS = ["indent0", "indent1", "indent2", "indent3"] as const;
const ALIGN_KEYS: Record<MdAlign, "cellLeft" | "cellCenter" | "cellRight"> = {
  left: "cellLeft",
  center: "cellCenter",
  right: "cellRight",
};

// React Native offers no synchronous text measurement, so a column's width is
// estimated from its longest cell. These ratios are the average advance width
// of Inter and Iosevka as a fraction of the font size.
const CHAR_RATIO_UI = 0.55;
const CHAR_RATIO_MONO = 0.62;

// A marker sits in a fixed column, so its width has to carry the gutter the
// style adds; an estimate that forgets it wraps `2.` onto a second line.
const MARKER_GAP = 6;
// The inline-code chip's own horizontal padding, counted twice per chip when a
// table column is measured, and matched by the cell's padding so a chip never
// sits against the column edge.
const CODE_CHIP_PADDING = 4;
const TABLE_CELL_PADDING = 6;

/** Every style the renderer draws with, so callers never infer it from the builder. */
interface MarkdownStyles {
  root: ViewStyle;
  headingBlock: ViewStyle;
  headingBlockFirst: ViewStyle;
  h1: TextStyle;
  h2: TextStyle;
  h3: TextStyle;
  h4: TextStyle;
  headingHash: TextStyle;
  headingRule: ViewStyle;
  paragraph: TextStyle;
  plain: TextStyle;
  listBlock: ViewStyle;
  listRow: ViewStyle;
  indent0: ViewStyle;
  indent1: ViewStyle;
  indent2: ViewStyle;
  indent3: ViewStyle;
  markerBullet: TextStyle;
  markerOrdered: TextStyle;
  checkboxCell: ViewStyle;
  itemText: TextStyle;
  itemTextDone: TextStyle;
  quote: ViewStyle;
  quoteText: TextStyle;
  codeBlock: ViewStyle;
  rule: ViewStyle;
  tableScroll: ViewStyle;
  tableContent: ViewStyle;
  tableHeaderRow: ViewStyle;
  tableRow: ViewStyle;
  tableHeaderCell: TextStyle;
  tableCell: TextStyle;
  cellLeft: TextStyle;
  cellCenter: TextStyle;
  cellRight: TextStyle;
  strong: TextStyle;
  emphasis: TextStyle;
  strike: TextStyle;
  /** Null when highlighting is off, so a mark is drawn back as typed. */
  mark: TextStyle | null;
  reference: TextStyle;
  codeSpan: TextStyle;
  link: TextStyle;
}

interface RenderContext {
  styles: MarkdownStyles;
  tokens: ExtendedThemeTokens;
  metrics: VariantMetrics;
  /** Lines of a code block shown before the rest folds; zero shows all. */
  codeMaxLines: number;
}

/**
 * Scales every metric by the text-size preference. Spacing joins the type
 * sizes: a body drawn a size larger inside the authored gaps reads cramped,
 * and column estimates below already derive from `bodySize`.
 */
function scaleMetrics(metrics: VariantMetrics, scale: number, spacing: number): VariantMetrics {
  if (scale === 1 && spacing === 1) return metrics;
  return {
    bodySize: metrics.bodySize * scale,
    // Line spacing multiplies the line height alone: the gaps between blocks
    // follow the type size, so a looser paragraph does not also move its neighbours.
    bodyLineHeight: metrics.bodyLineHeight * scale * spacing,
    mono: metrics.mono,
    blockGap: metrics.blockGap * scale,
    headingSizes: metrics.headingSizes.map((size) => size * scale) as [
      number,
      number,
      number,
      number,
    ],
    headingGap: metrics.headingGap * scale,
    headingRule: metrics.headingRule,
    headingHash: metrics.headingHash,
    markerWidth: metrics.markerWidth * scale,
    itemGap: metrics.itemGap * scale,
    indentStep: metrics.indentStep * scale,
    tableGap: metrics.tableGap * scale,
    columnMin: metrics.columnMin * scale,
    columnMax: metrics.columnMax * scale,
    glyphSize: metrics.glyphSize * scale,
    codeCompact: metrics.codeCompact,
    codeLineNumbers: metrics.codeLineNumbers,
  };
}

export function MarkdownView({
  text,
  tokens,
  variant,
  marks = false,
  line,
  anchor,
  onLinePosition,
}: MarkdownViewProps) {
  // Only committed snapshots are reused. Aborted renders cannot advance
  // another render's cursor or change its blocks.
  const previous = useRef<MarkdownSnapshot | undefined>(undefined);
  const parsed = useMemo(() => parseMarkdownStream(text, previous.current), [text]);
  useEffect(() => { previous.current = parsed; }, [parsed]);
  const { blocks, starts } = parsed;
  // An anchor names a heading; otherwise the last block that opened on or
  // before the line holds it.
  const marked = useMemo(() => {
    if (anchor !== undefined) {
      const headings = blocks.flatMap((block, index) =>
        block.kind === "heading" ? [{ index, title: inlineText(block.spans) }] : [],
      );
      const at = headingSlugs(headings.map(heading => heading.title)).indexOf(anchor);
      return headings[at]?.index ?? -1;
    }
    if (line !== undefined) {
      for (let at = starts.length - 1; at >= 0; at--) if (starts[at]! < line) return at;
    }
    return -1;
  }, [blocks, starts, anchor, line]);
  const metrics = useMemo(
    () => scaleMetrics(VARIANT_METRICS[variant], tokens.scales.reply, tokens.replySpacing),
    [variant, tokens],
  );
  const styles = useMemo(() => {
    const built = buildStyles(tokens, variant, metrics);
    return { ...built, mark: marks ? built.mark : null };
  }, [tokens, variant, metrics, marks]);
  const { codeMaxLines } = useEnhancerPreferences();
  const context = useMemo<RenderContext>(
    () => ({ styles, tokens, metrics, codeMaxLines }),
    [styles, tokens, metrics, codeMaxLines],
  );

  const markBlock = (node: React.ReactNode, at: number) => (
    <View
      key={`m${at}`}
      onLayout={(event) => onLinePosition?.(event.nativeEvent.layout.y)}
      style={{ backgroundColor: tokens.accentBg, borderRadius: radius.block }}
    >
      {node}
    </View>
  );

  // Only the native iOS prose view needs the source of each group.
  const sourceLines = useMemo(() => {
    if (Platform.OS !== "ios") return null;
    const lines = parsed.text.replace(/\r\n?/g, "\n").split("\n");
    for (const end of parsed.sectionEnds) lines[end] = "";
    return lines;
  }, [parsed]);
  const rendered: React.ReactNode[] = [];
  for (let index = 0; index < blocks.length; index++) {
    const block = blocks[index]!;
    if (sourceLines && isSelectableProseBlock(block) && marked !== index) {
      const fallback: React.ReactNode[] = [];
      let end = index;
      while (end < blocks.length && end !== marked && isSelectableProseBlock(blocks[end]!)) {
        const next = blocks[end]!;
        fallback.push(next.kind === "paragraph"
          ? <Text key={`p${end}`} selectable style={styles.paragraph}>{renderInline(next.spans, styles, `p${end}`)}</Text>
          : <MarkdownBlock key={`p${end}`} block={next} index={end} context={context} />);
        end++;
      }
      const markdown = sourceLines.slice(starts[index], starts[end] ?? sourceLines.length).join("\n").trimEnd();
      const body = styles.paragraph;
      rendered.push(<IOSSelectableProse key={`prose${index}`} markdown={markdown} textStyle={body}
        paragraphGap={metrics.blockGap} inlineStyles={{ strong: styles.strong, emphasis: styles.emphasis, code: styles.codeSpan }}
        blockStyles={{
          h1: { ...styles.h1, marginTop: metrics.blockGap, marginBottom: metrics.blockGap },
          h2: { ...styles.h2, marginTop: metrics.blockGap, marginBottom: metrics.blockGap },
          h3: { ...styles.h3, marginTop: metrics.blockGap, marginBottom: metrics.blockGap },
          h4: { ...styles.h4, marginTop: metrics.blockGap, marginBottom: metrics.blockGap },
          h5: { ...styles.h4, marginTop: metrics.blockGap, marginBottom: metrics.blockGap },
          h6: { ...styles.h4, marginTop: metrics.blockGap, marginBottom: metrics.blockGap },
          list: { ...body, marginTop: 0, marginBottom: metrics.blockGap, itemSpacing: metrics.itemGap },
          blockquote: { ...body, ...styles.quoteText, marginTop: 0, marginBottom: metrics.blockGap },
        }}>
        <View style={{ gap: metrics.blockGap }}>{fallback}</View>
      </IOSSelectableProse>);
      index = end - 1;
      continue;
    }
    if (block.kind !== "image") {
      const node = <MarkdownBlock key={`b${index}`} block={block} index={index} context={context} />;
      rendered.push(index === marked ? markBlock(node, index) : node);
      continue;
    }
    // Consecutive pictures share a wrapping row.
    const run: Extract<MdBlock, { kind: "image" }>[] = [];
    let end = index;
    for (let next = blocks[end]; next?.kind === "image"; next = blocks[end]) {
      run.push(next);
      end++;
    }
    const strip = (
      <View
        key={`b${index}`}
        style={[
          styles.codeBlock,
          { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: 8 },
        ]}
      >
        {run.map((image, offset) => (
          <MarkdownImage
            key={`${index}:${offset}`}
            src={image.src}
            alt={image.alt}
            tokens={tokens}
          />
        ))}
      </View>
    );
    rendered.push(marked >= index && marked < end ? markBlock(strip, index) : strip);
    index = end - 1;
  }

  return (
    <ColorPreview tokens={tokens}><View {...selectionSurface} style={styles.root}>
      {rendered}
    </View></ColorPreview>
  );
}

/**
 * The folder that relative image paths resolve against, when the text is a file
 * on disk (the side panel) and not a reply. Absolute, or null for a reply.
 */
export const ImageBaseContext = createContext<string | null>(null);

/**
 * An image the agent put in its reply. A local file goes through the daemon
 * RPC, because the client may be a phone that cannot reach the agent's disk,
 * and `data:` sources are drawn as they are.
 *
 * A remote `http(s)` address is not fetched on its own: the agent writes the
 * URL, so loading it would send a request, carrying whatever the address
 * holds, to a server the reader never chose. It waits behind a Load button that
 * names the server, unless the reader has turned automatic loading on.
 */
function MarkdownImage({
  src,
  alt,
  tokens,
}: {
  src: string;
  alt: string;
  tokens: ExtendedThemeTokens;
}) {
  const { loadRemoteImages } = useEnhancerPreferences();
  const [approvedSrc, setApproved] = useState<string>();
  const approved = approvedSrc === src;
  const [hostHover, setHostHover] = useState(false);
  const inline = /^data:image\//i.test(src);
  const remote = /^https?:/i.test(src);
  const base = useContext(ImageBaseContext);
  const path = inline || remote ? undefined : localImagePath(src, base);
  const local = useImageFile(path, null);
  const loadable = remote && (loadRemoteImages || approved);
  const remoteInfo = useRemoteImageInfo(loadable ? src : undefined);

  // The agent's own description, unless it is the bare word the host writes
  // for an image it did not describe. Then the file or the server names it.
  const described = alt.trim() && !/^image$/i.test(alt.trim()) ? alt.trim() : undefined;

  if (remote && !loadRemoteImages && !approved) {
    return (
      // A tile the size of a picture, so a reply with a held image keeps the
      // shape it will have once the reader loads it.
      <View
        style={{
          width: THUMB_WIDTH,
          minHeight: THUMB_HEIGHT,
          maxWidth: "100%",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
          padding: 10,
          borderRadius: radius.block,
          borderWidth: 1,
          borderStyle: "dashed",
          borderColor: tokens.border,
          backgroundColor: tokens.surfaceCode,
        }}
      >
        <Glyph name="Image" size={18} color={tokens.foregroundMuted} />
        {described ? (
          <Text
            numberOfLines={1}
            style={{
              maxWidth: "100%",
              textAlign: "center",
              fontFamily: tokens.fontUi,
              fontSize: tokens.fs(11),
              color: tokens.foregroundMuted,
            }}
          >
            {described}
          </Text>
        ) : null}
        <View style={{ alignItems: "center", maxWidth: "100%" }}>
          <Text
            style={{
              fontFamily: tokens.fontUi,
              fontSize: tokens.fs(11),
              color: tokens.foregroundSubtle,
            }}
          >
            Remote image from
          </Text>
          <Pressable
            accessibilityLabel={hostOf(src)}
            onHoverIn={() => setHostHover(true)}
            onHoverOut={() => setHostHover(false)}
            style={{ maxWidth: "100%" }}
          >
            <Text
              selectable
              numberOfLines={touchClient() ? undefined : 1}
              style={{
                ...BREAK_ANYWHERE,
                textAlign: "center",
                fontFamily: tokens.fontUi,
                fontSize: tokens.fs(11),
                fontWeight: "600",
                color: tokens.foreground,
              }}
            >
              {touchClient() ? hostOf(src) : shownHost(hostOf(src))}
            </Text>
            {!touchClient() && hostHover && shownHost(hostOf(src)) !== hostOf(src) ? (
              // The whole name, since the tile can only hold its end.
              <View
                pointerEvents="none"
                style={{
                  position: "absolute",
                  bottom: "100%",
                  left: 0,
                  marginBottom: 6,
                  width: 280,
                  maxWidth: "100%",
                  padding: 8,
                  borderRadius: radius.block,
                  borderWidth: 1,
                  borderColor: tokens.border,
                  // Solid: the tile's icon and caption lie behind it.
                  backgroundColor: tokens.isDark ? "#1f1f23" : "#ffffff",
                  shadowColor: "#000",
                  shadowOpacity: 0.35,
                  shadowRadius: 8,
                  shadowOffset: { width: 0, height: 2 },
                  elevation: 6,
                  zIndex: 20,
                }}
              >
                <Text
                  style={[
                    {
                      fontFamily: tokens.fontUi,
                      fontSize: tokens.fs(11),
                      color: tokens.foreground,
                    },
                    BREAK_ANYWHERE,
                  ]}
                >
                  {hostOf(src)}
                </Text>
              </View>
            ) : null}
          </Pressable>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Load the image from ${hostOf(src)}`}
          onPress={() => setApproved(src)}
          style={{
            minHeight: touchClient() ? 42 : undefined,
            justifyContent: "center",
            paddingHorizontal: 12,
            paddingVertical: 4,
            borderRadius: radius.block,
            backgroundColor: tokens.surface1,
          }}
        >
          <Text style={{ fontFamily: tokens.fontUi, fontSize: tokens.fs(11), color: tokens.accent }}>
            Load
          </Text>
        </Pressable>
      </View>
    );
  }

  const name = path ? (path.split(/[/\\]/).pop() ?? path) : hostOf(src);
  const caption = described ?? name;
  // ReplyImage reserves null for an actual read in progress. An invalid
  // local reference never starts a read, so it needs a terminal state.
  const file = inline
    ? { dataUri: src, width: null, height: null, bytes: null, error: null }
    : remote
      ? { dataUri: src, ...remoteInfo, error: null }
      : path
        ? local
        : { dataUri: null, width: null, height: null, bytes: null, error: "Image unavailable · " + caption };
  return <ReplyImage file={file} caption={caption} tokens={tokens} />;
}

/** A long name wraps at its hyphens and dots first, and anywhere only if it must. */
const BREAK_ANYWHERE = (Platform.OS === "web" ? { overflowWrap: "anywhere" } : {}) as TextStyle;

/** One line of the tile holds about this many characters of a bold name. */
const MAX_HOST_CHARS = 24;
/** How many of them the middle cut keeps from the start; the end gets the rest. */
const HOST_HEAD_CHARS = 8;

/**
 * The server name as the tile shows it. What decides whose server it is stands
 * at the end of a name (`…evil.com`), so a name too long to show is cut in the
 * middle: a few characters of the start, and as much of the end as fits.
 */
function shownHost(host: string): string {
  if (host.length <= MAX_HOST_CHARS) return host;
  return `${host.slice(0, HOST_HEAD_CHARS)}…${host.slice(-(MAX_HOST_CHARS - HOST_HEAD_CHARS - 1))}`;
}

/** The server an address points at, or the address itself when it is not one. */
function hostOf(src: string): string {
  try {
    return new URL(src).hostname || src;
  } catch {
    return src;
  }
}

/** Normalize URL schemes before the image extension check strips path selectors. */
function localImagePath(src: string, base: string | null): string | undefined {
  const path = /^sandbox:/i.test(src) ? sandboxFilePath(src) : fileUrlToPath(src);
  if (!path || /^[\\/]{2}|[\u0000-\u001f\u007f]/.test(path)) return;
  if (/^[a-z][\w+.-]*:/i.test(path) && !/^[a-z]:[\\/]/i.test(path)) return;
  // A relative path in a file resolves beside that file.
  const rooted = /^([a-zA-Z]:[\\/]|[\\/]|~[\\/])/.test(path);
  const resolved = base !== null && !rooted ? base + "/" + path : path;
  return isImagePath(resolved) ? resolved : undefined;
}

/** `file:///C:/a%20b.png` → `C:/a b.png`, `file:///tmp/x.png` → `/tmp/x.png`. */
function fileUrlToPath(src: string): string {
  if (!/^file:/i.test(src)) return src;
  const raw = src.replace(/^file:(?:\/\/(?:localhost)?(?=\/|[a-z]:[\\/]))?/i, "");
  let path = raw;
  try {
    path = decodeURIComponent(raw);
  } catch {
    // A bare `%` in the name (`100%.png`) is not an escape. Keep it as written.
  }
  return /^\/[a-zA-Z]:/.test(path) ? path.slice(1) : path;
}

// A stream keeps completed blocks by reference. In particular, a table or
// code block above the current paragraph should not redraw on each token.
const MarkdownBlock = memo(function MarkdownBlock({ block, index, context }: {
  block: MdBlock;
  index: number;
  context: RenderContext;
}) {
  const key = `b${index}`;
  const { styles, tokens, metrics } = context;

  switch (block.kind) {
    case "heading": {
      const headingStyle = styles[HEADING_KEYS[block.level - 1] ?? "h4"];
      return (
        <View key={key} style={index === 0 ? styles.headingBlockFirst : styles.headingBlock}>
          <Text selectable style={headingStyle}>
            {metrics.headingHash ? (
              <Text style={styles.headingHash}>{HASH_LABELS[block.level - 1] ?? "# "}</Text>
            ) : null}
            {renderInline(block.spans, styles, key)}
          </Text>
          {metrics.headingRule && block.level <= 2 ? <View style={styles.headingRule} /> : null}
        </View>
      );
    }

    case "paragraph": {
      // Only a paragraph of references gets cards. In prose, lists, headings
      // and table cells they stay part of the surrounding selectable text.
      if (block.spans.some(span => span.kind === "marker") &&
          block.spans.every(span => span.kind === "marker" || (span.kind === "text" && !span.text.trim()))) {
        return (
          <View style={{ gap: 6 }}>
            {block.spans.map((span, i) => span.kind === "marker" ?
              <Marker key={i} marker={span} styles={styles} tokens={tokens} /> : null)}
          </View>
        );
      }
      const original = <Text key={key} selectable style={styles.paragraph}>{renderInline(block.spans, styles, key)}</Text>;
      if (Platform.OS !== "ios") return original;
      const markdown = selectableProseMarkdown(block.spans);
      return markdown !== null ? <IOSSelectableProse key={key} markdown={markdown} textStyle={styles.paragraph}
        inlineStyles={{ strong: styles.strong, emphasis: styles.emphasis, code: styles.codeSpan }}>{original}</IOSSelectableProse>
        : <React.Fragment key={key}>{original}</React.Fragment>;
    }

    case "list": {
      const numberWidth = orderedColumnWidth(block.items, metrics);
      return (
        <View key={key} style={styles.listBlock}>
          {block.items.map((item, index) =>
            renderItem(item, `${key}l${index}`, numberWidth, context),
          )}
        </View>
      );
    }

    case "quote":
      return (
        <View key={key} style={styles.quote}>
          {block.paragraphs.map((spans, index) => (
            <Text key={`${key}q${index}`} selectable style={styles.quoteText}>
              {renderInline(spans, styles, `${key}q${index}`)}
            </Text>
          ))}
        </View>
      );

    case "code":
      return (
        <View key={key} style={styles.codeBlock}>
          <SyntaxHighlightBlock
            code={block.code}
            // An empty info string is the author asking for no grammar, which
            // the daemon answers as plain text instead of guessing a language.
            language={block.language === "" ? "plaintext" : block.language}
            tokens={tokens}
            compact={metrics.codeCompact}
            showLineNumbers={metrics.codeLineNumbers}
            maxLines={context.codeMaxLines}
          />
        </View>
      );

    case "rule":
      return <View key={key} style={styles.rule} />;

    case "image":
      return (
        <View key={key} style={styles.codeBlock}>
          <MarkdownImage src={block.src} alt={block.alt} tokens={tokens} />
        </View>
      );

    case "table":
      return renderTable(block, key, context);

    case "plain":
      return (
        <Text key={key} selectable style={styles.plain}>
          {block.text}
        </Text>
      );
  }
});

function renderItem(
  item: MdListItem,
  key: string,
  numberWidth: number,
  context: RenderContext,
): React.ReactNode {
  const { styles, tokens, metrics } = context;
  const depth = item.depth > 3 ? 3 : item.depth;
  const indentStyle = styles[INDENT_KEYS[depth] ?? "indent0"];
  // The body is the flexible column, so a wrapped second line starts under the
  // item's first character instead of under its marker.
  const body = (
    <Text selectable style={item.checked === true ? styles.itemTextDone : styles.itemText}>
      {renderInline(item.spans, styles, key)}
    </Text>
  );

  if (item.checked !== undefined) {
    return (
      <View key={key} style={[styles.listRow, indentStyle]}>
        <View style={styles.checkboxCell}>
          <Glyph
            name={item.checked ? "CheckCircle" : "Circle"}
            size={metrics.glyphSize}
            color={item.checked ? tokens.success : tokens.foregroundSubtle}
          />
        </View>
        {body}
      </View>
    );
  }

  if (item.ordered) {
    return (
      <View key={key} style={[styles.listRow, indentStyle]}>
        <Text
          numberOfLines={1}
          style={[styles.markerOrdered, { width: numberWidth }]}
        >{`${item.index}.`}</Text>
        {body}
      </View>
    );
  }

  return (
    <View key={key} style={[styles.listRow, indentStyle]}>
      <Text numberOfLines={1} style={styles.markerBullet}>
        {BULLETS[depth % BULLETS.length] ?? BULLETS[0]}
      </Text>
      {body}
    </View>
  );
}

/**
 * A table keeps its own columns and scrolls sideways when the widest row beats
 * the card: clipping would hide the cell that carries the answer.
 */
function renderTable(block: MdTableBlock, key: string, context: RenderContext): React.ReactNode {
  const { styles, metrics } = context;
  const widths = columnWidths(block, metrics);

  return (
    <ScrollView
      key={key}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.tableScroll}
      contentContainerStyle={styles.tableContent}
    >
      <View>
        <View style={styles.tableHeaderRow}>
          {block.header.map((cell, column) => {
            const cellKey = `${key}h${column}`;
            return (
              <Text
                key={cellKey}
                selectable
                style={[
                  styles.tableHeaderCell,
                  styles[ALIGN_KEYS[block.align[column] ?? "left"]],
                  { width: widths[column] ?? metrics.columnMin },
                ]}
              >
                {renderInline(cell, styles, cellKey)}
              </Text>
            );
          })}
        </View>
        {block.rows.map((row, rowIndex) => (
          <View key={`${key}r${rowIndex}`} style={styles.tableRow}>
            {row.map((cell, column) => {
              const cellKey = `${key}r${rowIndex}c${column}`;
              return (
                <Text
                  key={cellKey}
                  selectable
                  style={[
                    styles.tableCell,
                    styles[ALIGN_KEYS[block.align[column] ?? "left"]],
                    { width: widths[column] ?? metrics.columnMin },
                  ]}
                >
                  {renderInline(cell, styles, cellKey)}
                </Text>
              );
            })}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

/**
 * Shows a path in the file manager. Absent where the host cannot reveal one,
 * which leaves every inline code span as plain text.
 */
export const RevealPathContext = createContext<((path: string, kind: PathKind) => void) | null>(
  null,
);

/**
 * Inline code. When it reads as a file or folder path and a reveal is available,
 * pressing it shows the file, or opens the folder; the chip gains an icon and the
 * link hover. Only a reveal: nothing is run, and a path that does not exist does
 * nothing.
 */
function CodeSpan({ text, style, prefix = "", suppressColors = false }: { text: string; style: TextStyle; prefix?: string; suppressColors?: boolean }) {
  const reveal = useContext(RevealPathContext);
  const { pathOpens } = useEnhancerPreferences();
  const sandbox = sandboxFilePath(text);
  const target = sandbox ?? text;
  const kind = reveal ? (sandbox !== null ? (/[\\/]$/.test(sandbox) ? "folder" : "file") : pathKind(text)) : null;
  if (!reveal || !kind) {
    return (
      <Text selectable style={style}>
        {suppressColors ? text : <ColorText text={text} prefix={prefix} />}
      </Text>
    );
  }
  return (
    <Text
      selectable
      accessibilityRole="link"
      onPress={() => reveal(target, kind)}
      {...webLinkKeys}
      style={style}
      {...pathLinkProps(kind, pathOpens === "panel" && !isArchivePath(target))}
    >
      {text}
    </Text>
  );
}

function touchClient() {
  return Platform.OS !== "web" || (typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches);
}

/** Hover warnings have no equivalent on touch screens. Confirm before following a disguised link. */
function followLink(href: string, label: string) {
  if (!touchClient() || !labelMisleads(label, href)) return openLink(href);
  const title = "The link points to a different site";
  const detail = label + " → " + href;
  if (Platform.OS === "web") {
    if (window.confirm(title + "\n\n" + detail)) openLink(href);
    return;
  }
  Alert.alert(title, detail, [
    { text: "Cancel", style: "cancel" },
    { text: "Open", onPress: () => openLink(href) },
  ], { cancelable: true });
}

function Marker({ marker, styles, tokens }: {
  marker: CodexMarker;
  styles: MarkdownStyles;
  tokens?: ExtendedThemeTokens;
}) {
  const reveal = useContext(RevealPathContext);
  const { pathOpens } = useEnhancerPreferences();
  const { target, title, body } = marker;
  const onPress = target?.kind === "web" ? () => followLink(target.href, title)
    : target && reveal ? () => reveal(target.href, target.kind) : undefined;
  if (tokens) return (
    <MarkerCard marker={marker} tokens={tokens} paragraph={styles.paragraph} onPress={onPress} />
  );

  const props = !target || !onPress ? {} : target.kind === "web"
    ? Platform.OS === "web" ? linkProps(target.href, title) : {}
    : pathLinkProps(target.kind, pathOpens === "panel" && !isArchivePath(target.href), target.href);
  return (
    <Text selectable>
      <Text
        selectable
        accessibilityRole={onPress ? "link" : undefined}
        accessibilityLabel={target ? title + " · " + target.href : undefined}
        onPress={onPress}
        style={[styles.reference, onPress && styles.link]}
        {...(onPress && webLinkKeys)}
        {...props}
      >{title}</Text>
      {body ? " — " + body : null}
    </Text>
  );
}

function renderInline(
  spans: MdInline[],
  styles: MarkdownStyles,
  keyPrefix: string,
  prefix = "",
  suppressColors = false,
): React.ReactNode[] {
  let preceding = prefix;
  return spans.map((span, index) => {
    const key = `${keyPrefix}i${index}`;
    const before = preceding;
    preceding += inlineText([span]);
    switch (span.kind) {
      case "marker":
        return <Marker key={key} marker={span} styles={styles} />;
      case "text":
        return suppressColors ? span.text : <ColorText key={key} text={span.text} prefix={before} />;
      case "codeSpan":
        return <CodeSpan key={key} text={span.text} style={styles.codeSpan} prefix={before} suppressColors={suppressColors} />;
      case "strong":
        return (
          <Text key={key} selectable style={styles.strong}>
            {renderInline(span.spans, styles, key, before, suppressColors)}
          </Text>
        );
      case "emphasis":
        return (
          <Text key={key} selectable style={styles.emphasis}>
            {renderInline(span.spans, styles, key, before, suppressColors)}
          </Text>
        );
      case "strike":
        return (
          <Text key={key} selectable style={styles.strike}>
            {renderInline(span.spans, styles, key, before, suppressColors)}
          </Text>
        );
      case "mark":
        if (!styles.mark) return ["==", ...renderInline(span.spans, styles, key, before, suppressColors), "=="];
        return (
          <Text key={key} selectable style={styles.mark}>
            {renderInline(span.spans, styles, key, before, suppressColors)}
          </Text>
        );
      case "link":
        return <MarkdownLink key={key} href={span.href} spans={span.spans} styles={styles} />;
    }
  });
}

/**
 * Set where the text is a file on disk (the side panel): a link to another file
 * beside it is handed here, with the path as the link wrote it, and the panel
 * shows that file. Absent in a reply, where such a link does nothing.
 */
export const FileLinkContext = createContext<((href: string) => void) | null>(null);

function MarkdownLink({
  href,
  spans,
  styles,
}: {
  href: string;
  spans: MdInline[];
  styles: MarkdownStyles;
}) {
  const openFile = useContext(FileLinkContext);
  const link = openFile ? parseFileLink(href) : null;
  const reveal = useContext(RevealPathContext);
  const { pathOpens } = useEnhancerPreferences();
  const sandbox = sandboxFilePath(href);
  let path = sandbox ?? href;
  if (sandbox === null) { try { path = decodeURIComponent(path); } catch { /* Keep malformed escapes literal. */ } }
  // Markdown absolute Windows targets can carry a leading slash.
  path = path.replace(/^\/([a-zA-Z]:[\\/])/, "$1");
  const kind = reveal ? (sandbox !== null ? (/[\\/]$/.test(sandbox) ? "folder" : "file") : pathKind(path)) : null;
  // `onPress` on a Text, not a Pressable wrapper: a link sits mid
  // sentence, and a View there would break the line box and drop the
  // text out of the paragraph's selection range.
  return (
    <Text
      selectable
      accessibilityRole="link"
      // No `href`: React Native Web would render a real anchor and the
      // click would navigate the app window itself. The press handler
      // routes through the host's opener instead.
      onPress={() => (link !== null ? openFile?.(href) : kind ? reveal?.(path, kind) : followLink(href, inlineText(spans)))}
      accessibilityHint={kind || link !== null ? undefined : href}
      style={styles.link}
      {...webLinkKeys}
      {...(link !== null
        ? // A link to a place in the same file has no file to name, so no icon.
          link.path === null
          ? plainLinkProps()
          : pathLinkProps("file", true)
        : kind
          ? pathLinkProps(kind, pathOpens === "panel" && !isArchivePath(path))
          : Platform.OS === "web"
          ? linkProps(href, inlineText(spans))
          : null)}
    >
      {renderInline(spans, styles, "l", "", /^https?:\/\/(?:www\.)?github\.com\//i.test(href))}
    </Text>
  );
}

/**
 * Numbers share one right edge, so `9.` and `10.` line up. The column holds the
 * whole marker — digits, dot and gutter — because a column sized to the digits
 * alone wraps the dot under the number and splits the item across two rows.
 */
function orderedColumnWidth(items: MdListItem[], metrics: VariantMetrics): number {
  let longest = 2;
  for (const item of items) {
    if (!item.ordered) continue;
    const length = `${item.index}.`.length;
    if (length > longest) longest = length;
  }
  // Tabular digits are wider than an average letter in the UI face.
  const marker = Math.ceil(longest * metrics.bodySize * CHAR_RATIO_MONO) + 2;
  return Math.max(metrics.markerWidth, marker + MARKER_GAP);
}

/**
 * A chip is wider than the text it holds: the code face is wider than the UI
 * face and the chip carries padding of its own. Walking the runs keeps a cell
 * of inline code from being measured as though it were prose.
 */
function inlineWidth(spans: MdInline[], size: number, ratio: number): number {
  let width = 0;
  for (const span of spans) {
    switch (span.kind) {
      case "marker":
        width += (markerText(span).length * ratio + 1.6) * size;
        break;
      case "text":
        width += span.text.length * size * ratio;
        break;
      case "codeSpan":
        width += span.text.length * size * CHAR_RATIO_MONO + CODE_CHIP_PADDING * 2;
        break;
      default:
        width += inlineWidth(span.spans, size, ratio);
        break;
    }
  }
  return width;
}

function columnWidths(block: MdTableBlock, metrics: VariantMetrics): number[] {
  const ratio = metrics.mono ? CHAR_RATIO_MONO : CHAR_RATIO_UI;
  const cellSize = metrics.bodySize - 1;
  const widths: number[] = [];

  for (let column = 0; column < block.header.length; column++) {
    // The header is bold, which the average advance does not cover, so it is
    // measured a shade wider than a body cell of the same length.
    let longest = inlineWidth(block.header[column] ?? [], cellSize, ratio) * 1.06;
    for (const row of block.rows) {
      const cell = row[column];
      if (cell === undefined) continue;
      const width = inlineWidth(cell, cellSize, ratio);
      if (width > longest) longest = width;
    }
    // Leave one extra glyph for proportional fonts so a wider letter does
    // not push the last character of a short label onto a line of its own.
    const slack = metrics.mono ? 2 : cellSize * CHAR_RATIO_UI + 2;
    const estimate = Math.ceil(longest + slack) + TABLE_CELL_PADDING * 2;
    widths.push(Math.min(metrics.columnMax, Math.max(metrics.columnMin, estimate)));
  }

  return widths;
}

function buildStyles(
  tokens: ExtendedThemeTokens,
  variant: MarkdownVariant,
  metrics: VariantMetrics,
): MarkdownStyles {
  const bodyFont = metrics.mono ? tokens.fontMono : tokens.fontUi;
  const [size1, size2, size3, size4] = metrics.headingSizes;
  // The terminal variant's headings sit within a point of body size, so the
  // accent on h1 and the hash run carry the hierarchy that size cannot.
  const topColor = variant === "terminal" ? tokens.accent : tokens.foreground;

  return StyleSheet.create({
    root: {
      ...selectableSurface,
      width: "100%",
      gap: metrics.blockGap,
    },
    headingBlock: {
      marginTop: metrics.headingGap,
      gap: 4,
    },
    headingBlockFirst: {
      gap: 4,
    },
    h1: {
      fontFamily: bodyFont,
      fontSize: size1,
      lineHeight: size1 * 1.28 * tokens.replySpacing,
      fontWeight: "700",
      letterSpacing: -0.3,
      color: topColor,
    },
    h2: {
      fontFamily: bodyFont,
      fontSize: size2,
      lineHeight: size2 * 1.3 * tokens.replySpacing,
      fontWeight: "700",
      letterSpacing: -0.15,
      color: tokens.foreground,
    },
    h3: {
      fontFamily: bodyFont,
      fontSize: size3,
      lineHeight: size3 * 1.35 * tokens.replySpacing,
      fontWeight: "600",
      color: tokens.foreground,
    },
    h4: {
      fontFamily: bodyFont,
      fontSize: size4,
      lineHeight: size4 * 1.4 * tokens.replySpacing,
      fontWeight: "600",
      letterSpacing: 0.4,
      textTransform: "uppercase",
      color: tokens.foregroundMuted,
    },
    headingHash: {
      color: tokens.accent,
      fontWeight: "400",
      ...unselectable,
    },
    headingRule: {
      height: 1,
      backgroundColor: tokens.borderSubtle,
    },
    paragraph: {
      ...BREAK_ANYWHERE,
      fontFamily: bodyFont,
      fontSize: metrics.bodySize,
      lineHeight: metrics.bodyLineHeight,
      color: tokens.foreground,
    },
    plain: {
      ...BREAK_ANYWHERE,
      fontFamily: tokens.fontMono,
      fontSize: metrics.bodySize - 0.5,
      lineHeight: metrics.bodyLineHeight,
      color: tokens.foregroundMuted,
    },
    listBlock: {
      gap: metrics.itemGap,
    },
    listRow: {
      flexDirection: "row",
      alignItems: "flex-start",
    },
    indent0: { marginLeft: 0 },
    indent1: { marginLeft: metrics.indentStep },
    indent2: { marginLeft: metrics.indentStep * 2 },
    indent3: { marginLeft: metrics.indentStep * 3 },
    markerBullet: {
      width: metrics.markerWidth,
      flexShrink: 0,
      textAlign: "center",
      paddingRight: metrics.markerWidth - metrics.glyphSize,
      fontFamily: bodyFont,
      fontSize: metrics.bodySize,
      lineHeight: metrics.bodyLineHeight,
      color: tokens.foregroundMuted,
      ...unselectable,
    },
    markerOrdered: {
      flexShrink: 0,
      fontFamily: bodyFont,
      fontSize: metrics.bodySize,
      lineHeight: metrics.bodyLineHeight,
      textAlign: "right",
      paddingRight: MARKER_GAP,
      color: tokens.foregroundMuted,
      fontVariant: ["tabular-nums"],
      ...unselectable,
    },
    checkboxCell: {
      width: metrics.markerWidth,
      flexShrink: 0,
      // Share the bullet's column and align with the first line after wrapping.
      height: metrics.bodyLineHeight,
      justifyContent: "center",
      ...unselectable,
    },
    itemText: {
      ...BREAK_ANYWHERE,
      flex: 1,
      minWidth: 0,
      fontFamily: bodyFont,
      fontSize: metrics.bodySize,
      lineHeight: metrics.bodyLineHeight,
      color: tokens.foreground,
    },
    itemTextDone: {
      ...BREAK_ANYWHERE,
      flex: 1,
      minWidth: 0,
      fontFamily: bodyFont,
      fontSize: metrics.bodySize,
      lineHeight: metrics.bodyLineHeight,
      color: tokens.foregroundMuted,
      textDecorationLine: "line-through",
    },
    quote: {
      borderLeftWidth: 2,
      borderLeftColor: withAlpha(tokens.foregroundMuted, 0.5),
      paddingLeft: 10,
      gap: metrics.blockGap / 2,
    },
    quoteText: {
      ...BREAK_ANYWHERE,
      fontFamily: bodyFont,
      fontSize: metrics.bodySize,
      lineHeight: metrics.bodyLineHeight,
      fontStyle: "italic",
      color: tokens.foregroundMuted,
    },
    codeBlock: {
      minWidth: 0,
    },
    rule: {
      height: 1,
      backgroundColor: tokens.border,
      marginVertical: 2,
    },
    tableScroll: {
      alignSelf: "stretch",
    },
    tableContent: {
      paddingRight: 6,
    },
    tableHeaderRow: {
      flexDirection: "row",
      gap: metrics.tableGap,
      paddingBottom: 5,
      marginBottom: 4,
      borderBottomWidth: 1,
      borderBottomColor: tokens.border,
    },
    tableRow: {
      flexDirection: "row",
      gap: metrics.tableGap,
      paddingVertical: 2,
    },
    tableHeaderCell: {
      ...BREAK_ANYWHERE,
      fontFamily: bodyFont,
      fontSize: metrics.bodySize - 1,
      lineHeight: metrics.bodyLineHeight - 2,
      paddingHorizontal: TABLE_CELL_PADDING,
      fontWeight: "600",
      color: tokens.foreground,
    },
    tableCell: {
      ...BREAK_ANYWHERE,
      fontFamily: bodyFont,
      fontSize: metrics.bodySize - 1,
      lineHeight: metrics.bodyLineHeight - 2,
      paddingHorizontal: TABLE_CELL_PADDING,
      color: tokens.foreground,
    },
    cellLeft: { textAlign: "left" },
    cellCenter: { textAlign: "center" },
    cellRight: { textAlign: "right" },
    strong: {
      fontWeight: "700",
      color: tokens.strong,
    },
    emphasis: {
      fontStyle: "italic",
    },
    strike: {
      textDecorationLine: "line-through",
      color: tokens.foregroundMuted,
    },
    mark: {
      // A highlighter wash, not the accent: a mark is the author's emphasis,
      // and the accent already means "action".
      backgroundColor: tokens.markBackground,
      borderRadius: radius.chip,
      color: tokens.foreground,
    },
    reference: {
      backgroundColor: tokens.surface2,
      borderRadius: radius.chip,
      fontWeight: "500",
      paddingHorizontal: CODE_CHIP_PADDING,
    },
    codeSpan: {
      fontFamily: tokens.fontMono,
      fontSize: metrics.bodySize - 1,
      // A neutral tint, not the accent: inline code is not a link and must not
      // borrow the one colour that means "action" everywhere else in the card.
      backgroundColor: withAlpha(tokens.foreground, tokens.isDark ? 0.12 : 0.07),
      borderRadius: radius.chip,
      paddingHorizontal: CODE_CHIP_PADDING,
      color: tokens.foreground,
    },
    link: {
      color: tokens.accent,
      // On web the stylesheet underlines on hover and shows the address; a
      // touch screen has no hover, so it keeps the permanent underline.
      textDecorationLine: Platform.OS === "web" ? "none" : "underline",
    },
  });
}
