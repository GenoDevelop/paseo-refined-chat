export interface TurnUsage {
  inputTokens?: number;
  cachedInputTokens?: number;
  outputTokens?: number;
  contextWindowUsedTokens?: number;
  contextWindowMaxTokens?: number;
}

const counts = [
  ["inputTokens", "in"],
  ["cachedInputTokens", "cached"],
  ["outputTokens", "out"],
] as const;

/** Round on integers first so 97,850 displays as 97.9k and 999,950 carries to 1.0M. */
function formatTokens(value: number): string {
  if (value < 1000) return String(value);
  const tenths = Math.round(value / 100);
  if (tenths < 10_000) return `${(tenths / 10).toFixed(1)}k`;
  return `${(Math.round(value / 100_000) / 10).toFixed(1)}M`;
}

/** Keep genuine zeroes. A context window alone doesn't warrant an empty footer. */
export function promptFigures(usage?: TurnUsage | null) {
  if (!usage) return [];
  return counts.flatMap(([field, label]) => {
    const value = usage[field];
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return [];
    return [{ label, value: formatTokens(value) }];
  });
}
