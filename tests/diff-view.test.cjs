const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function load(file, mocks = {}) {
  const module = { exports: {} };
  const js = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  new Function("exports", "require", "module", js)(module.exports, name => {
    if (name in mocks) return mocks[name];
    if (name.startsWith(".")) {
      const tsFile = path.resolve(path.dirname(file), name + ".ts");
      return load(fs.existsSync(tsFile) ? tsFile : tsFile + "x", mocks);
    }
    return require(name);
  }, module);
  return module.exports;
}
const { sideBySideRows, countDiffLines, diffLineNumbers, gitChangeSummary } = load(path.resolve(__dirname, "../client/components/diff-text.ts"));
const { fileHighlightLanguage } = load(path.resolve(__dirname, "../shared/highlight-languages.ts"));

test("Git tool headers show files when shortstat has no line changes", () => {
  assert.equal(gitChangeSummary(" icon.png | Bin 24 -> 32 bytes\n 1 file changed, 0 insertions(+), 0 deletions(-)\n"), "1 file");
  assert.equal(gitChangeSummary("2 files changed"), "2 files");
  assert.deepEqual(gitChangeSummary("1 file changed, 1 insertion(+)"), { added: 1, removed: 0 });
  assert.deepEqual(gitChangeSummary("2 files changed, 3 deletions(-)"), { added: 0, removed: 3 });
  assert.deepEqual(gitChangeSummary("2 files changed, 19 insertions(+), 1 deletion(-)"), { added: 19, removed: 1 });
  assert.equal(gitChangeSummary("nothing to commit"), undefined);
});

test("Split diff pairs replacements, mirrors context, and leaves missing sides blank", () => {
  assert.deepEqual(sideBySideRows(["@@ -1,3 +1,4 @@", " context", "-old", "+new", "+extra", " end"]), [
    { header: 0 }, { old: 1, new: 1 }, { old: 2, new: 3 }, { old: undefined, new: 4 }, { old: 5, new: 5 },
  ]);
  assert.deepEqual(sideBySideRows(["--- a/x", "+++ b/x", "@@ -1 +1 @@", "-old", "+new", "@@ -9 +9 @@", "+added"]), [
    { header: 0 }, { header: 1 }, { header: 2 }, { old: 3, new: 4 }, { header: 5 }, { old: undefined, new: 6 },
  ]);
});

test("Multiple files share header detection, even when changed code looks like a file header", () => {
  const lines = [
    "--- a/one.txt", "+++ b/one.txt", "@@ -8 +9 @@", "--- old label", "+++ new label",
    "diff --git a/two b/two", "index abc..xyz", "--- a/two", "+++ b/two", "@@ -6,0 +7 @@", "+content",
  ];
  assert.deepEqual(countDiffLines(lines.join("\n")), { added: 2, removed: 1 });
  const numbers = diffLineNumbers(lines);
  assert.deepEqual(numbers[3], { oldLine: 8, newLine: null });
  assert.deepEqual(numbers[4], { oldLine: null, newLine: 9 });
  for (const header of numbers.slice(5, 10)) assert.deepEqual(header, { oldLine: null, newLine: null });
  assert.deepEqual(numbers[10], { oldLine: null, newLine: 7 });
  assert.deepEqual(sideBySideRows(lines)[3], { old: 3, new: 4 });
  const ui = renderer();
  ui.render({ code: lines.join("\n") });
  assert.deepEqual(ui.request().diffBodyCode.split("\n"), ["", "", "", "-- old label", "++ new label", "", "", "", "", "", "content"]);
});

