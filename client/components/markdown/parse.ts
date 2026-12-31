/**
 * Markdown, small enough to own. The plugin sandbox admits `react`,
 * `react-native`, `zod` and `@getpaseo/plugin*` only, so a markdown library is
 * not available at any price: this module turns the subset an assistant
 * actually writes into a block tree the renderer walks.
 *
 * Two rules govern every branch below. A malformed document must not throw,
 * and it must not lose a character: anything the grammar does not recognise
 * survives as text, and a construct that starts but never finishes degrades to
 * a `plain` block holding its own source verbatim.
 *
 * Pure module: no React or host dependencies.
 */

import { codexSectionHeader, markerText, memoryReference, readCodexMarker, type CodexMarker } from "./codex-marker";

export type MdInline =
  | CodexMarker
  | { kind: "text"; text: string }
  | { kind: "codeSpan"; text: string }
  | { kind: "strong"; spans: MdInline[] }
  | { kind: "emphasis"; spans: MdInline[] }
  | { kind: "strike"; spans: MdInline[] }
  | { kind: "mark"; spans: MdInline[] }
  | { kind: "link"; href: string; spans: MdInline[] };

/** One table cell, already reduced to inline runs. */
export type MdCell = MdInline[];

export type MdAlign = "left" | "center" | "right";

/** Deeper hashes clamp to 4: a chat bubble has no room for six tiers. */
export type MdHeadingLevel = 1 | 2 | 3 | 4;

export interface MdListItem {
  spans: MdInline[];
  /** 0 for a top-level item, one step per indent level the author opened. */
  depth: number;
  /** Per item, not per list: `1.` nested under `-` keeps its own kind. */
  ordered: boolean;
  /** The number the author typed, so a list starting at `3.` still says 3. */
  index: number;
  /** Set only by `- [ ]` / `- [x]`; an ordinary bullet leaves it undefined. */
  checked?: boolean;
}

export type MdBlock =
  | { kind: "heading"; level: MdHeadingLevel; spans: MdInline[] }
  | { kind: "paragraph"; spans: MdInline[] }
  | { kind: "list"; ordered: boolean; items: MdListItem[] }
  | { kind: "quote"; paragraphs: MdInline[][] }
  | { kind: "code"; code: string; language: string }
  | { kind: "rule" }
  | { kind: "table"; header: MdCell[]; rows: MdCell[][]; align: MdAlign[] }
  /** A paragraph holding only `![alt](src)`. An image mid-sentence stays a link. */
  | { kind: "image"; src: string; alt: string }
  /** The degraded case: source that opened a construct it never closed. */
  | { kind: "plain"; text: string };

const FENCE_RE = /^ {0,3}(`{3,}|~{3,})[ \t]*(\S*)/;
const HEADING_RE = /^ {0,3}(#{1,6})[ \t]+(.*)$/;
// Three or more of one marker, nothing else. Checked before the bullet rule,
// which `- - -` would otherwise claim as a list item.
const RULE_RE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE_RE = /^ {0,3}>[ \t]?(.*)$/;
const BULLET_RE = /^([ \t]*)([-*+])[ \t]+(.*)$/;
const ORDERED_RE = /^([ \t]*)(\d{1,9})[.)][ \t]+(.*)$/;
const TASK_RE = /^\[([ xX])\][ \t]*(.*)$/;
const DELIMITER_CELL_RE = /^:?-+:?$/;
const WORD_RE = /[\w\u00c0-\uffff]/;
const TRAILING_SPACE_RE = /[ \t]+$/;
// ASCII punctuation is exactly what a backslash may escape in markdown.
const ESCAPABLE_RE = /[!-\/:-@\[-`{-~]/;
// Sticky, so a candidate is tested in place instead of slicing the line.
const URL_RE = /(?:https?:\/\/|www\.)[^\s<>()[\]【\ue200]+/y;
const IMAGE_RE = /!\[([^\]]*)\]\(([^)]*)\)/g;
const IMAGE_PARAGRAPH_RE = /^(?:\s*!\[[^\]]*\]\([^)]*\))+\s*$/;
const MEMORY_START = /^\s*(?:<oai-mem-citation>|\[oai-mem-citation\])/;

/** Emphasis inside emphasis is rare and cheap to bound; deeper text stays flat. */
const MAX_INLINE_DEPTH = 4;

