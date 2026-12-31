import { useCallback, useEffect, useRef, useState } from "react";
import { copyText } from "@getpaseo/plugin/client/react-native";

/** Only the latest copy for the current text can change the label. */
export function useCopy(text: string) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const operation = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    setStatus("idle");
    return () => {
      operation.current++;
      clearTimeout(timer.current);
    };
  }, [text]);

  const copy = useCallback(async () => {
    if (!text) return;
    const ticket = ++operation.current;
    clearTimeout(timer.current);
    setStatus("idle");
    try {
      await copyText(text);
      if (ticket !== operation.current) return;
      setStatus("copied");
    } catch {
      if (ticket !== operation.current) return;
      setStatus("failed");
    }
    timer.current = setTimeout(() => setStatus("idle"), 1800);
  }, [text]);

  return { copy, copied: status === "copied", failed: status === "failed" };
}