function nodes(value) {
  if (Array.isArray(value)) return value.flatMap(nodes);
  return value && typeof value === "object" && value.props ? [value, ...nodes(value.props.children)] : [];
}
function renderer(result = {}, copyState = {}) {
  let state = [], cursor = 0, request, copiedText, searchable;
  const fold = { folded: true, open: false, setOpen(open) { fold.open = open; fold.folded = !open; } };
  const { planFold } = load(path.resolve(__dirname, "../client/fold.ts"));
  const mocks = {
    react: { Fragment: require("react").Fragment, useState: initial => { const i = cursor++; state[i] ??= initial; return [state[i], value => state[i] = value]; }, useMemo: fn => fn(), useCallback: fn => fn, useEffect() {} },
    "react-native": { View: "View", Text: "Text", Pressable: "Button", Modal: "Modal", ScrollView: "ScrollView", Platform: { OS: "web" }, StyleSheet: { create: x => x } },
    "./use-copy": { useCopy: text => ({ copy: () => { copiedText = text; }, ...copyState }) },
    "./reduced-motion": { useReducedMotion: () => true },
    "./markdown/link-style": {}, "./glyph": { Glyph: "Glyph" }, "./frosted": {}, "./view-props": { surfaceProps: () => ({}) }, "./glow": {}, "./motion": { Pop: "Pop" },
    "./theme-tokens": { radius: { card: 12, block: 8, chip: 5 }, spacing: { xs: 4, sm: 8, card: 12 }, cardMetrics: { caption: 11 } },
    "./file-type-logo": { detectFileType: () => "generic", FileTypeLogo: "Logo" }, "./selection": {}, "./selection-actions": {},
    "../highlight": { useHighlightedLines: input => { request = input; return result; } }, "../output-paths": {}, "../fold": { planFold, useFold: text => { searchable = text; return fold; } }, "./fold-bar": { FoldBar: "Fold" },
  };
  const { SyntaxHighlightBlock } = load(path.resolve(__dirname, "../client/components/syntax-highlight.tsx"), mocks);
  const tokens = { fs: x => x, syntax: {}, foreground: "neutral", foregroundMuted: "muted", success: "green", danger: "red", surface0: "#181818", surface1: "rgba(255,255,255,0.03)" };
  return {
    request: () => request, copiedText: () => copiedText, searchable: () => searchable,
    render(props = {}) {
      cursor = 0;
      return SyntaxHighlightBlock({ code: "@@ -1 +1 @@\n-old\n+new", language: "diff", filename: "App.cs", tokens, ...props });
    },
  };
}

test("Compact commands keep one copy action and the complete searchable command", () => {
  const ui = renderer();
  const code = "$ echo first\r\n  echo second";
  const command = ui.render({ command: true, compact: true, filename: undefined, language: "bash", code });
  const buttons = nodes(command).filter(n => n.props.accessibilityLabel === "Copy code");
  assert.equal(buttons.length, 1);
  buttons[0].props.onPress();
  assert.equal(ui.copiedText(), code);
  assert.equal(ui.searchable(), code);
});

test("Diff body keeps source tokens instead of monochrome diff tokens", () => {
  const ui = renderer({ lines: [[], [{ text: "-old", color: "all-red" }], [{ text: "+new", color: "all-green" }]], diffLines: [[], [{ text: "old", color: "keyword" }], [{ text: "new", color: "string" }]] });
  const props = { code: "@@ -1,4 +1,4 @@\n-old\n+new\n a\n b\n c", maxLines: 1 };
  const first = ui.render(props);
  assert.equal(ui.request().code, "@@ -1,4 +1,4 @@");
  assert.equal(ui.request().diffBodyCode, "");
  nodes(first).find(n => n.type === "Button" && n.props.accessibilityLabel === "Open fullscreen diff").props.onPress();
  const modal = nodes(ui.render(props)).find(n => n.type === "Modal");
  assert.equal(modal.props.animationType, "none", "Fullscreen respects reduced motion");
  assert.equal(modal.props.children.props.style.backgroundColor, "#181818", "Fullscreen has an opaque theme base");
  assert.equal(nodes(modal).filter(n => n.type === "Button" && n.props.accessibilityLabel === "Close fullscreen diff").length, 1);
  assert.ok(!nodes(modal).some(n => n.props.dataSet?.ompfrost), "Fullscreen does not reuse a translucent frosted card");
  const colors = nodes(modal).flatMap(n => [].concat(n.props.style || []).map(s => s?.color));
  assert.ok(colors.includes("keyword")); assert.ok(colors.includes("string"));
  assert.ok(!colors.includes("all-red")); assert.ok(!colors.includes("all-green"));
  assert.equal(ui.request().diffBodyCode, "\nold\nnew\na\nb\nc");
  assert.ok(!nodes(modal).some(n => n.type === "Fold"));
  assert.ok(nodes(ui.render(props)).some(n => n.type === "Fold"), "Chat block remains folded behind fullscreen");
  modal.props.onRequestClose();
  assert.ok(!nodes(ui.render(props)).some(n => n.type === "Modal"));
  assert.equal(ui.request().code, "@@ -1,4 +1,4 @@");
});

test("Unknown files request neutral source tokens instead of falling back to diff grammar", () => {
  const ui = renderer({ lines: [[], [{ text: "-old", color: "all-red" }], [{ text: "+new", color: "all-green" }]], diffLines: [[], [{ text: "old", color: null }], [{ text: "new", color: null }]] });
  ui.render({ filename: "notes.unknown" });
  assert.equal(ui.request().diffBodyCode, "\nold\nnew");
});

