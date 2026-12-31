import type { HighlightLine } from "./highlight-rpc";

/** Entry count alone would allow hundreds of thousands of tokens per block. */
const MAX_ENTRIES = 200;
const MAX_WEIGHT = 8 * 1024 * 1024;

function tokenWeight(lines?: HighlightLine[] | null): number {
  if (!lines) return 0;
  let count = 0;
  for (const line of lines) count += line.length;
  return lines.length * 32 + count * 64;
}

/**
 * Approximate memory budget for both the daemon and client. Keep at least the
 * newest result so even a single very large block can use its own response.
 * Keys include the exact input, preventing a hash collision from displaying
 * another block's text. Charge for the source and its tokenised copy.
 */
export class HighlightCache<
  T extends HighlightLine[] | { lines: HighlightLine[] | null; diffLines: HighlightLine[] | null },
> {
  private readonly entries = new Map<string, { value: T; weight: number }>();
  private weight = 0;

  has(key: string): boolean {
    return this.entries.has(key);
  }

  get(key: string): T | undefined {
    return this.entries.get(key)?.value;
  }

  set(key: string, value: T): void {
    const weight =
      key.length * 4 +
      (Array.isArray(value)
        ? tokenWeight(value)
        : tokenWeight(value.lines) + tokenWeight(value.diffLines));
    this.weight += weight - (this.entries.get(key)?.weight ?? 0);
    this.entries.delete(key);
    this.entries.set(key, { value, weight });
    while (this.entries.size > 1 && (this.entries.size > MAX_ENTRIES || this.weight > MAX_WEIGHT)) {
      const oldest = this.entries.keys().next().value!;
      this.weight -= this.entries.get(oldest)!.weight;
      this.entries.delete(oldest);
    }
  }
}
