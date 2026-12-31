import React from "react";
import { Text } from "react-native";
import type { HighlightLine, HighlightToken } from "../../shared/highlight-rpc";
import type { IntralineRange } from "./diff-text";
import type { ExtendedThemeTokens } from "./theme-tokens";

const STATIC_KEYWORDS: Record<string, true> = {
  import: true,
  export: true,
  from: true,
  default: true,
  const: true,
  let: true,
  var: true,
  function: true,
  return: true,
  async: true,
  await: true,
  if: true,
  else: true,
  switch: true,
  case: true,
  try: true,
  catch: true,
  type: true,
  interface: true,
  class: true,
  new: true,
  extends: true,
  implements: true,
};

const PYTHON_KEYWORDS: Record<string, true> = {
  import: true,
  from: true,
  as: true,
  def: true,
  lambda: true,
  return: true,
  yield: true,
  async: true,
  await: true,
  if: true,
  elif: true,
  else: true,
  for: true,
  while: true,
  in: true,
  is: true,
  not: true,
  and: true,
  or: true,
  try: true,
  except: true,
  finally: true,
  raise: true,
  with: true,
  class: true,
  pass: true,
  global: true,
  None: true,
  True: true,
  False: true,
  self: true,
};

/** Eval runs both kernels, so the callout must colour either dialect. */
function keywordsFor(language: string): Record<string, true> {
  return language === "python" ? PYTHON_KEYWORDS : STATIC_KEYWORDS;
}

/**
 * Strings, numbers, identifiers, and punctuation. Identifiers cover keywords
 * too, so the dialect lives in the lookup table rather than this pattern.
 */
const CODE_TOKEN_RE =
  /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`|\b\d+\b|[a-zA-Z_$][a-zA-Z0-9_$]*|[^\s\w]+)/g;

/** A tag opening or closing marks the text as markup. */
const HTML_LIKE = /<\/?[a-zA-Z][\w-]*(?:\s|\/?>)/;
/** A declaration inside a block marks the text as style rules. */
const CSS_LIKE = /[a-zA-Z-]+\s*:\s*[^;{}]+;/;

export function detectEmbedded(text: string): "html" | "css" | null {
  if (HTML_LIKE.test(text)) return "html";
  if (text.includes("{") && CSS_LIKE.test(text)) return "css";
  return null;
}

/**
 * JavaScript carries markup and style rules inside template literals, and a
 * literal routinely spans many lines. Highlighting runs per line, so the dialect
 * of each line is resolved up front: a template's whole body is read once,
 * classified once, and that verdict is applied to every line it covers.
 */
export function classifyLines(lines: string[], base: string): string[] {
  // A block that already declares itself markup or styles needs no detection.
  if (base === "html" || base === "css" || base === "bash") {
    return lines.map(() => base);
  }

  const dialects: string[] = new Array(lines.length).fill(base);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const open = line.indexOf("`");
    if (open === -1) continue;

    // Find the line that closes this template literal.
    let end = i;
    if (line.indexOf("`", open + 1) === -1) {
      while (end + 1 < lines.length && !lines[end + 1]?.includes("`")) end++;
      end = Math.min(end + 1, lines.length - 1);
    }

    const body = lines.slice(i, end + 1).join("\n");
    const embedded = detectEmbedded(body);
    if (embedded) {
      for (let j = i; j <= end; j++) dialects[j] = embedded;
    }
    i = end;
  }

  return dialects;
}

/** `${...}` stays JavaScript wherever it is spliced in. */
const INTERPOLATION_RE = /\$\{[^}]*\}/g;

/**
 * Splits a line on its interpolations, tokenising the literal parts with
 * `renderPart` and the spliced expressions as accented code.
 */
function renderWithInterpolation(
  line: string,
  tokens: ExtendedThemeTokens,
  renderPart: (text: string) => React.ReactNode,
): React.ReactNode {
  INTERPOLATION_RE.lastIndex = 0;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  // Each literal run is wrapped so its own token array keeps a stable key.
  const pushLiteral = (text: string, index: number) => {
    parts.push(
      <Text key={`l${index}`} selectable>
        {renderPart(text)}
      </Text>,
    );
  };

  while ((match = INTERPOLATION_RE.exec(line)) !== null) {
    if (match.index > lastIndex) {
      pushLiteral(line.slice(lastIndex, match.index), lastIndex);
    }
    parts.push(
      <Text key={`i${match.index}`} selectable style={{ color: tokens.accent }}>
        {match[0]}
      </Text>,
    );
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < line.length) pushLiteral(line.slice(lastIndex), lastIndex);
  return parts;
}