test("A 5000-line file sends only the 30 visible rows, while find and copy retain the exact source", () => {
  const ui = renderer();
  const lines = Array.from({ length: 5000 }, (_, i) => `const row${i + 1} = ${i};`);
  const props = { code: lines.join("\r\n") + "\r\n", filename: "demo.ts", language: undefined, maxLines: 30 };
  const first = nodes(ui.render(props));
  assert.equal(ui.request().code, lines.slice(0, 30).join("\r\n"));
  assert.equal(ui.request().language, "typescript");
  assert.equal(ui.searchable(), props.code);
  first.find(n => n.props.accessibilityLabel === "Copy code").props.onPress();
  assert.equal(ui.copiedText(), props.code);
  const bar = first.find(n => n.type === "Fold");
  assert.equal(bar.props.hidden, 4970);
  bar.props.onPress();
  const expanded = nodes(ui.render(props));
  assert.equal(ui.request(), null, "over-limit full source must not go to daemon");
  assert.ok(expanded.some(n => n.props.children === lines.at(-1)));
});

test("Only Copy changes tone on clipboard success or failure", () => {
  for (const [status, color] of [["copied", "green"], ["failed", "red"]]) {
    const ui = renderer({}, { [status]: true });
    const text = nodes(ui.render()).filter(n => n.type === "Text");
    const tone = label => Object.assign({}, ...[text.find(n => n.props.children === label).props.style].flat()).color;
    assert.equal(tone("Side by side"), "muted");
    assert.equal(tone("Fullscreen"), "muted");
    assert.equal(tone(status === "copied" ? "Copied" : "Failed"), color);
  }
});

test("Large old and new numbers stay aligned in both layouts", () => {
  const ui = renderer();
  const props = { code: "@@ -12345 +34567 @@\n-a\n+b", showLineNumbers: true };
  for (const split of [false, true]) {
    const all = nodes(ui.render(props));
    const numbers = all.filter(n => n.props.children === 12345 || n.props.children === 34567);
    assert.equal(numbers.length, 2);
    for (const number of numbers) {
      assert.ok(number.props.style.width >= 45);
      assert.equal(number.props.style.lineHeight, 18);
    }
    if (!split) all.find(n => n.props.accessibilityLabel === "Switch to side by side diff").props.onPress();
  }
});

test("Only the code rows scroll sideways when split columns cannot fit their numbers", () => {
  const ui = renderer();
  const props = { code: "@@ -12345 +34567 @@\n-a\n+b", showLineNumbers: true };
  const layout = () => {
    const rows = nodes(ui.render(props)).find(n => typeof n.type === "function" && n.props.minWidth);
    return rows.type(rows.props);
  };
  nodes(ui.render(props)).find(n => n.props.accessibilityLabel === "Switch to side by side diff").props.onPress();
  layout().props.onLayout({ nativeEvent: { layout: { width: 180 } } });
  const narrow = layout();
  assert.ok(nodes(narrow).some(n => n.type === "ScrollView" && n.props.horizontal));
  assert.ok(!nodes(narrow).some(n => n.type === "Button"));
  narrow.props.onLayout({ nativeEvent: { layout: { width: 600 } } });
  assert.ok(!nodes(layout()).some(n => n.type === "ScrollView"));
});

test("An explicit text block or overlong line needs no token request", () => {
  const ui = renderer();
  ui.render({ code: "hello", language: "text" });
  assert.equal(ui.request(), null);
  ui.render({ code: "x".repeat(1001), language: "typescript" });
  assert.equal(ui.request(), null);
  ui.render({ code: "int n = 1;", language: undefined, filename: "src/Count.cs" });
  assert.equal(ui.request().language, "csharp");
});

test("Installed C#, Razor and Java grammars preserve multiple source colours", async () => {
  const { createHighlighterCore } = await import("@shikijs/core");
  const { createJavaScriptRegexEngine } = await import("@shikijs/engine-javascript");
  const highlighter = await createHighlighterCore({ themes: [import("@shikijs/themes/github-dark-default")],
    langs: [import("@shikijs/langs/csharp"), import("@shikijs/langs/razor"), import("@shikijs/langs/java")],
    engine: createJavaScriptRegexEngine({ forgiving: true }) });
  try {
    for (const [filename, code] of [["C:\\src\\App.CS", 'public string Name = "hello";'], ["Page.razor", '<h1 class="title">Hello</h1>'], ["Page.cshtml", '<div class="item">Text</div>'], ["App.java", 'public class App { String name = "hello"; }']]) {
      const lang = fileHighlightLanguage(filename);
      const { tokens } = highlighter.codeToTokens(code, { lang, theme: "github-dark-default" });
      assert.ok(new Set(tokens.flat().map(t => t.color)).size > 1, filename);
    }
    assert.equal(fileHighlightLanguage("unknown.blob"), null);
  } finally { highlighter.dispose(); }
});
