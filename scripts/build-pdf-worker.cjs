// Paseo bundles server imports with no __dirname or require.resolve at runtime.
// Embed the pinned CommonJS module with the worker so it can run on a different
// machine or in a relocated installation. Never include a document in this code.
const { readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { deflateSync } = require("node:zlib");

const root = join(__dirname, "..");
const pdfium = readFileSync(require.resolve("@hyzyla/pdfium"), "utf8");
const renderer = readFileSync(join(root, "server/pdf-worker.cjs"), "utf8");
const wasm = readFileSync(require.resolve("@hyzyla/pdfium/pdfium.wasm"));
const bundle = {
  source: `(function(exports) {\n${pdfium}\n})(exports);\n${renderer}`,
  wasm: deflateSync(wasm).toString("base64"),
};
writeFileSync(join(root, "server/pdf-worker.generated.json"), JSON.stringify(bundle));