/** Two spaces, or a trailing backslash, are the author asking for a new line. */
const HARD_BREAK_RE = /(?: {2,}|\\)$/;

/**
 * `starts`, when given, receives the line (counted from 0) each block opened on,
 * one entry per block, so a position in the source can be matched to the block
 * that draws it.
 */
export function parseMarkdown(text: string, starts?: number[]): MdBlock[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: MdBlock[] = [];
  parseBlocks(lines, blocks, starts, 0);
  return blocks;
}

export interface MarkdownSnapshot {
  text: string;
  blocks: MdBlock[];
  starts: number[];
  /** Source lines consumed as closing delimiters, excluded from native prose. */
  sectionEnds: number[];
  resume: { offset: number; line: number; block: number };
}

/**
 * Keep just the last snapshot for one reply. Only append-only updates can
 * reuse earlier blocks. An edit, a rewind or a different reply starts afresh.
 */
export function parseMarkdownStream(text: string, previous?: MarkdownSnapshot): MarkdownSnapshot {
  if (previous?.text === text) return previous;
  const prefix = previous && text.startsWith(previous.text) ? previous : undefined;
  const { offset: start, line, block } = prefix?.resume ?? { offset: 0, line: 0, block: 0 };
  // The next chunk can complete a CRLF at a committed fence boundary.
  const offset = text[start - 1] === "\r" && text[start] === "\n" ? start + 1 : start;
  const blocks = prefix ? prefix.blocks.slice(0, block) : [];
  const starts = prefix ? prefix.starts.slice(0, block) : [];
  const sectionEnds = prefix ? prefix.sectionEnds.filter(end => end < line) : [];
  const lines = text.slice(offset).replace(/\r\n?/g, "\n").split("\n");
  const next = parseBlocks(lines, blocks, starts, line, sectionEnds);

  // Offsets index the original text, including CRLF pairs split across updates.
  let nextOffset = offset;
  for (let i = 0; i < next.index; i++) {
    nextOffset += lines[i]!.length;
    nextOffset += text.startsWith("\r\n", nextOffset) ? 2 : 1;
  }
  return { text, blocks, starts, sectionEnds, resume: { offset: nextOffset, line: line + next.index, block: next.block } };
}

function parseBlocks(
  lines: string[], blocks: MdBlock[], starts: number[] | undefined, firstLine: number,
  sectionEnds?: number[], inSection = false,
) {
  let index = 0;
  let opened = firstLine;
  let resumeIndex = 0;
  let resumeBlock = blocks.length;

  while (index < lines.length) {
    // Whatever the previous pass added opened on the line that pass began with.
    while (starts && starts.length < blocks.length) starts.push(opened);
    const line = lines[index] ?? "";
    if (line.trim() === "") {
      index++;
      continue;
    }
    // The last line can still change, and a table delimiter can reclassify
    // the line before it. Revisit the block immediately before both. Record
    // parser passes because one pass may emit zero items or several images.
    if (index < lines.length - 2) {
      resumeIndex = index;
      resumeBlock = blocks.length;
    }
    opened = firstLine + index;

    const fence = FENCE_RE.exec(line);
    if (fence !== null) {
      index = readFence(lines, index, fence, blocks);
      // A closing fence followed by a newline is final. A long source
      // listing need not be scanned again while the next paragraph streams.
      if (index < lines.length) {
        resumeIndex = index;
        resumeBlock = blocks.length;
      }
      continue;
    }

    const section = !inSection && codexSectionHeader(line);
    if (section) {
      // Keep the entire section in the streaming tail until the closing line
      // arrives. Its body uses normal Markdown, including literal code fences.
      const end = sectionEnd(lines, index + 1);
      if (end === -1) {
        blocks.push({ kind: "plain", text: lines.slice(index).join("\n") });
        break;
      }
      blocks.push({ kind: "paragraph", spans: [section] });
      starts?.push(opened);
      parseBlocks(lines.slice(index + 1, end), blocks, starts, opened + 1, sectionEnds, true);
      sectionEnds?.push(firstLine + end);
      index = end + 1;
      continue;
    }

    const heading = HEADING_RE.exec(line);
    if (heading !== null) {
      const hashes = (heading[1] ?? "#").length;
      const level = (hashes > 4 ? 4 : hashes) as MdHeadingLevel;
      const title = (heading[2] ?? "").replace(TRAILING_SPACE_RE, "");
      blocks.push({ kind: "heading", level, spans: parseInline(title) });
      index++;
      continue;
    }

    if (RULE_RE.test(line)) {
      blocks.push({ kind: "rule" });
      index++;
      continue;
    }

    if (QUOTE_RE.test(line)) {
      index = readQuote(lines, index, blocks);
      continue;
    }

    if (BULLET_RE.test(line) || ORDERED_RE.test(line)) {
      index = readList(lines, index, blocks);
      continue;
    }

    if (isTableStart(lines, index)) {
      index = readTable(lines, index, blocks);
      continue;
    }

    index = readParagraph(lines, index, blocks);
  }

  while (starts && starts.length < blocks.length) starts.push(opened);
  return { index: resumeIndex, block: resumeBlock };
}

