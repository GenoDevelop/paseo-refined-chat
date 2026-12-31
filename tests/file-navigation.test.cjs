const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

function load(file, imports) {
  const result = {};
  const code = ts.transpileModule(fs.readFileSync(require.resolve("../" + file + ".ts"), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("exports", "require", code)(result, (name) => imports[name] ?? require(name));
  return result;
}

const sandbox = load("client/sandbox-path", {});
const links = load("client/file-link", { "./sandbox-path": sandbox });
const rpc = load("shared/file-rpc", { "@getpaseo/plugin": { defineRpc: (x) => x } });
function navigation() {
  const nav = load("client/file-navigation", { "./file-link": links, "../shared/file-rpc": rpc });
  const calls = [];
  nav.registerPanelOpener((...args) => calls.push(args));
  const open = (id, path) => nav.openFilePreview(id, "C:/project", path);
  const current = (id) => nav.previewFor(id).current;
  const follow = (id, href, y = 0) => nav.followFileLink(id, current(id), href, y);
  const back = (id) => nav.previousFile(id, current(id));
  return { nav, calls, open, current, follow, back };
}

test("File preview and Back never cross workspaces, including during plugin shutdown", () => {
  const { nav, calls, open, current, follow, back } = navigation();
  assert.ok(open("left", "docs/one.md"));
  follow("left", "../lib/two.ts#L17", 238);
  const second = current("left");
  assert.equal(second.path, "lib/two.ts:17");
  open("right", "other.md");
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1], ["file-preview", { workspaceId: "right", location: "explorer" }]);
  assert.equal(current("left"), second);
  back("right");
  assert.equal(current("right").path, "other.md");
  back("left");
  assert.equal(current("left").restoreY, 238);
  assert.equal(current("left").path, "docs/one.md");
  assert.equal(current("right").path, "other.md");
  nav.registerPanelOpener(null);
  assert.equal(nav.previewFor("left"), null);
  assert.equal(nav.previewFor("right"), null);
  assert.equal(open("left", "a.md"), false);
});

test("In-file anchors reuse a single reader, even for an absolute sandbox URL", () => {
  const { nav, open, current, follow } = navigation();
  open("ws", "guides/a.md");
  const start = current("ws");
  follow("ws", "#usage");
  assert.equal(current("ws").anchor, "usage");
  assert.notEqual(current("ws").seq, start.seq);
  follow("ws", "sandbox:/C:/project/guides/a.md#L88");
  assert.equal(current("ws").path, "guides/a.md:88");
  follow("ws", "sandbox:/C:/project/guides/a.md#Quick%20start");
  assert.equal(current("ws").anchor, "quick start");
  assert.equal(current("ws").fileId, start.fileId);
  assert.equal(nav.previewFor("ws").trail.length, 0);
  follow("ws", "sandbox:/C:/project/guides/long%20name.md#next");
  assert.equal(current("ws").path, "C:/project/guides/long name.md");
  assert.equal(current("ws").anchor, "next");
  assert.notEqual(current("ws").fileId, start.fileId);
  assert.equal(nav.previewFor("ws").trail.length, 1);
});

test("Old callbacks and invalid paths cannot replace the file the reader just chose", () => {
  const { nav, open, current, follow } = navigation();
  open("ws", "a.md");
  const first = current("ws");
  follow("ws", "other.md");
  open("ws", "b.md");
  const shown = current("ws");
  nav.followFileLink("ws", first, "unexpected.md", 200);
  nav.previousFile("ws", first);
  for (const src of [
    "https://example.test/x",
    "sandbox://server/x",
    "%2F%2Fhost/share.md",
    "%00bad.md",
    "folder/",
  ])
    follow("ws", src);
  assert.equal(current("ws"), shown);
  assert.equal(nav.previewFor("ws").trail.length, 0);
  open("ws", "b.md");
  assert.notEqual(current("ws").fileId, shown.fileId);
});
