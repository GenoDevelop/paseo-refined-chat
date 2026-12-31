import { open, realpath } from "node:fs/promises";
import { basename, isAbsolute, relative, resolve, sep } from "node:path";
import { homedir } from "node:os";
import { stripSelector } from "../shared/file-rpc";
import { documentKind, MAX_DOCUMENT_BYTES } from "../shared/document-rpc";
interface DocumentRequest {
  cwd: string;
  path: string;
  anywhere?: boolean;
  content?: boolean;
}

export async function readDocument(input: DocumentRequest) {
  const { data, ...meta } = await readDocumentBytes(input);
  return { ...meta, base64: data?.toString("base64") ?? null };
}

/** The PDF renderer transfers this allocation directly to its worker. */
export async function readDocumentBytes(input: DocumentRequest) {
  const requested = stripSelector(input.path),
    kind = documentKind(requested);
  const mime =
    kind === "pdf"
      ? "application/pdf"
      : /\.docx$/i.test(requested)
        ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        : "application/msword";
  const result = {
    name: basename(requested),
    bytes: null as number | null,
    mime,
    data: null as Buffer | null,
    error: null as string | null,
  };
  if (!kind || !input.cwd)
    return { ...result, error: "Unsupported document or missing project folder." };
  const target = resolve(input.cwd, requested.replace(/^~(?=[\\/])/, homedir()));
  if (/^[\\/]{2}/.test(target) || /^[\\/]{2}/.test(input.cwd))
    return { ...result, error: "Network paths are not read." };
  try {
    const [file, root] = await Promise.all([realpath(target), realpath(input.cwd)]);
    const inside = relative(root, file);
    if (!input.anywhere && (inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)))
      return {
        ...result,
        error:
          "This document is outside the project. Allow outside-project previews in settings to read it.",
      };
    if (/^[\\/]{2}/.test(file)) return { ...result, error: "Network paths are not read." };
    const handle = await open(file, "r");
    try {
      const stat = await handle.stat();
      if (!stat.isFile()) return { ...result, error: "This is not a file." };
      result.bytes = stat.size;
      if (stat.size > MAX_DOCUMENT_BYTES)
        return { ...result, error: "This document exceeds the 20 MB limit. Use the file manager." };
      if (!input.content) return result;
      const buffer = Buffer.alloc(stat.size + 1);
      let read = 0;
      while (read < buffer.length) {
        const chunk = await handle.read(buffer, read, buffer.length - read, read);
        if (!chunk.bytesRead) break;
        read += chunk.bytesRead;
      }
      if (read > MAX_DOCUMENT_BYTES || read > stat.size)
        return { ...result, error: "The file changed while being read. Try again." };
      const bytes = buffer.subarray(0, read);
      if (kind === "pdf" && !bytes.subarray(0, 1024).includes(Buffer.from("%PDF-")))
        return { ...result, error: "The file is not a readable PDF." };
      return { ...result, bytes: read, data: bytes };
    } finally {
      await handle.close();
    }
  } catch {
    return {
      ...result,
      error: "The document could not be read. Check that it exists on the connected computer.",
    };
  }
}
