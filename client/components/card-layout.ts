import { CHAT } from "./chat-pane";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { LayoutChangeEvent, View, ViewProps } from "react-native";
import { cardMetrics } from "./theme-tokens";

/** Keep searchable labels inside the disclosure button. */
export const searchableHeader = { dataSet: { bcfind: true } } as unknown as ViewProps;

export function useCardLayout(expanded: boolean, toggle: () => void) {
  const ref = useRef<View>(null);
  const fromBottom = useRef(false);
  const [long, setLong] = useState(false);
  const measure = useCallback((event: LayoutChangeEvent) => {
    setLong(event.nativeEvent.layout.height >= cardMetrics.longBody);
  }, []);
  const collapse = useCallback(() => {
    fromBottom.current = true;
    toggle();
  }, [toggle]);

  // When the bottom button disappears, leave its header in view. Only move
  // this chat, and only if the host hasn't already kept the header visible.
  useLayoutEffect(() => {
    if (!fromBottom.current || expanded) return;
    fromBottom.current = false;
    const card = ref.current;
    if (typeof HTMLElement === "undefined" || !(card instanceof HTMLElement)) return;
    const chat = card.closest(CHAT);
    if (!chat) return;
    const top = card.getBoundingClientRect().top - chat.getBoundingClientRect().top;
    if (top < 0) chat.scrollTop += top - 8;
  }, [expanded]);

  return { ref, measure, long, collapse };
}
