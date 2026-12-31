import { useEffect, useMemo, useRef, useState } from "react";
import { useRpc } from "@getpaseo/plugin/client";
import { highlightRpc, type HighlightLine, type HighlightToken } from "../shared/highlight-rpc";

import { HighlightCache } from "../shared/highlight-cache";

export type { HighlightLine, HighlightToken };

export interface HighlightRequest {
  code: string;
  language?: string;
  filename?: string;
  dark: boolean;
  diffBodyCode?: string;
}

export interface HighlightResponse {
  lines: HighlightLine[] | null;
  diffLines: HighlightLine[] | null;
}

const EMPTY_RESPONSE: HighlightResponse = { lines: null, diffLines: null };
const cache = new HighlightCache<HighlightResponse>();
const inFlight = new Map<string, Promise<HighlightResponse>>();

/** Consecutive streamed edits use the local renderer until the text settles. */
const STREAM_SETTLE_MS = 90;

/**
 * A daemon without this handler, or one older than this contract, answers with
 * something else entirely. Reject that answer rather than render from it.
 */
function parseLines(rawLines: unknown): HighlightLine[] | null {
  if (!Array.isArray(rawLines)) return null;
  const lines: HighlightLine[] = [];
  for (const rawLine of rawLines) {
    const candidateLine: unknown = rawLine;
    if (!Array.isArray(candidateLine)) return null;
    const line: HighlightToken[] = [];
    for (const rawToken of candidateLine) {
      const token: unknown = rawToken;
      if (typeof token !== "object" || token === null) return null;
      if (!("text" in token) || typeof token.text !== "string") return null;
      const rawColor: unknown = "color" in token ? token.color : null;
      const color = typeof rawColor === "string" ? rawColor : rawColor === null ? null : undefined;
      if (color === undefined) return null;
      line.push({
        text: token.text,
        color,
        bold: "bold" in token && token.bold === true,
        italic: "italic" in token && token.italic === true,
      });
    }
    lines.push(line);
  }
  return lines;
}

/**
 * A daemon without this handler, or one older than this contract, answers with
 * something else entirely. Reject that answer rather than render from it.
 */
function readResponse(answer: unknown): HighlightResponse {
  if (
    typeof answer !== "object" || answer === null || !("lines" in answer) ||
    !("language" in answer) || typeof answer.language !== "string"
  ) return EMPTY_RESPONSE;

  const lines = parseLines(answer.lines);
  if (lines === null) return EMPTY_RESPONSE;

  let diffLines: HighlightLine[] | null = null;
  if ("diffLines" in answer && answer.diffLines !== undefined && answer.diffLines !== null) {
    diffLines = parseLines(answer.diffLines);
  }

  return { lines, diffLines };
}

type HighlightCall = (input: HighlightRequest) => Promise<unknown>;

/** Concurrent mounts of one block share both the transfer and parsing. */
function fetchLines(key: string, call: HighlightCall, request: HighlightRequest): Promise<HighlightResponse> {
  const cached = cache.get(key);
  if (cached) return Promise.resolve(cached);
  const pending = inFlight.get(key);
  if (pending) return pending;

  const started = call(request)
    .then((answer) => {
      const result = readResponse(answer);
      cache.set(key, result);
      return result;
    })
    // A disconnected daemon can recover. A later mount should get another try.
    .catch(() => EMPTY_RESPONSE)
    .finally(() => { inFlight.delete(key); });

  inFlight.set(key, started);
  return started;
}

/** A null request is plain text or a block above the daemon's size limits. */
export function useHighlightedLines(request: HighlightRequest | null): HighlightResponse {
  const call: HighlightCall = useRpc(highlightRpc);
  const { code, language, filename, dark, diffBodyCode } = request ?? {};
  const key = useMemo(() => {
    if (!code) return null;
    // The length separates the two variable-length sources, even with NULs.
    return JSON.stringify([dark, language, filename, code.length]) + code + (diffBodyCode ?? "");
  }, [code, language, filename, dark, diffBodyCode]);
  const [loaded, setLoaded] = useState<{ key: string; result: HighlightResponse }>();
  const firstRender = useRef(true);

  useEffect(() => {
    const immediate = firstRender.current;
    firstRender.current = false;
    if (!key || !code || dark === undefined || loaded?.key === key) return;
    let mounted = true;
    const load = () => {
      void fetchLines(key, call, { code, language, filename, dark, diffBodyCode }).then((result) => {
        if (mounted) setLoaded({ key, result });
      });
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (immediate || cache.has(key) || inFlight.has(key)) load();
    else timer = setTimeout(load, STREAM_SETTLE_MS);
    return () => {
      mounted = false;
      clearTimeout(timer);
    };
  }, [key, call, code, language, filename, dark, diffBodyCode, loaded?.key]);

  if (!key) return EMPTY_RESPONSE;
  // Read synchronously on remount and keep a mounted row's answer across cache eviction.
  return (loaded?.key === key ? loaded.result : cache.get(key)) ?? EMPTY_RESPONSE;
}