/** True when the line at `index` opens a block, so a paragraph must stop short of it. */
function startsBlock(lines: string[], index: number): boolean {
  const line = lines[index] ?? "";
  if (line.trim() === "") return true;
  if (FENCE_RE.test(line)) return true;
  if (HEADING_RE.test(line)) return true;
  if (RULE_RE.test(line)) return true;
  if (QUOTE_RE.test(line)) return true;
  if (BULLET_RE.test(line)) return true;
  if (ORDERED_RE.test(line)) return true;
  if (codexSectionHeader(line) || MEMORY_START.test(line)) return true;
  return isTableStart(lines, index);
}

function sectionEnd(lines: string[], start: number): number {
  for (let i = start; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trim() === ":::") return i;
    const fence = FENCE_RE.exec(line);
    if (fence) i = readFence(lines, i, fence, []) - 1;
  }
  return -1;
}

/**
 * A fence owns every line up to its closing run of the same character. An
 * unterminated fence is the normal shape of a streaming answer's tail, and it
 * degrades to `plain` carrying its own source — including the opening fence, so
 * nothing the author typed disappears while the rest of the block arrives.
 */
function readFence(lines: string[], start: number, match: RegExpExecArray, out: MdBlock[]): number {
  const marker = match[1] ?? "```";
  const language = (match[2] ?? "").trim();
  const closeRe = marker.startsWith("~") ? /^~+[ \t]*$/ : /^`+[ \t]*$/;
  const body: string[] = [];
  let index = start + 1;
  let closed = false;

  while (index < lines.length) {
    const line = lines[index] ?? "";
    const trimmed = line.trim();
    if (trimmed.length >= marker.length && closeRe.test(trimmed)) {
      closed = true;
      index++;
      break;
    }
    body.push(line);
    index++;
  }

  if (!closed) {
    out.push({ kind: "plain", text: [lines[start] ?? "", ...body].join("\n") });
    return lines.length;
  }

  out.push({ kind: "code", code: body.join("\n"), language });
  return index;
}

/**
 * Consecutive `>` lines only. A lazy continuation — prose under a quote with no
 * marker of its own — reads as the next paragraph instead, which is what an
 * assistant that forgot the marker actually meant.
 */
function readQuote(lines: string[], start: number, out: MdBlock[]): number {
  const collected: string[] = [];
  let index = start;

  while (index < lines.length) {
    const match = QUOTE_RE.exec(lines[index] ?? "");
    if (match === null) break;
    // Nesting flattens: `>> deeper` joins the one level this renderer draws.
    let content = match[1] ?? "";
    let inner = QUOTE_RE.exec(content);
    while (inner !== null) {
      content = inner[1] ?? "";
      inner = QUOTE_RE.exec(content);
    }
    collected.push(content);
    index++;
  }

  const paragraphs: MdInline[][] = [];
  let run: string[] = [];
  for (const line of collected) {
    if (line.trim() === "") {
      if (run.length > 0) paragraphs.push(parseInline(joinSoft(run)));
      run = [];
      continue;
    }
    run.push(line);
  }
  if (run.length > 0) paragraphs.push(parseInline(joinSoft(run)));

  out.push({ kind: "quote", paragraphs });
  return index === start ? start + 1 : index;
}

interface RawItem {
  text: string;
  depth: number;
  ordered: boolean;
  index: number;
  checked?: boolean;
}

/**
 * One list block per run of markers. A top-level marker that switches kind —
 * bullet to number, or plain bullet to checkbox — starts a new block, because
 * those are three different things on screen even when no blank line separates
 * them.
 */
function readList(lines: string[], start: number, out: MdBlock[]): number {
  const items: RawItem[] = [];
  // Each entry is the indent column of one open level, so nesting follows what
  // the author actually typed instead of assuming two spaces per level.
  const indents: number[] = [];
  let index = start;
  let blankSeen = false;
  let blockOrdered: boolean | null = null;
  let blockTask: boolean | null = null;

  while (index < lines.length) {
    const raw = lines[index] ?? "";

    if (raw.trim() === "") {
      blankSeen = true;
      index++;
      continue;
    }

    // A rule, a heading or a fence ends the list rather than being swallowed as
    // item text: losing a code block inside a bullet is worse than ending early.
    if (RULE_RE.test(raw) || HEADING_RE.test(raw) || FENCE_RE.test(raw) ||
        codexSectionHeader(raw) || MEMORY_START.test(raw)) break;

    const bullet = BULLET_RE.exec(raw);
    const ordered = bullet === null ? ORDERED_RE.exec(raw) : null;
    const marker = bullet ?? ordered;

    if (marker !== null) {
      const depth = depthFor(indents, indentWidth(marker[1] ?? ""));
      const body = marker[3] ?? "";
      const task = bullet === null ? null : TASK_RE.exec(body);
      const isOrdered = bullet === null;
      const isTask = task !== null;

      if (depth === 0) {
        if (blockOrdered !== null && (blockOrdered !== isOrdered || blockTask !== isTask)) break;
        blockOrdered = isOrdered;
        blockTask = isTask;
      } else if (blockOrdered === null) {
        blockOrdered = isOrdered;
        blockTask = isTask;
      }

      const item: RawItem = {
        text: task === null ? body : (task[2] ?? ""),
        depth,
        ordered: isOrdered,
        index: isOrdered ? Number(marker[2] ?? "1") : items.length + 1,
      };
      if (task !== null) item.checked = (task[1] ?? " ").toLowerCase() === "x";
      items.push(item);
      blankSeen = false;
      index++;
      continue;
    }

    const previous = items[items.length - 1];
    if (previous === undefined) break;
    // After a blank line only indented prose still belongs to the item; flush
    // left text is the paragraph that follows the list.
    if (blankSeen && indentWidth(raw) < 2) break;
    if (blankSeen && startsBlock(lines, index)) break;
    previous.text = `${previous.text} ${raw.trim()}`;
    blankSeen = false;
    index++;
  }

  if (items.length === 0) return start + 1;

  // A marker with no body is not a row. `- ` is legal markdown, and a bare
  // marker is the ordinary tail of a streaming answer, so dropping it keeps a
  // stray bullet out of the card instead of drawing a marker beside nothing.
  const parsed: MdListItem[] = [];
  for (const item of items) {
    const spans = parseInline(item.text.trim());
    if (spans.length === 0) continue;
    const entry: MdListItem = {
      spans,
      depth: item.depth,
      ordered: item.ordered,
      index: item.index,
    };
    if (item.checked !== undefined) entry.checked = item.checked;
    parsed.push(entry);
  }
  if (parsed.length === 0) return index;

  out.push({ kind: "list", ordered: blockOrdered ?? false, items: parsed });
  return index;
}

/** Resolves an indent column against the open levels, opening one when it grows. */
function depthFor(indents: number[], indent: number): number {
  while (indents.length > 1) {
    const top = indents[indents.length - 1] ?? 0;
    if (indent >= top) break;
    indents.pop();
  }
  const top = indents[indents.length - 1];
  if (top === undefined) {
    indents.push(indent);
    return 0;
  }
  // Two columns is the smallest deliberate nest; one is a stray space.
  if (indent >= top + 2) {
    indents.push(indent);
    return indents.length - 1;
  }
  return indents.length - 1;
}

function indentWidth(prefix: string): number {
  let width = 0;
  for (let i = 0; i < prefix.length; i++) {
    const ch = prefix[i];
    if (ch === "\t") width += 4;
    else if (ch === " ") width += 1;
    else break;
  }
  return width;
}

/**
 * A table needs a pipe in both the header and the delimiter. Requiring the
 * delimiter's pipe keeps prose that happens to contain a `|` above a `---` rule
 * from being read as a one-column table.
 */
function isTableStart(lines: string[], index: number): boolean {
  const header = lines[index] ?? "";
  if (!header.includes("|")) return false;
  const delimiter = lines[index + 1];
  if (delimiter === undefined || !delimiter.includes("|")) return false;
  return parseDelimiter(delimiter) !== null;
}

function readTable(lines: string[], start: number, out: MdBlock[]): number {
  let end = start;
  while (end < lines.length) {
    const line = lines[end] ?? "";
    if (line.trim() === "" || !line.includes("|")) break;
    end++;
  }

  const headerCells = splitCells(lines[start] ?? "");
  const align = parseDelimiter(lines[start + 1] ?? "");
  // A header and a delimiter that disagree on width is not a table anyone can
  // read; the run keeps its pipes as plain text instead of being reshaped.
  if (align === null || headerCells.length === 0 || align.length !== headerCells.length) {
    out.push({ kind: "plain", text: lines.slice(start, end).join("\n") });
    return end === start ? start + 1 : end;
  }

  const width = headerCells.length;
  const rows: MdCell[][] = [];
  for (let index = start + 2; index < end; index++) {
    const cells = splitCells(lines[index] ?? "");
    const row: MdCell[] = [];
    for (let column = 0; column < width; column++) {
      row.push(parseInline((cells[column] ?? "").trim()));
    }
    // A row wider than its header keeps the overflow in the last column: a
    // half-written streaming row must not delete text it already carries.
    if (cells.length > width) {
      const last = row[width - 1];
      const overflow = cells.slice(width).join(" ").trim();
      if (last !== undefined && overflow !== "") {
        last.push({ kind: "text", text: ` ${overflow}` });
      }
    }
    rows.push(row);
  }

  out.push({
    kind: "table",
    header: headerCells.map((cell) => parseInline(cell.trim())),
    rows,
    align,
  });
  return end;
}

function parseDelimiter(line: string): MdAlign[] | null {
  const cells = splitCells(line);
  if (cells.length === 0) return null;
  const align: MdAlign[] = [];
  for (const cell of cells) {
    const text = cell.trim();
    if (!DELIMITER_CELL_RE.test(text)) return null;
    const left = text.startsWith(":");
    const right = text.endsWith(":");
    align.push(left && right ? "center" : right ? "right" : "left");
  }
  return align;
}

/** Splits on unescaped pipes. Outer pipes are optional, as they are in the wild. */
function splitCells(line: string): string[] {
  const body = line.trim();
  const cells: string[] = [];
  let buffer = "";
  let index = body.startsWith("|") ? 1 : 0;

  for (; index < body.length; index++) {
    const ch = body[index];
    if (ch === "\\" && body[index + 1] === "|") {
      buffer += "|";
      index++;
      continue;
    }
    if (ch === "|") {
      cells.push(buffer);
      buffer = "";
      continue;
    }
    buffer += ch ?? "";
  }
  if (buffer.trim() !== "" || cells.length === 0) cells.push(buffer);
  return cells;
}

function readParagraph(lines: string[], start: number, out: MdBlock[]): number {
  const collected: string[] = [];
  let index = start;
  const memory = MEMORY_START.test(lines[start] ?? "");

  while (index < lines.length) {
    if (index > start && startsBlock(lines, index)) break;
    const raw = lines[index] ?? "";
    if (raw.trim() === "") break;
    collected.push(raw);
    index++;
    if (memory && raw.trimEnd().endsWith("</oai-mem-citation>")) break;
  }

  if (collected.length === 0) return start + 1;
  if (memory) {
    const marker = memoryReference(collected.join("\n"));
    if (marker) {
      out.push({ kind: "paragraph", spans: [marker] });
      return index;
    }
  }
  const joined = joinSoft(collected);
  if (IMAGE_PARAGRAPH_RE.test(joined)) {
    for (const match of joined.matchAll(IMAGE_RE)) {
      out.push({ kind: "image", alt: match[1] ?? "", src: cleanHref(match[2] ?? "") });
    }
    return index;
  }
  out.push({ kind: "paragraph", spans: parseInline(joined) });
  return index;
}

/**
 * Markdown's soft break is a space, so hard-wrapped prose reflows to the card's
 * width instead of keeping the author's column. Only an explicit two-space or
 * backslash ending survives as a real line break.
 */
function joinSoft(lines: string[]): string {
  let out = "";
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? "";
    const hard = HARD_BREAK_RE.test(line);
    out += line.replace(TRAILING_SPACE_RE, "").replace(/\\$/, "");
    if (index < lines.length - 1) out += hard ? "\n" : " ";
  }
  return out;
}

function isWordChar(ch: string): boolean {
  return ch !== "" && WORD_RE.test(ch);
}

/**
 * Inline runs. Every marker that fails to close is written back as the literal
 * characters the author typed, so `2 * 3 * 4` and a stray `**` read as prose
 * rather than vanishing into an unfinished span.
 */
function parseInline(src: string, depth = 0, allowMarkers = true): MdInline[] {
  if (src === "") return [];
  if (depth >= MAX_INLINE_DEPTH) return [{ kind: "text", text: src }];

  const out: MdInline[] = [];
  let buffer = "";
  let index = 0;

  const flush = (): void => {
    if (buffer !== "") {
      out.push({ kind: "text", text: buffer });
      buffer = "";
    }
  };

  while (index < src.length) {
    const ch = src[index] ?? "";

    if (ch === "\\") {
      const next = src[index + 1] ?? "";
      if (ESCAPABLE_RE.test(next)) {
        buffer += next;
        index += 2;
        continue;
      }
    }

    if (ch === "`") {
      let run = 1;
      while (src[index + run] === "`") run++;
      const close = src.indexOf("`".repeat(run), index + run);
      if (close > -1) {
        flush();
        let text = src.slice(index + run, close);
        // One padding space each side is the escape for code that starts or
        // ends with a backtick; it is not part of the code.
        if (text.length > 2 && text.startsWith(" ") && text.endsWith(" ")) {
          text = text.slice(1, -1);
        }
        out.push({ kind: "codeSpan", text });
        index = close + run;
        continue;
      }
    }

    if (allowMarkers && (ch === "<" || ch === "[") &&
        (src.startsWith("<oai-mem-citation>", index) || src.startsWith("[oai-mem-citation]", index))) {
      const close = "</oai-mem-citation>";
      const end = src.indexOf(close, index);
      if (end !== -1) {
        const marker = memoryReference(src.slice(index, end + close.length));
        if (marker) {
          flush();
          out.push(marker);
          index = end + close.length;
          continue;
        }
      }
    }

    if (allowMarkers && (ch === ":" || ch === "【" || ch === "\ue200")) {
      const match = readCodexMarker(src, index);
      if (match) {
        if (match.marker) {
          flush();
          if (out[out.length - 1]?.kind === "marker") out.push({ kind: "text", text: " " });
          out.push(match.marker);
        } else {
          buffer += src.slice(index, match.end);
        }
        index = match.end;
        continue;
      }
    }

    // `***both***` is bold and italic at once. It is tested before the `**`
    // branch, which would close on the third star and leave a stray marker.
    if (ch === "*" && src[index + 1] === "*" && src[index + 2] === "*") {
      const close = src.indexOf("***", index + 3);
      if (close > index + 3) {
        flush();
        out.push({
          kind: "strong",
          spans: [{ kind: "emphasis", spans: parseInline(src.slice(index + 3, close), depth + 2, allowMarkers) }],
        });
        index = close + 3;
        continue;
      }
    }
    // `==mark==`, the highlighter convention markdown-it-mark established.
    // Both edges must touch content, so a comparison written in prose
    // ("if a == b") keeps its equals signs. The parser always reads it; the
    // renderer draws the equals signs back when highlighting is off.
    if (ch === "=" && src[index + 1] === "=") {
      const close = src.indexOf("==", index + 2);
      if (
        close > index + 2 &&
        (src[index + 2] ?? " ").trim() !== "" &&
        (src[close - 1] ?? " ").trim() !== ""
      ) {
        flush();
        out.push({ kind: "mark", spans: parseInline(src.slice(index + 2, close), depth + 1, allowMarkers) });
        index = close + 2;
        continue;
      }
    }

    if ((ch === "*" || ch === "~") && src[index + 1] === ch) {
      const close = src.indexOf(ch + ch, index + 2);
      if (close > index + 2) {
        flush();
        out.push({
          kind: ch === "*" ? "strong" : "strike",
          spans: parseInline(src.slice(index + 2, close), depth + 1, allowMarkers),
        });
        index = close + 2;
        continue;
      }
    }

    if (ch === "*" || ch === "_") {
      const close = findEmphasisClose(src, index, ch);
      if (close > index + 1) {
        flush();
        out.push({ kind: "emphasis", spans: parseInline(src.slice(index + 1, close), depth + 1, allowMarkers) });
        index = close + 1;
        continue;
      }
    }

    if (ch === "[" || (ch === "!" && src[index + 1] === "[")) {
      const open = ch === "!" ? index + 1 : index;
      const labelEnd = matchBracket(src, open, "[", "]");
      if (labelEnd > -1 && src[labelEnd + 1] === "(") {
        const hrefEnd = matchBracket(src, labelEnd + 1, "(", ")");
        if (hrefEnd > -1) {
          const href = cleanHref(src.slice(labelEnd + 2, hrefEnd));
          const label = src.slice(open + 1, labelEnd);
          flush();
          out.push({
            kind: "link",
            href,
            spans: label === "" ? [{ kind: "text", text: href }] : parseInline(label, depth + 1, false),
          });
          index = hrefEnd + 1;
          continue;
        }
      }
    }

    if ((ch === "h" || ch === "w") && !isWordChar(src[index - 1] ?? "")) {
      URL_RE.lastIndex = index;
      const match = URL_RE.exec(src);
      if (match !== null) {
        // A citation can follow a URL with no intervening space. Never append
        // its local path or other attributes to an external request.
        let raw = match[0];
        for (let at = raw.indexOf(":"); at >= 0; at = raw.indexOf(":", at + 1)) {
          if (readCodexMarker(src, index + at)) {
            raw = raw.slice(0, at);
            break;
          }
        }
        // Sentence punctuation that trails a bare URL belongs to the prose.
        const url = raw.replace(/[.,;:!?'"]+$/, "");
        if (url !== "") {
          flush();
          out.push({
            kind: "link",
            href: url.startsWith("www.") ? `https://${url}` : url,
            spans: [{ kind: "text", text: url }],
          });
          index += url.length;
          continue;
        }
      }
    }

    buffer += ch;
    index++;
  }

  flush();
  return out;
}