const HTML_TOKEN_RE =
  /(<!--[\s\S]*?-->|<\/?[a-zA-Z][\w-]*|\/?>|[a-zA-Z-]+(?=\s*=)|"[^"]*"|'[^']*'|=)/g;

function renderHtmlTokens(
  text: string,
  tokens: ExtendedThemeTokens,
  keyPrefix: string,
): React.ReactNode {
  HTML_TOKEN_RE.lastIndex = 0;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = HTML_TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}h${match.index}`;

    if (token.startsWith("<!--")) {
      parts.push(
        <Text key={key} selectable style={{ color: tokens.syntax.comment }}>
          {token}
        </Text>,
      );
    } else if (token.startsWith("<") || token === ">" || token === "/>") {
      parts.push(
        <Text key={key} selectable style={{ color: tokens.syntax.keyword, fontWeight: "600" }}>
          {token}
        </Text>,
      );
    } else if (token.startsWith('"') || token.startsWith("'")) {
      parts.push(
        <Text key={key} selectable style={{ color: tokens.syntax.string }}>
          {token}
        </Text>,
      );
    } else if (token === "=") {
      parts.push(
        <Text key={key} selectable style={{ color: tokens.foregroundMuted }}>
          {token}
        </Text>,
      );
    } else {
      // An attribute name, matched by its lookahead to `=`.
      parts.push(
        <Text key={key} selectable style={{ color: tokens.syntax.property }}>
          {token}
        </Text>,
      );
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) parts.push(text.slice(lastIndex));
  return parts;
}

const CSS_TOKEN_RE =
  /(\/\*[\s\S]*?\*\/|[{}:;]|"[^"]*"|'[^']*'|#[0-9a-fA-F]{3,8}\b|-?\d+(?:\.\d+)?(?:px|em|rem|%|vh|vw|s|ms|fr|deg)?|[@.#]?[a-zA-Z][\w-]*)/g;

function renderCssTokens(
  text: string,
  tokens: ExtendedThemeTokens,
  keyPrefix: string,
): React.ReactNode {
  CSS_TOKEN_RE.lastIndex = 0;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  // A name before the first colon is a property; after it, a value.
  let inValue = false;

  while ((match = CSS_TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) parts.push(text.slice(lastIndex, match.index));
    const token = match[0];
    const key = `${keyPrefix}c${match.index}`;

    if (token.startsWith("/*")) {
      parts.push(
        <Text key={key} selectable style={{ color: tokens.syntax.comment }}>
          {token}
        </Text>,
      );
    } else if (token === ":") {
      inValue = true;
      parts.push(
        <Text key={key} selectable style={{ color: tokens.foregroundMuted }}>
          {token}
        </Text>,
      );
    } else if (token === ";" || token === "{" || token === "}") {
      inValue = false;
      parts.push(
        <Text key={key} selectable style={{ color: tokens.foregroundMuted }}>
          {token}
        </Text>,
      );
    } else if (token.startsWith("#") && /^#[0-9a-fA-F]{3,8}$/.test(token)) {
      parts.push(
        <Text key={key} selectable style={{ color: tokens.syntax.number }}>
          {token}
        </Text>,
      );
    } else if (/^-?\d/.test(token)) {
      parts.push(
        <Text key={key} selectable style={{ color: tokens.syntax.number }}>
          {token}
        </Text>,
      );
    } else if (token.startsWith('"') || token.startsWith("'")) {
      parts.push(
        <Text key={key} selectable style={{ color: tokens.syntax.string }}>
          {token}
        </Text>,
      );
    } else if (inValue) {
      parts.push(
        <Text key={key} selectable style={{ color: tokens.syntax.string }}>
          {token}
        </Text>,
      );
    } else if (token.startsWith("@") || token.startsWith(".") || token.startsWith("#")) {
      parts.push(
        <Text key={key} selectable style={{ color: tokens.syntax.keyword, fontWeight: "600" }}>
          {token}
        </Text>,
      );
    } else {
      parts.push(
        <Text key={key} selectable style={{ color: tokens.syntax.property }}>
          {token}
        </Text>,
      );
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) parts.push(text.slice(lastIndex));
  return parts;
}

/**
 * One line as the daemon tokenised it. A token the theme gives no colour takes
 * the body colour, which is what shiki's own renderer does.
 */
function consolidateTokens(tokens: HighlightToken[]): HighlightToken[] {
  if (tokens.length <= 1) return tokens;
  const result: HighlightToken[] = [];
  let current = { ...tokens[0]! };
  for (let i = 1; i < tokens.length; i++) {
    const next = tokens[i]!;
    if (
      next.color === current.color &&
      Boolean(next.bold) === Boolean(current.bold) &&
      Boolean(next.italic) === Boolean(current.italic)
    ) {
      current.text += next.text;
    } else {
      result.push(current);
      current = { ...next };
    }
  }
  result.push(current);
  return result;
}

/** The spans of a diff row's body to draw on a stronger tint. */
export interface LineEmphasis {
  ranges: IntralineRange[];
  bg: string;
}

const EMPHASIS_STYLE = { borderRadius: 3 } as const;

export function renderShikiLine(
  line: HighlightLine,
  tokens: ExtendedThemeTokens,
  emphasis?: LineEmphasis,
): React.ReactNode {
  const pieces: { token: HighlightToken; text: string; marked: boolean }[] = [];
  let offset = 0;
  for (const token of consolidateTokens(line)) {
    if (!emphasis) {
      pieces.push({ token, text: token.text, marked: false });
      continue;
    }
    const end = offset + token.text.length;
    // A token that straddles the span is cut at its edges so only the changed
    // characters carry the tint, whatever the grammar made of the line.
    const cuts = [
      offset,
      end,
      ...emphasis.ranges.flatMap((range) => [range.from, range.to]),
    ].filter((at) => at >= offset && at <= end);
    const bounds = [...new Set(cuts)].sort((a, b) => a - b);
    for (let k = 0; k < bounds.length - 1; k++) {
      const from = bounds[k]!;
      const to = bounds[k + 1]!;
      pieces.push({
        token,
        text: token.text.slice(from - offset, to - offset),
        marked: emphasis.ranges.some((range) => from >= range.from && to <= range.to),
      });
    }
    offset = end;
  }
  return pieces.map(({ token, text, marked }, idx) => (
    <Text
      key={idx}
      selectable
      style={[
        {
          color: token.color ?? tokens.foreground,
          fontWeight: token.bold ? "600" : "400",
          fontStyle: token.italic ? "italic" : "normal",
        },
        marked && emphasis ? { backgroundColor: emphasis.bg, ...EMPHASIS_STYLE } : null,
      ]}
    >
      {text}
    </Text>
  ));
}

/**
 * The marker column of a diff row. Rendering it the same way on both paths is
 * what keeps the arriving tokens from shifting the code sideways. A marker that
 * is neither add nor remove is the context row's own space: it is text, not
 * chrome, so it keeps its width and takes the body colour.
 */
function renderDiffMarker(marker: string, tokens: ExtendedThemeTokens): React.ReactNode {
  if (marker !== "+" && marker !== "-") return marker;
  return (
    <Text
      selectable
      style={{
        color: marker === "+" ? tokens.syntax.diffAddMarker : tokens.syntax.diffRemoveMarker,
        fontWeight: "600",
      }}
    >
      {marker}
    </Text>
  );
}

/**
 * One diff body row: its marker in the diff's colours, then the code as the
 * patched file's own grammar tokenised it. The diff grammar cannot do this —
 * it paints a row one colour from its marker — so the body was tokenised
 * separately, without the markers in the way.
 */
export function renderDiffBodyLine(
  line: string,
  body: HighlightLine,
  tokens: ExtendedThemeTokens,
  emphasis?: LineEmphasis,
): React.ReactNode {
  return (
    <>
      {renderDiffMarker(line.slice(0, 1), tokens)}
      {renderShikiLine(body, tokens, emphasis)}
    </>
  );
}

export function renderSyntaxLine(
  line: string,
  isDiff: boolean,
  language: string,
  lineDialect: string,
  tokens: ExtendedThemeTokens,
  emphasis?: LineEmphasis,
): React.ReactNode {
  if (isDiff) {
    // Hunk headers are metadata, not code.
    if (line.startsWith("@@")) {
      return (
        <Text selectable style={{ color: tokens.syntax.comment }}>
          {line}
        </Text>
      );
    }

    // The body of a diff line is real code, so it gets the same tokens as
    // the file it came from. Only the marker carries the add/remove colour;
    // the row behind it is already tinted.
    const marker = line.startsWith("+") || line.startsWith("-") ? line.slice(0, 1) : "";
    const body = marker ? line.slice(1) : line;

    if (emphasis && marker) {
      const segments: { text: string; marked: boolean }[] = [];
      let at = 0;
      for (const range of [...emphasis.ranges].sort((a, b) => a.from - b.from)) {
        if (range.from > at) segments.push({ text: body.slice(at, range.from), marked: false });
        segments.push({ text: body.slice(range.from, range.to), marked: true });
        at = range.to;
      }
      if (at < body.length) segments.push({ text: body.slice(at), marked: false });
      return (
        <>
          {renderDiffMarker(marker, tokens)}
          {segments.map((segment, idx) =>
            segment.marked ? (
              <Text key={idx} style={{ backgroundColor: emphasis.bg, ...EMPHASIS_STYLE }}>
                {renderDialectLine(segment.text, lineDialect, tokens)}
              </Text>
            ) : (
              <React.Fragment key={idx}>
                {renderDialectLine(segment.text, lineDialect, tokens)}
              </React.Fragment>
            ),
          )}
        </>
      );
    }

    return (
      <>
        {marker ? renderDiffMarker(marker, tokens) : null}
        {renderDialectLine(body, lineDialect, tokens)}
      </>
    );
  }

  if (language === "bash") return renderBashTokens(line, tokens);
  return renderDialectLine(line, lineDialect, tokens);
}

/** One line, coloured in whichever dialect that line turned out to be. */
function renderDialectLine(
  line: string,
  dialect: string,
  tokens: ExtendedThemeTokens,
): React.ReactNode {
  if (dialect === "bash") return renderBashTokens(line, tokens);

  if (dialect === "html") {
    return renderWithInterpolation(line, tokens, (text) => renderHtmlTokens(text, tokens, ""));
  }

  if (dialect === "css") {
    return renderWithInterpolation(line, tokens, (text) => renderCssTokens(text, tokens, ""));
  }

  const commentMark = dialect === "python" ? "#" : "//";
  const commentIndex = line.indexOf(commentMark);
  if (commentIndex !== -1) {
    return (
      <>
        {renderCodeTokens(line.slice(0, commentIndex), dialect, tokens)}
        <Text selectable style={{ color: tokens.syntax.comment }}>
          {line.slice(commentIndex)}
        </Text>
      </>
    );
  }

  return renderCodeTokens(line, dialect, tokens);
}

function renderCodeTokens(
  text: string,
  language: string,
  tokens: ExtendedThemeTokens,
): React.ReactNode {
  const keywords = keywordsFor(language);
  const tokenRegex = CODE_TOKEN_RE;
  tokenRegex.lastIndex = 0;

  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  const pushPlain = (plain: string) => {
    if (!plain) return;
    const last = parts[parts.length - 1];
    if (typeof last === "string") {
      parts[parts.length - 1] = last + plain;
    } else {
      parts.push(plain);
    }
  };

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      pushPlain(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    if (token.startsWith('"') || token.startsWith("'") || token.startsWith("`")) {
      parts.push(
        <Text key={match.index} selectable style={{ color: tokens.syntax.string }}>
          {token}
        </Text>,
      );
    } else if (keywords[token]) {
      parts.push(
        <Text
          key={match.index}
          selectable
          style={{ color: tokens.syntax.keyword, fontWeight: "600" }}
        >
          {token}
        </Text>,
      );
    } else if (/^\d+$/.test(token)) {
      parts.push(
        <Text key={match.index} selectable style={{ color: tokens.syntax.number }}>
          {token}
        </Text>,
      );
    } else {
      pushPlain(token);
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    pushPlain(text.slice(lastIndex));
  }

  return parts;
}

