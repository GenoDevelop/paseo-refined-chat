/** Codex artifact links name paths on the agent's machine, not web URLs. */
export function sandboxFilePath(href: string): string | null {
  const link = href.trim();
  if (!/^sandbox:/i.test(link)) return null;
  let path = link.slice(link.indexOf(":") + 1);
  try { path = decodeURIComponent(path); } catch { return null; }
  // Codex commonly writes sandbox:/C:/... for Windows artifacts.
  path = path.replace(/^\/([a-zA-Z]:[\\/])/, "$1");
  if (!path || path.length > 4096 || /[\u0000-\u001f\u007f]/.test(path)) return null;
  // Never turn a network authority or a nested URL into a filesystem lookup.
  if (/^[\\/]{2}/.test(path) || !/^(?:[a-zA-Z]:[\\/]|\/)/.test(path)) return null;
  return path;
}

/** Archives are delivered through the file manager. The text panel can't display them. */
export function isArchivePath(path: string): boolean {
  return /\.(?:zip|7z|rar|tar|gz|tgz|bz2|xz|zst)(?:[:?#]|$)/i.test(path);
}
