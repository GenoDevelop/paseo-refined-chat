import { sandboxFilePath } from "../../sandbox-path";

export type MarkerTarget =
  | { kind: "file" | "folder"; href: string }
  | { kind: "web"; href: string };

export interface CodexMarker {
  kind: "marker";
  category: string;
  title: string;
  body?: string;
  target?: MarkerTarget;
}

export function markerText(marker: CodexMarker): string {
  return marker.body ? marker.title + " — " + marker.body : marker.title;
}

interface Match {
  end: number;
  // Until a marker is complete its contents must stay literal, including URLs.
  marker: CodexMarker | null;
}

type Fields = Record<string, string>;
const LIMIT = 16384;
const OPEN = /(:{1,2})([a-z][\w-]{0,63})(?:\[([^\]\n]{0,256})\])?[ \t]*\{/iy;
const KEY = /(?:["']([a-z][\w-]{0,63})["']|([a-z][\w-]{0,63}))\s*[:=]\s*/iy;
const LEGACY = /【(F:)?([^†】\n]{1,4096})(?:†L(\d+)(?:[-–]L?(\d+))?)?】/iy;
const SOURCE = /【([\d:]+)†([^】\n]{1,512})】/y;
const CITATION = /\ue200(cite|filecite|entity|link)\ue202([^\ue200\ue201\n]{0,4096})(\ue201)?/y;
const SINGLE =
  /^(?:(?:codex|chatgpt)-[\w-]+|(?:file|image|web|directory|folder)-citation|contentreference|artifact-template|code-comment|browser-complete|inbox-item|archive-thread|git-[\w-]+|create-pr|automation-update)$/;
const FILE =
  /^(?:(?:codex|chatgpt)-)?(?:file|image|directory|folder|document|artifact|path)(?:-citation|-reference)?$/;
const WEB =
  /^(?:(?:codex|chatgpt)-)?(?:(?:web|url|link|source)-)?citation$|^(?:codex|chatgpt)-(?:link|url)$/;
const UNSAFE = /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/;

function words(name: string): string {
  const title = name.replace(/^codex-/, "").replace(/[-_]+/g, " ");
  return title.charAt(0).toUpperCase() + title.slice(1);
}

// Quoted values may contain closing braces, escaped quotes and raw Windows
// paths. In particular \t and \n in a path are never control characters.
function valueEnd(source: string, start: number, limit: number): number {
  const stack: string[] = [];
  let quote = "";
  for (let i = start; i < limit; i++) {
    const ch = source[i]!;
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) {
        quote = "";
        if (!stack.length) return i + 1;
      }
    } else if ((ch === '"' || ch === "'") && (i === start || stack.length)) {
      quote = ch;
    } else if (ch === "{" || ch === "[") {
      stack.push(ch === "{" ? "}" : "]");
    } else if (stack.length && ch === stack[stack.length - 1]) {
      stack.pop();
      if (!stack.length) return i + 1;
    } else if (!stack.length && /[\s,}]/.test(ch)) {
      return i;
    }
  }
  return limit;
}

