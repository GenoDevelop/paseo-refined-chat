// TextMate runs on the daemon event loop. In particular a single long line can
// stall other requests even when the block has very few bytes in total.
const MAX_CODE_BYTES = 400 * 1024;
const MAX_CODE_LINES = 4000;
const MAX_LINE_CHARS = 1000;

/** Same guard before sending and before tokenising. Works on native without Buffer. */
export function canHighlightCode(text: string): boolean {
  if (text.length > MAX_CODE_BYTES) return false;
  let lines = 1;
  let start = 0;
  for (;;) {
    const end = text.indexOf("\n", start);
    if ((end < 0 ? text.length : end) - start > MAX_LINE_CHARS) return false;
    if (end < 0) break;
    if (++lines > MAX_CODE_LINES) return false;
    start = end + 1;
  }

  // Each UTF-16 code unit produces at most three UTF-8 bytes. Only large
  // blocks need an exact byte count. An unpaired surrogate encodes as U+FFFD.
  if (text.length * 3 <= MAX_CODE_BYTES) return true;
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const cp = text.codePointAt(i)!;
    if (cp > 0xffff) i++;
    bytes += cp <= 0x7f ? 1 : cp <= 0x7ff ? 2 : cp <= 0xffff ? 3 : 4;
    if (bytes > MAX_CODE_BYTES) return false;
  }
  return true;
}
