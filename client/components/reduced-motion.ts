import { useSyncExternalStore } from "react";
import { AccessibilityInfo, Platform } from "react-native";

// One system listener per plugin, even in a long, busy conversation.
const media =
  Platform.OS === "web" && typeof window !== "undefined"
    ? window.matchMedia?.("(prefers-reduced-motion: reduce)")
    : undefined;
const listeners = new Set<() => void>();
let reduced = media?.matches ?? false;
let stop: (() => void) | undefined;

function update(value: boolean) {
  if (value === reduced) return;
  reduced = value;
  for (const listener of listeners) listener();
}

function watch() {
  if (media) {
    const changed = () => update(media.matches);
    media.addEventListener?.("change", changed);
    changed();
    return () => media.removeEventListener?.("change", changed);
  }
  // Some native plugin runtimes expose only a subset of React Native.
  if (Platform.OS === "web" || !AccessibilityInfo?.isReduceMotionEnabled) return;
  let waiting = true;
  const subscription = AccessibilityInfo.addEventListener?.("reduceMotionChanged", (value) => {
    waiting = false;
    update(value);
  });
  void AccessibilityInfo.isReduceMotionEnabled()
    .then((value) => {
      if (waiting) update(value);
    })
    .catch(() => {});
  return () => {
    waiting = false;
    subscription?.remove();
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) stop = watch();
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      stop?.();
      stop = undefined;
    }
  };
}

const snapshot = () => reduced;
export function useReducedMotion() {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
