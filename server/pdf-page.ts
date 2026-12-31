import { Worker } from "node:worker_threads";
import { readDocumentBytes } from "./document";
import { documentKind } from "../shared/document-rpc";
import type { PdfPage } from "../shared/document-rpc";

const error = (message: string): PdfPage => ({
  pages: 0,
  width: 0,
  height: 0,
  dataUri: null,
  error: message,
});
let active = 0;

function render(bytes: Uint8Array, page: number): Promise<PdfPage> {
  const { source, wasm } = require("./pdf-worker.generated.json") as {
    source: string;
    wasm: string;
  };
  const failed = error("Cannot preview this PDF page. The file may be protected or damaged.");
  return new Promise((resolve) => {
    // Only the fixed, locally built renderer is executable. The PDF travels as data.
    const worker = new Worker(source, {
      eval: true,
      workerData: { bytes, page, wasm },
      transferList: [bytes.buffer as ArrayBuffer],
      execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 128 },
    });
    let done = false;
    const finish = (value: PdfPage | null) => {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      void worker.terminate();
      resolve(value ?? failed);
    };
    const timeout = setTimeout(() => finish(error("Preview timed out. Try another page.")), 10000);
    worker.once("message", finish);
    worker.once("error", () => finish(null));
    worker.once("exit", () => finish(null));
  });
}

/** Read with the same project boundary, MIME check and size limit as Download. */
export async function readPdfPage(input: {
  cwd: string;
  path: string;
  anywhere?: boolean;
  page: number;
}): Promise<PdfPage> {
  if (documentKind(input.path) !== "pdf" || !Number.isSafeInteger(input.page) || input.page < 1)
    return error("Invalid PDF or page number.");
  if (active >= 2) return error("Two pages are already rendering. Try again shortly.");
  active++;
  try {
    const file = await readDocumentBytes({ ...input, content: true });
    if (file.error || !file.data || file.mime !== "application/pdf")
      return error(file.error || "PDF unavailable.");
    // Buffer.alloc in readDocumentBytes gives each file its own transferable backing store.
    return await render(file.data, input.page);
  } catch {
    return error("Could not start the PDF preview.");
  } finally {
    active--;
  }
}
