import { useCallback, useSyncExternalStore } from "react";

/**
 * Which plugin timeline item is currently last.
 *
 * A running-jobs card belongs under the newest thing on screen, and a plugin
 * renderer knows only its own item — the host hands it no position. So each
 * item reports the moment it was first projected, and the highest moment wins.
 * Projection is cached per source item, so that moment is the item's arrival
 * time and does not move when the list re-renders or a row scrolls back in.
 */
interface Tail {
  key: string;
  at: number;
}

// A newer reply in a neighbouring panel must not remove this panel's footer.
// Notify just the affected rows, not every item mounted in the conversation.
type Listener = () => void;
const tails = new Map<string, Tail>();
const listeners = new Map<string, Map<string, Set<Listener>>>();

export function noteTimelineItem(agentId: string, key: string, at: number): void {
  const prior = tails.get(agentId);
  if (prior && prior.at >= at) return;
  tails.set(agentId, { key, at });
  if (prior?.key === key) return;
  const rows = listeners.get(agentId);
  if (prior) rows?.get(prior.key)?.forEach((listener) => listener());
  rows?.get(key)?.forEach((listener) => listener());
}

export function getTimelineTail(agentId: string): string | null {
  return tails.get(agentId)?.key ?? null;
}

function subscribe(agentId: string, key: string, listener: Listener): () => void {
  let rows = listeners.get(agentId);
  if (!rows) {
    rows = new Map();
    listeners.set(agentId, rows);
  }
  let row = rows.get(key);
  if (!row) {
    row = new Set();
    rows.set(key, row);
  }
  row.add(listener);
  return () => {
    row.delete(listener);
    if (!row.size) rows.delete(key);
    if (!rows.size) {
      listeners.delete(agentId);
      // A replacement row can mount in the same commit.
      queueMicrotask(() => {
        if (!listeners.has(agentId)) tails.delete(agentId);
      });
    }
  };
}

export function useIsTimelineTail(agentId: string, key: string): boolean {
  const listen = useCallback(
    (listener: Listener) => subscribe(agentId, key, listener),
    [agentId, key],
  );
  const read = useCallback(() => getTimelineTail(agentId) === key, [agentId, key]);
  return useSyncExternalStore(listen, read, read);
}
