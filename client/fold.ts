import { useEffect, useRef, useState } from "react";
import type { View } from "react-native";
import { CHAT } from "./components/chat-pane";

/** Folding fewer lines than this costs the reader a click for nothing. */
export const MIN_HIDDEN_LINES = 5;

export type FoldMode = "head" | "headTail";

export interface FoldPlan {
  /** Lines kept at the start. */
  head: number;
  /** Lines kept at the end; zero when only the start is shown. */
  tail: number;
  /** Lines the fold hides. */
  hidden: number;
}

/**
 * How a block of `total` lines folds under `limit` visible lines, or null when
 * it should stay whole: folding is off (limit 0), or it would hide too little
 * to be worth a click. `headTail` keeps the start and the end, since the end of
 * command output is where the error and the summary are.
 */
export function planFold(total: number, limit: number, mode: FoldMode): FoldPlan | null {
  if (!Number.isFinite(limit) || limit <= 0 || total - limit < MIN_HIDDEN_LINES) return null;
  if (mode === "head") return { head: limit, tail: 0, hidden: total - limit };
  const tail = Math.floor(limit / 2);
  const head = limit - tail;
  return { head, tail, hidden: total - head - tail };
}

/**
 * A block that can open itself. The find bar searches rendered text, and a
 * folded line is not rendered, so the bar asks every folded block whether it
 * holds the phrase and lets the ones that do open.
 */
type Foldable = (chat: Element | null, pattern: RegExp | null) => boolean;

const foldables = new Set<Foldable>();

/** Same word splitting and case rules as the find bar's own matching. */
export function queryPattern(query: string, all = false): RegExp | null {
  const words = query.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  return new RegExp(
    words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"),
    all ? "giu" : "iu",
  );
}

/**
 * Update temporary folds when a search changes or ends. A single letter would
 * expand nearly everything. Only test text belonging to this chat.
 */
export function revealMatching(chat: Element | null, query: string): boolean {
  const pattern = chat && query.trim().length >= 2 ? queryPattern(query) : null;
  let changed = false;
  for (const update of foldables) {
    if (update(chat, pattern)) changed = true;
  }
  return changed;
}

/**
 * Open and closed state of one foldable block. `folded` is true while the plan
 * applies and the reader has not opened it. An open block stays registered
 * so a temporary search expansion can be undone.
 */
export function useFold(text: string, plan: FoldPlan | null) {
  const foldRef = useRef<View>(null);
  const [manual, setManual] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const matching = useRef<string | null>(null);
  const foldable = plan !== null;

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (!foldable) {
      if (matching.current) {
        matching.current = null;
        setRevealed(false);
      }
      return;
    }
    const entry: Foldable = (chat, pattern) => {
      const node = foldRef.current;
      const next = pattern && node instanceof Element && node.closest(CHAT) === chat && pattern.test(text)
        ? pattern.source
        : null;
      if (next === matching.current) return false;
      matching.current = next;
      setRevealed(next !== null);
      return true;
    };
    foldables.add(entry);
    return () => {
      foldables.delete(entry);
    };
  }, [foldable, text]);

  // While the same match is active, advancing it cannot undo a manual close.
  // Ending a search clears only its own state, leaving manual choices intact.
  const setOpen = (value: boolean) => {
    setRevealed(false);
    setManual(value);
  };
  const open = manual || revealed;
  return { folded: foldable && !open, open: foldable && open, setOpen, foldRef };
}
