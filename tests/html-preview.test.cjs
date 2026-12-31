const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("fs"),
  ts = require("typescript");
function load(file, resolve = require) {
  const m = { exports: {} };
  new Function(
    "exports",
    "require",
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
  )(m.exports, resolve);
  return m.exports;
}
const html = load("client/html-preview.tsx", (n) =>
  n === "@getpaseo/plugin/client/ui" ? {} : require(n),
);
test("HTML preview uses an opaque script sandbox with constrained resources and preserves source", () => {
  const source = "<style>h1{color:red}</style><h1>Preview</h1><script>window.test=1</script>",
    frame = html.HtmlPreview({ html: source });
  assert.equal(frame.type, "iframe");
  assert.equal(frame.props.sandbox, "allow-scripts");
  assert.equal(frame.props.referrerPolicy, "no-referrer");
  assert.ok(frame.props.srcDoc.endsWith(source));
  assert.ok(frame.props.srcDoc.includes("connect-src 'none'"));
  assert.ok(frame.props.srcDoc.includes("frame-src 'none'"));
  assert.equal(frame.props.sandbox.includes("allow-same-origin"), false);
  assert.equal(frame.props.sandbox.includes("allow-top-navigation"), false);
});
function panel(platform = "web", frame) {
  let cursor = 0,
    slots = [],
    effects = [],
    dirty = true,
    tree;
  const text = "<!doctype html><h1>Original HTML</h1><script>test()</script>";
  const react = {
    useState(value) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = value;
      return [
        slots[i],
        (v) => {
          const next = typeof v === "function" ? v(slots[i]) : v;
          if (!Object.is(next, slots[i])) {
            slots[i] = next;
            dirty = true;
          }
        },
      ];
    },
    useRef(value) {
      const i = cursor++;
      return slots[i] ?? (slots[i] = { current: value });
    },
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
    useSyncExternalStore: (_, read) => read(),
    useEffect(fn, deps) {
      const i = cursor++,
        old = slots[i];
      if (!old || deps.some((v, j) => !Object.is(v, old.deps[j]))) {
        slots[i] = { deps };
        effects.push(() => {
          old?.cleanup?.();
          slots[i].cleanup = fn();
        });
      }
    },
  };
  const read = async () => ({ text, reason: null });
  const navigation = load("client/file-navigation.ts", () => ({}));
  const mod = load("client/file-preview.tsx", (n) =>
    n === "./file-navigation"
      ? navigation
      : n === "./file-link"
        ? { displayPath: (s) => s }
        : n === "./components/panel-ui"
          ? {
              panelText: () => ({}),
              Panel: "Panel",
              PanelHeader: "Header",
              PanelButton: "Button",
              Actions: "Actions",
              PanelState: "State",
            }
          : n === "react"
            ? react
            : n === "react-native"
              ? { View: "View", Text: "Text", Pressable: "Button", Platform: { OS: platform } }
              : n === "react/jsx-runtime"
                ? require(n)
                : n === "@getpaseo/plugin/client"
                  ? { useRpc: () => read }
                  : n === "@getpaseo/plugin/client/react-native"
                    ? { ScrollView: "Scroll" }
                    : n === "./html-preview"
                      ? {
                          HtmlPreview: "Html",
                          NativeHtmlFrame: frame,
                          htmlPreviewDocument: html.htmlPreviewDocument,
                        }
                      : n === "../shared/document-rpc"
                        ? { documentKind: () => null }
                        : n === "./components/theme-tokens"
                          ? { buildThemeTokens: () => ({ fs: (n) => n }), radius: {} }
                          : n === "./image-file"
                            ? { isImagePath: () => false, useImageFile: () => null }
                            : n === "./preferences"
                              ? { useEnhancerPreferences: () => ({ previewOutsideProject: false }) }
                              : n === "../shared/file-rpc"
                                ? {
                                    stripSelector: (s) => s,
                                    lineSelector: () => null,
                                    MAX_PREVIEW_BYTES: 1048576,
                                  }
                                : n === "./components/syntax-highlight"
                                  ? { SyntaxHighlightBlock: "Syntax" }
                                  : {},
  );
  mod.registerPanelOpener(() => {});
  mod.openFilePreview("workspace", "C:/project", "page.html");
  function nodes(n = tree) {
    if (Array.isArray(n)) return n.flatMap((node) => nodes(node));
    if (!n || typeof n !== "object") return [];
    return [
      n,
      ...[n.props?.children]
        .flat(Infinity)
        .filter((x) => x !== undefined)
        .flatMap((x) => nodes(x)),
    ];
  }
  return {
    async flush() {
      for (let i = 0; i < 20; i++) {
        if (dirty) {
          dirty = false;
          cursor = 0;
          effects = [];
          const panel = mod.FilePreviewPanel({ theme: { colors: {} }, workspaceId: "workspace" });
          const open = panel.props.children;
          tree = open.type(open.props);
          const body = tree.props.children.at(-1);
          if (typeof body.type === "function") tree = [tree, body.type(body.props)];
          for (const effect of effects) effect();
        }
        await new Promise((r) => setImmediate(r));
        if (!dirty) return;
      }
      throw Error("render loop");
    },
    nodes,
    text,
    async toggle(label) {
      const b = nodes().find((n) => n.props?.accessibilityLabel === label);
      assert.ok(b);
      b.props.onPress();
      await this.flush();
    },
  };
}
test("HTML panel toggles source/render/source without altering the file text", async () => {
  const p = panel();
  await p.flush();
  assert.ok(p.nodes().some((n) => n.type === "Syntax" && n.props.code === p.text));
  await p.toggle("Render preview");
  assert.ok(p.nodes().some((n) => n.type === "Html" && n.props.html === p.text));
  await p.toggle("Show raw source");
  assert.ok(p.nodes().some((n) => n.type === "Syntax" && n.props.code === p.text));
});
test("Native clients retain HTML source without an unusable render button", async () => {
  const p = panel("ios");
  await p.flush();
  assert.ok(p.nodes().some((n) => n.type === "Syntax" && n.props.code === p.text));
  assert.equal(
    p.nodes().some((n) => n.props?.accessibilityLabel === "Render preview"),
    false,
  );
});

for (const os of ["ios", "android"]) {
  test(
    os + " previews HTML in the host sandbox and returns to source if loading fails",
    async () => {
      const p = panel(os, "Sandbox");
      await p.flush();
      await p.toggle("Render preview");
      const frame = p.nodes().find((node) => node.type === "Sandbox");
      assert.equal(frame.props.html, html.htmlPreviewDocument(p.text));
      assert.equal(frame.props.onMessage, undefined);
      assert.equal(frame.props.csp, undefined);
      frame.props.onError({ type: "load" });
      await p.flush();
      assert.ok(p.nodes().some((node) => node.type === "Syntax" && node.props.code === p.text));
    },
  );
}