function readFields(source: string, start: number): { fields: Fields | null; end: number } {
  const fields: Fields = Object.create(null);
  const limit = Math.min(start + LIMIT, source.length);
  let i = start;
  while (i < limit) {
    if (source[i] === "}") return { fields, end: i + 1 };
    if (/[\s,]/.test(source[i]!)) {
      i++;
      continue;
    }
    KEY.lastIndex = i;
    const match = KEY.exec(source);
    if (!match) break;
    const key = (match[1] ?? match[2]!).replace(/[-_]/g, "").toLowerCase();
    i = KEY.lastIndex;
    const end = valueEnd(source, i, limit);
    if (end === i || key in fields) break;
    const value = source.slice(i, end);
    const quote = value[0];
    fields[key] =
      quote === '"' || quote === "'"
        ? value
            .slice(1, -1)
            .replace(/\\(["'\\])/g, (pair, ch) => (ch === quote || ch === "\\" ? ch : pair))
        : value;
    i = end;
    if (i < limit && !/[\s,}]/.test(source[i]!)) break;
  }
  // Keep the entire malformed payload inert, even if a later attribute has
  // a URL. An adjacent well-formed marker can still be parsed independently.
  return { fields: null, end: i >= limit ? limit : valueEnd(source, start - 1, limit) };
}

function webTarget(value: string): MarkerTarget | undefined {
  if (!/^https?:\/\/[^\s\\/]/i.test(value) || UNSAFE.test(value)) return;
  try {
    const url = new URL(value);
    if (!url.username && !url.password) return { kind: "web", href: url.href };
  } catch {
    // Invalid references stay readable.
  }
}

function positive(value?: string): number | undefined {
  if (value && /^\d+$/.test(value) && Number.isSafeInteger(+value) && +value > 0) return +value;
}

function fileTarget(raw: string, fields: Fields, folder: boolean): MarkerTarget | undefined {
  const path = /^sandbox:/i.test(raw)
    ? sandboxFilePath(raw)
    : raw.replace(/^\/([a-z]:[\\/])/i, "$1");
  if (!path || path.length > 4096 || UNSAFE.test(path)) return;
  if (/^(?:javascript|data|file|https?|blob|sandbox|mailto):/i.test(path.trim())) return;
  // Accept #L12-L18, #L12C4, :12:4 and :12-18. The panel scrolls to the
  // first line, so convert all spellings to the selector shared with tools.
  const suffix = /(?:#L|:)(\d+)(?:[C:]\d+)?(?:[-–]L?(\d+)(?:[C:]\d+)?)?$/i.exec(path);
  const base = (suffix ? path.slice(0, suffix.index) : path).trim();
  if (
    !base ||
    /^[\\/]{2}|^\\|^~[\\/]{2}|[?#]/.test(base) ||
    base.replace(/^[a-z]:[\\/]/i, "").includes(":")
  )
    return;
  if (folder || /[\\/]$/.test(base)) return { kind: "folder", href: base };
  const range = /^L?(\d+)(?:[-–]L?(\d+))?$/i.exec(
    fields.linerange || fields.lines || fields.line || "",
  );
  const start = positive(
    fields.linerangestart ??
      fields.startline ??
      fields.linestart ??
      fields.linenumber ??
      fields.start ??
      range?.[1] ??
      suffix?.[1],
  );
  const end = positive(
    fields.linerangeend ??
      fields.endline ??
      fields.lineend ??
      fields.end ??
      range?.[2] ??
      suffix?.[2],
  );
  const selector = start ? ":" + start + (end && end > start ? "-" + end : "") : "";
  return { kind: "file", href: base + selector };
}

function join(...parts: (string | undefined)[]): string {
  return parts.filter(Boolean).join(" · ");
}

function format(name: string, f: Fields, label?: string): CodexMarker {
  const title = label || f.title || f.label || f.displayname || f.name;
  const body = f.body || f.summary || f.description || f.message || f.text;
  const review = name === "code-comment" || name === "codex-code-comment";
  const path = f.path || f.file || f.filepath || f.filename || f.skilldirectory || f.src;
  const url = f.url || f.href || f.link || f.sourceurl;
  const live = f.mode?.toLowerCase() === "live";
  const file =
    FILE.test(name) ||
    review ||
    name === "artifact-template" ||
    (name === "codex-citation" && !!path);
  const web = WEB.test(name) || name === "create-pr";
  if (name === "contentreference" || (web && !path && !url && !title && f.index)) {
    return { kind: "marker", category: "Citation", title: join("Source", f.index || label), body };
  }
  if (file || web) {
    const raw = path || url || "";
    const target =
      file && path && !live
        ? (webTarget(path) ??
          fileTarget(path, f, /directory|folder/.test(name) || name === "artifact-template"))
        : webTarget(url || raw);
    const location =
      target?.kind === "web"
        ? new URL(target.href).hostname
        : target
          ? target.href
              .replace(/[\\/]+$/, "")
              .split(/[\\/]/)
              .pop() || target.href
          : raw;
    const page = f.pagenumber || f.page;
    const slide = f.slidenumber || f.slide;
    const detail = join(
      f.sheet || f.sheetname,
      f.range || f.cell,
      page && "p. " + page,
      slide && "Slide " + slide,
    );
    const category = review
      ? join("Code review", f.priority && "P" + f.priority.replace(/^p/i, ""))
      : join(
          f.purpose && words(f.purpose),
          live ? "Live" : "",
          f.artifactkind && words(f.artifactkind),
        ) || (target?.kind === "folder" ? "Folder" : file ? "File" : "Source");
    if (location || title)
      return {
        kind: "marker",
        category,
        target,
        title: join(title, title !== location ? location : "", detail),
        body,
      };
  }
  // Future directives can still describe their contents. Never turn arbitrary
  // attributes (commands, branch names, automation prompts, etc.) into actions.
  const category = name === "browser-complete" ? "Browser" : words(name);
  const extra = Object.entries(f)
    .filter(([, value]) => value && value !== title && value !== body)
    .map(([key, value]) => words(key) + " " + value);
  return {
    kind: "marker",
    category,
    title: title || category,
    body: join(body, ...extra) || undefined,
  };
}

// Older clients sometimes leave citation IDs in the message without sending
// their URL map. Keep each reference distinct and never invent a destination.
function citation(source: string, index: number): Match | null {
  CITATION.lastIndex = index;
  const match = CITATION.exec(source);
  if (!match) return null;
  const end = CITATION.lastIndex;
  const literal = { end, marker: null };
  if (!match[3] || !match[2]) return literal;
  const value = match[2]!;
  if (match[1] === "entity" || match[1] === "link") {
    try {
      const parts: unknown = JSON.parse(value);
      if (!Array.isArray(parts) || !parts.every((part) => typeof part === "string")) return literal;
      if (match[1] === "link" && parts[0] && parts[1]) {
        return { end, marker: format("codex-link", { title: parts[0], url: parts[1] }) };
      }
      if (match[1] === "entity" && parts[1]) {
        return {
          end,
          marker: { kind: "marker", title: parts[1], category: words(parts[0] || "Reference") },
        };
      }
    } catch {
      /* Leave an incomplete or unrecognised payload literal. */
    }
    return literal;
  }
  const refs = value
    .split("\ue202")
    .map((part) =>
      part.replace(
        /^turn(\d+)([a-z]+)(\d+)$/i,
        (_, turn, kind, id) => words(kind) + " " + turn + "." + id,
      ),
    );
  return {
    end,
    marker: {
      kind: "marker",
      category: match[1] === "filecite" ? "File" : "Source",
      title: join(...refs),
    },
  };
}

export function readCodexMarker(source: string, index: number): Match | null {
  if (source[index] === "\ue200") return citation(source, index);
  if (source[index] === "【") {
    SOURCE.lastIndex = index;
    const ref = SOURCE.exec(source);
    if (ref)
      return {
        end: SOURCE.lastIndex,
        marker: { kind: "marker", category: "Citation", title: join(words(ref[2]!), ref[1]) },
      };
    LEGACY.lastIndex = index;
    const match = LEGACY.exec(source);
    if (!match || (!match[1] && !match[3])) return null;
    const fields = { path: match[2]!, start: match[3] ?? "", end: match[4] ?? "" };
    if (!match[1] && !/[.\\/]/.test(fields.path)) {
      // Older terminal citations contain a chunk ID instead of a file path.
      const lines = "L" + fields.start + (fields.end ? "–" + fields.end : "");
      return {
        end: LEGACY.lastIndex,
        marker: { kind: "marker", category: "Source", title: join(fields.path, lines) },
      };
    }
    return { end: LEGACY.lastIndex, marker: format("codex-file-citation", fields) };
  }
  if (source[index] !== ":" || source[index - 1] === ":") return null;
  OPEN.lastIndex = index;
  const match = OPEN.exec(source);
  if (!match) return null;
  const name = match[2]!.toLowerCase().replace(/_/g, "-");
  if (
    !SINGLE.test(name) &&
    (match[1] !== "::" || !name.includes("-") || /[\w/\\]/.test(source[index - 1] ?? ""))
  )
    return null;
  const { end, fields } = readFields(source, OPEN.lastIndex);
  return { end, marker: fields && format(name, fields, match[3]) };
}

/** Container headers have a Markdown body and a matching ::: line. */
export function codexSectionHeader(line: string): CodexMarker | null {
  const open = /^ {0,3}:::(writing|question_for_user)\s*\{/.exec(line);
  if (!open) return null;
  const { fields, end } = readFields(line, open[0].length);
  if (!fields || line.slice(end).trim()) return null;
  if (open[1] === "question_for_user") {
    return {
      kind: "marker",
      category: "Question",
      title: fields.recommend ? "Recommended option " + fields.recommend : "Question",
    };
  }
  const category = words(fields.variant || "Draft");
  return {
    kind: "marker",
    category,
    title: fields.title || fields.subject || category,
    body: join(fields.to, fields.subject && fields.title ? fields.subject : "") || undefined,
  };
}

/** Memory entries describe sources from a different directory. Keep them
 * readable without resolving their relative paths against the current repo. */
export function memoryReference(source: string): CodexMarker | null {
  const match =
    /^(?:<oai-mem-citation>|\[oai-mem-citation\])\s*<citation_entries>([\s\S]*?)<\/citation_entries>(?:\s*<rollout_ids>[\s\S]*?<\/rollout_ids>)?\s*<\/oai-mem-citation>$/.exec(
      source.trim(),
    );
  if (!match?.[1]?.trim()) return null;
  const body = match[1]
    .trim()
    .split(/\r?\n/)
    .map((entry) => entry.trim().replace(/\|note=\[(.*)\]$/, " — $1"))
    .join("\n");
  return { kind: "marker", category: "Memory", title: "Memory", body };
}
