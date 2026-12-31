import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
export function documentKind(path: string): "pdf" | "word" | null {
  // Use the extension directly too: a drive colon is part of Windows paths.
  return /\.pdf(?:[?#]|:\d|$)/i.test(path)
    ? "pdf"
    : /\.docx?(?:[?#]|:\d|$)/i.test(path)
      ? "word"
      : null;
}
export const documentRpc = defineRpc({
  name: "file.document",
  input: z.object({
    cwd: z.string(),
    path: z.string(),
    anywhere: z.boolean().optional(),
    content: z.boolean().optional(),
  }),
  output: z.object({
    name: z.string(),
    bytes: z.number().nullable(),
    mime: z.string(),
    base64: z.string().nullable(),
    error: z.string().nullable(),
  }),
});

const pdfPage = z.object({
  pages: z.number().int(),
  width: z.number().int(),
  height: z.number().int(),
  dataUri: z.string().nullable(),
  error: z.string().nullable(),
});
export type PdfPage = z.infer<typeof pdfPage>;
export const pdfPageRpc = defineRpc({
  name: "file.pdf.page",
  input: z.object({
    cwd: z.string(),
    path: z.string(),
    anywhere: z.boolean().optional(),
    page: z.number().int().positive(),
  }),
  output: pdfPage,
});