const BASH_COMMANDS: Record<string, true> = {
  pnpm: true,
  npm: true,
  npx: true,
  yarn: true,
  bun: true,
  git: true,
  cargo: true,
  docker: true,
  node: true,
  python: true,
  uv: true,
  cd: true,
  ls: true,
  cat: true,
  rm: true,
  cp: true,
  mv: true,
  mkdir: true,
  grep: true,
  find: true,
  curl: true,
  chmod: true,
  export: true,
  echo: true,
  paseo: true,
  ssh: true,
  sudo: true,
  apt: true,
  brew: true,
};

const BASH_SUBCOMMANDS: Record<string, true> = {
  run: true,
  build: true,
  test: true,
  install: true,
  add: true,
  remove: true,
  commit: true,
  push: true,
  pull: true,
  checkout: true,
  status: true,
  branch: true,
  merge: true,
  rebase: true,
  clone: true,
  diff: true,
  log: true,
  init: true,
  start: true,
  stop: true,
  reload: true,
  restart: true,
};

function renderBashTokens(line: string, tokens: ExtendedThemeTokens): React.ReactNode {
  if (line.startsWith("#")) {
    return (
      <Text selectable style={{ color: tokens.syntax.comment }}>
        {line}
      </Text>
    );
  }

  let promptPrefix = "";
  let commandStr = line;
  if (line.startsWith("$ ")) {
    promptPrefix = "$ ";
    commandStr = line.slice(2);
  }

  const tokenRegex =
    /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|--?[a-zA-Z0-9_-]+|&&|\|\||\||>|>>|;|[^\s"';|&>]+)/g;

  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let isFirstWord = true;

  const pushPlain = (plain: string) => {
    if (!plain) return;
    const last = parts[parts.length - 1];
    if (typeof last === "string") {
      parts[parts.length - 1] = last + plain;
    } else {
      parts.push(plain);
    }
  };

  while ((match = tokenRegex.exec(commandStr)) !== null) {
    if (match.index > lastIndex) {
      pushPlain(commandStr.slice(lastIndex, match.index));
    }

    const token = match[0];

    if (
      token === "&&" ||
      token === "||" ||
      token === "|" ||
      token === ">" ||
      token === ">>" ||
      token === ";"
    ) {
      isFirstWord = true;
      parts.push(
        <Text
          key={match.index}
          selectable
          style={{ color: tokens.syntax.keyword, fontWeight: "600" }}
        >
          {token}
        </Text>,
      );
    } else if (token.startsWith("-")) {
      parts.push(
        <Text key={match.index} selectable style={{ color: tokens.syntax.property }}>
          {token}
        </Text>,
      );
    } else if (token.startsWith('"') || token.startsWith("'")) {
      parts.push(
        <Text key={match.index} selectable style={{ color: tokens.syntax.string }}>
          {token}
        </Text>,
      );
    } else if (/^\d+$/.test(token)) {
      parts.push(
        <Text key={match.index} selectable style={{ color: tokens.syntax.number }}>
          {token}
        </Text>,
      );
    } else if (isFirstWord || BASH_COMMANDS[token]) {
      isFirstWord = false;
      parts.push(
        <Text key={match.index} selectable style={{ color: tokens.accent, fontWeight: "600" }}>
          {token}
        </Text>,
      );
    } else if (BASH_SUBCOMMANDS[token]) {
      parts.push(
        <Text key={match.index} selectable style={{ color: tokens.syntax.function }}>
          {token}
        </Text>,
      );
    } else {
      pushPlain(token);
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < commandStr.length) {
    pushPlain(commandStr.slice(lastIndex));
  }
  return (
    <>
      {promptPrefix ? (
        <Text selectable style={{ color: tokens.foregroundSubtle, fontWeight: "600" }}>
          {promptPrefix}
        </Text>
      ) : null}
      {parts}
    </>
  );
}