/**
 * A single `*` or `_` closes on the next lone marker that does not sit against
 * whitespace. `_` additionally needs word boundaries on both ends, so
 * `snake_case_name` stays one word instead of turning half of it italic.
 */
function findEmphasisClose(src: string, open: number, marker: string): number {
  if ((src[open + 1] ?? " ").trim() === "") return -1;
  if (marker === "_" && isWordChar(src[open - 1] ?? "")) return -1;

  for (let index = open + 1; index < src.length; index++) {
    const ch = src[index];
    if (ch === "\\") {
      index++;
      continue;
    }
    if (ch !== marker) continue;
    if (src[index + 1] === marker) {
      index++;
      continue;
    }
    if ((src[index - 1] ?? " ").trim() === "") continue;
    if (marker === "_" && isWordChar(src[index + 1] ?? "")) continue;
    return index;
  }
  return -1;
}

/** Index of the delimiter closing the one at `start`, or -1 when it never closes. */
function matchBracket(src: string, start: number, open: string, close: string): number {
  let depth = 0;
  for (let index = start; index < src.length; index++) {
    const ch = src[index];
    if (ch === "\\") {
      index++;
      continue;
    }
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function cleanHref(raw: string): string {
  let href = raw.trim();
  // A link title follows the target after whitespace: `(url "title")`.
  const space = href.search(/\s/);
  if (space > -1) href = href.slice(0, space);
  if (href.startsWith("<") && href.endsWith(">")) href = href.slice(1, -1);
  return href;
}

/** The text a reader sees, for measuring and for copy targets. */
export function inlineToText(spans: MdInline[]): string {
  let out = "";
  for (const span of spans) {
    if (span.kind === "text" || span.kind === "codeSpan") out += span.text;
    else if (span.kind === "marker") out += markerText(span);
    else out += inlineToText(span.spans);
  }
  return out;
}
