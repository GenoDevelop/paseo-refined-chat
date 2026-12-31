const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const moduleUnderTest = { exports: {} };
const js = ts.transpileModule(fs.readFileSync(require.resolve("../client/components/ios-selectable-prose.tsx"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
function markdownModule(name, imports = {}) {
  const target = {};
  const code = ts.transpileModule(fs.readFileSync("client/components/markdown/" + name + ".ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("exports", "require", code)(target, id => imports[id] || {});
  return target;
}
const styles = markdownModule("link-style", { "react-native": { Platform: { OS: "ios" } }, "../glyph": { BRAND_PATHS: { GitHub: {d:""} } } });
const support = {
  "./markdown/hex-color": markdownModule("hex-color"),
  "./markdown/file-path": markdownModule("file-path", { "./link-style": styles }),
  "react/jsx-runtime": require("react/jsx-runtime"),
};
new Function("exports", "require", "module", js)(moduleUnderTest.exports, name => support[name] || {}, moduleUnderTest);
test("The iOS selectable prose view leaves nested files and color actions to Refined Chat", () => {
  for (const [kind, text] of [["codeSpan", "app.ts:42"], ["codeSpan", "README.md"], ["text", "Color #abc"], ["codeSpan", "#abcdef"]]) {
    const spans = [{kind: "strong", spans: [{kind, text}]}];
    assert.equal(moduleUnderTest.exports.selectableProseMarkdown(spans), null);
  }
  assert.equal(styles.labelMisleads("github.com", "https://other.example/"), true);
  assert.equal(styles.labelMisleads("github.com", "https://docs.github.com/"), false);
});
const { findNativeProse } = moduleUnderTest.exports;
test("Headings, lists and quotes can join prose while interactive and unsupported blocks remain boundaries", () => {
  const { isSelectableProseBlock } = moduleUnderTest.exports;
  const spans = [{ kind: "text", text: "Section" }];
  for (const block of [
    { kind: "heading", level: 2, spans }, { kind: "paragraph", spans },
    { kind: "quote", paragraphs: [spans] },
    { kind: "list", items: [{ spans, depth: 0, ordered: true, index: 1 }] },
  ]) assert.equal(isSelectableProseBlock(block), true);
  for (const block of [
    { kind: "code", code: "test", language: "ts" }, { kind: "table" }, { kind: "image" },
    { kind: "list", items: [{ spans, checked: true }] },
    { kind: "heading", spans: [{ kind: "link", href: "https://example.com", spans }] },
    { kind: "quote", paragraphs: [[{ kind: "codeSpan", text: "src/file.ts" }]] },
  ]) assert.equal(isSelectableProseBlock(block), false);
});
test("Clipboard notifications reset every selection without reading contents or menu labels", () => {
  const { subscribeClipboardSelectionReset, clipboardSelectionSnapshot } = moduleUnderTest.exports;
  const previous = globalThis.expo;
  let event, changed, registrations = 0, removals = 0, first = 0, second = 0;
  globalThis.expo = { modules: { ExpoClipboard: {
    addListener(name, callback) { registrations++; event = name; changed = callback; return { remove() { removals++; } }; },
    getStringAsync() { throw new Error("Must not read clipboard contents"); },
  } } };
  try {
    const stopFirst = subscribeClipboardSelectionReset(() => first++);
    const stopSecond = subscribeClipboardSelectionReset(() => second++);
    assert.equal(registrations, 1);
    assert.equal(event, "onClipboardChanged");
    const before = clipboardSelectionSnapshot();
    changed();
    assert.equal(clipboardSelectionSnapshot(), before + 1);
    assert.equal(first, 1); assert.equal(second, 1);
    stopFirst(); assert.equal(removals, 0);
    stopSecond(); assert.equal(removals, 1);
  } finally { globalThis.expo = previous; }
  const stopUnavailable = subscribeClipboardSelectionReset(() => {});
  stopUnavailable();
});
test("Paragraphs containing formatting and inline code remain eligible for selection", () => {
  const { selectableProseMarkdown } = moduleUnderTest.exports;
  assert.equal(selectableProseMarkdown([
    { kind: "text", text: "Dev (" }, { kind: "codeSpan", text: "running" }, { kind: "text", text: ")." },
  ]), "Dev \\(` running `\\)\\.");
  assert.equal(selectableProseMarkdown([{ kind: "strong", spans: [{ kind: "emphasis", spans: [{ kind: "text", text: "Ready" }] }] }]), "***Ready***");
  assert.equal(selectableProseMarkdown([{ kind: "codeSpan", text: "a`b" }]), "`` a`b ``");
  assert.equal(selectableProseMarkdown([{ kind: "codeSpan", text: "src/app.ts" }]), null);
  assert.equal(selectableProseMarkdown([{ kind: "link", href: "https://example.com", spans: [] }]), null);
});
test("Probe captures only its native subtree, retaining its schema but no host event handlers", () => {
  const props = { markdown: "Selection probe", markdownStyle: { paragraph: { color: "black" } }, selectable: true,
    onLinkPress() {}, onLayout() {}, children: "private", nativeID: "host-id" };
  const Wrapper = () => null;
  const found = findNativeProse({ child: { type: () => {}, child: { type: Wrapper, memoizedProps: props } } });
  assert.equal(found.type, Wrapper);
  assert.equal(findNativeProse({ child: { type: "EnrichedMarkdown", memoizedProps: props } }), null, "Do not clone native leaves that require generated block slots");
  assert.equal(found.props.markdownStyle, props.markdownStyle);
  assert.equal(found.props.selectable, true);
  assert.ok(!("onLinkPress" in found.props));
  assert.ok(!("children" in found.props));
  assert.equal(findNativeProse({ sibling: { type: Wrapper, memoizedProps: props } }), null);
  const cycle = {}; cycle.child = cycle;
  assert.equal(findNativeProse(cycle), null);
});
