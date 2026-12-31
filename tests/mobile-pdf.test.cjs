const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises"),
  path = require("node:path"),
  os = require("node:os"),
  ts = require("typescript");
const { inflateSync } = require("node:zlib");
function load(file, imports) {
  const target = {};
  const src = require("node:fs").readFileSync(file, "utf8");
  const js = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("exports", "require", js)(
    target,
    (name) =>
      imports[name] ||
      require(name.startsWith(".") ? path.resolve(path.dirname(file), name) : name),
  );
  return target;
}
const plugin = { "@getpaseo/plugin": { defineRpc: (x) => x } };
const imports = {
  "../shared/document-rpc": load("shared/document-rpc.ts", plugin),
  "../shared/file-rpc": load("shared/file-rpc.ts", plugin),
};
imports["./document"] = load("server/document.ts", imports);
const { readPdfPage } = load("server/pdf-page.ts", imports);

function fixture() {
  const pages = ["1 0 0", "0 0 1"].map((rgb) => rgb + " rg 0 0 200 300 re f");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
    ...pages.map(
      (_, i) =>
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 300] /Resources << >> /Contents " +
        (5 + i) +
        " 0 R >>",
    ),
    ...pages.map((body) => "<< /Length " + body.length + " >>\nstream\n" + body + "\nendstream"),
  ];
  let raw = "%PDF-1.4\n";
  let xref = "xref\n0 7\n0000000000 65535 f \n";
  objects.forEach((s, i) => {
    xref += String(raw.length).padStart(10, "0") + " 00000 n \n";
    raw += i + 1 + " 0 obj\n" + s + "\nendobj\n";
  });
  return raw + xref + "trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n" + raw.length + "\n%%EOF\n";
}

test("Phone PDF preview rasterizes only the selected page and enforces the project boundary", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "refined-pdf-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const cwd = path.join(root, "project");
  await fs.mkdir(cwd);
  const file = path.join(cwd, "test.pdf");
  await fs.writeFile(file, fixture());
  await fs.writeFile(path.join(root, "outside.pdf"), fixture());
  const read = (page, path = file) => readPdfPage({ cwd, path, page });
  assert.match((await read(1, "../outside.pdf")).error, /outside/);
  assert.ok((await read(1, "test.docx")).error);
  for (const page of [1, 2]) {
    const result = await read(page);
    assert.equal(result.error, null);
    assert.equal(result.pages, 2);
    assert.ok(result.width * result.height <= 1e6 && result.width < result.height);
    const png = Buffer.from(result.dataUri.split(",")[1], "base64");
    assert.equal(png.toString("ascii", 1, 4), "PNG");
    const scan = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
    const mid =
      (1 + result.width * 3) * Math.floor(result.height / 2) + 1 + 3 * Math.floor(result.width / 2);
    assert.deepEqual([...scan.subarray(mid, mid + 3)], page === 1 ? [255, 0, 0] : [0, 0, 255]);
  }
  for (const page of [0, 3]) assert.ok((await read(page)).error);
  await fs.writeFile(file, "%PDF-1.4\nbad data");
  assert.ok((await read(1)).error);
});
