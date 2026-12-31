const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

// One document with two independent chat panes, each with a sibling composer.
// The tests call the actual bar handlers. All DOM and host state is local to the test.
function fixture() {
  const document = new EventTarget();
  const window = Object.assign(new EventTarget(), { setTimeout, clearTimeout, innerWidth: 1000 });
  class Element extends EventTarget {
    constructor(kind) {
      super();
      this.kind = kind;
      this.value = "";
      this.nodeType = 1;
      this.isConnected = true;
      this.style = { setProperty() {} };
      this.dataset = {};
      this.children = [];
    }
    child(kind) {
      return this.appendChild(new Element(kind));
    }
    appendChild(child) {
      this.children.push(child);
      child.parentElement = this;
      return child;
    }
    append(...children) {
      children.forEach((child) => this.appendChild(child));
    }
    attachShadow() {
      return this.child("shadow");
    }
    setAttribute() {}
    remove() {
      this.isConnected = false;
    }
    getClientRects() {
      return this.hidden ? [] : [this.getBoundingClientRect()];
    }
    getBoundingClientRect() {
      return { top: 0, bottom: 20, width: 120, height: 20, right: 480 };
    }
    matches(selector) {
      if (selector.includes("agent-chat-scroll")) return this.kind === "chat";
      if (selector.includes("data-composer-input")) return this.kind === "composer";
      if (selector === "[data-bcselection]") return this.kind === "surface";
      if (selector === "[data-bccode]") return this.kind === "code";
      if (selector.includes("p, li")) return this.kind === "code";
      return false;
    }
    closest(selector) {
      return this.matches(selector) ? this : (this.parentElement?.closest(selector) ?? null);
    }
    querySelectorAll(selector) {
      return this.children.flatMap((child) => [
        ...(child.matches(selector) ? [child] : []),
        ...child.querySelectorAll(selector),
      ]);
    }
    contains(node) {
      return this === node || this.children.some((child) => child.contains(node));
    }
    focus() {
      document.activeElement = this;
    }
    select() {}
    scrollIntoView() {
      this.scrolled = true;
    }
  }
  class Composer extends Element {
    constructor() {
      super("composer");
      this.value = "";
      this.setSelectionRange(0, 0);
    }
    set value(value) {
      this.draft = value;
    }
    get value() {
      return this.draft;
    }
    setSelectionRange(start, end) {
      this.selectionStart = start;
      this.selectionEnd = end;
    }
  }
  class Text {
    constructor(parent, data) {
      this.parentElement = parent;
      this.data = data;
    }
  }
  document.head = new Element("head");
  document.body = new Element("body");
  document.createElement = (kind) => new Element(kind);
  document.getElementById = () => null;
  document.querySelectorAll = (selector) => document.body.querySelectorAll(selector);
  document.createTreeWalker = (chat) => {
    const nodes = [...chat.nodes];
    return { nextNode: () => nodes.shift() };
  };
  document.createRange = () => ({
    setStart(node, offset) {
      this.startContainer = node;
      this.startOffset = offset;
    },
    setEnd(node, offset) {
      this.endContainer = node;
      this.endOffset = offset;
    },
    getBoundingClientRect: () => ({ bottom: 10 }),
  });
  function pane() {
    const panel = document.body.child("panel");
    const chat = panel.child("chat");
    const code = chat.child("surface").child("code");
    chat.nodes = ["a.b", " ", "test", " a.b test"].map((value) => new Text(code, value));
    const addComposer = () => panel.appendChild(new Composer());
    return { chat, input: addComposer(), addComposer, code };
  }
  const left = pane(),
    right = pane();
  const select = (code, text) => {
    window.getSelection = () => ({
      rangeCount: 1,
      anchorNode: code,
      focusNode: code,
      toString: () => text,
      getRangeAt: () => ({
        commonAncestorContainer: code,
        getClientRects: () => code.getClientRects(),
      }),
    });
  };
  const frames = new Map(),
    highlights = new Map(),
    cleanups = [];
  let id = 0;
  const env = {
    document,
    window,
    Element,
    Text,
    Node: Object.assign(Element, { ELEMENT_NODE: 1 }),
    HTMLTextAreaElement: Composer,
    NodeFilter: { SHOW_TEXT: 4 },
    CSS: { highlights },
    Highlight: class extends Set {
      constructor(...ranges) {
        super(ranges);
      }
    },
    getComputedStyle: () => ({ backgroundColor: "rgb(0,0,0)" }),
    requestAnimationFrame(fn) {
      frames.set(++id, fn);
      return id;
    },
    cancelAnimationFrame(key) {
      frames.delete(key);
    },
  };
  const flush = () => {
    for (const [key, fn] of frames) {
      frames.delete(key);
      fn();
    }
  };
  const react = {
    useRef(current) {
      return { current };
    },
    useEffect(effect) {
      const cleanup = effect();
      if (cleanup) cleanups.push(cleanup);
    },
  };
  const host = { copyText: () => Promise.reject(new Error("denied")) };
  const mocks = {
    react,
    "react-native": { Platform: { OS: "web" } },
    "@getpaseo/plugin/client/react-native": host,
    "./theme-tokens": { radius: {}, domFontStack() {}, uiFontFamily() {} },
    "../preferences": { getEnhancerPreferences: () => ({ assistantMarkdown: true }) },
  };
  function load(file) {
    const js = ts.transpileModule(
      fs.readFileSync(path.join(__dirname, "../client", file), "utf8"),
      {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      },
    ).outputText;
    const exports = {};
    new Function("exports", "require", ...Object.keys(env), js)(
      exports,
      (name) => mocks[name],
      ...Object.values(env),
    );
    return exports;
  }
  mocks["./chat-pane"] = mocks["./components/chat-pane"] = load("components/chat-pane.ts");
  const fold = (mocks["../fold"] = load("fold.ts"));
  function block({ code }) {
    const state = [];
    function render() {
      let cursor = 0;
      const effect = react.useEffect;
      if (state.length) react.useEffect = () => {}; // Stable dependencies on rerender.
      react.useState = (value) => {
        const index = cursor++;
        state[index] ??= value;
        return [
          state[index],
          (next) => {
            state[index] = next;
          },
        ];
      };
      const result = fold.useFold("a.b  test", fold.planFold(20, 10, "head"));
      react.useEffect = effect;
      return result;
    }
    const result = render();
    result.foldRef.current = code;
    return {
      get open() {
        return render().open;
      },
      setOpen: result.setOpen,
    };
  }
  function selectionBar() {
    load("components/selection-actions.ts").useSelectionActions({}, true);
    return document.body.children.at(-1).children[0].children.at(-1).children;
  }
  function findBar() {
    cleanups.push(load("components/chat-find.ts").installChatFind());
    return document.body.children.at(-1).children;
  }
  return {
    left,
    right,
    block,
    findBar,
    selectionBar,
    appendQuote: load("components/selection-actions.ts").appendQuote,
    select,
    window,
    host,
    flush,
    highlights,
    cleanup() {
      cleanups.reverse().forEach((fn) => fn());
    },
  };
}

function press(element, key, ctrlKey = false) {
  element.dispatchEvent(Object.assign(new Event("keydown"), { key, ctrlKey }));
}

test("Phone quotes preserve the target draft, indentation and nested fences", (t) => {
  const f = fixture();
  t.after(f.cleanup);
  const draft = {prompt:"existing",setPrompt(text){this.prompt=text;}};
  assert.equal(f.appendQuote([], "absent",false),false);
  assert.equal(f.appendQuote([draft,draft], "ambiguous",false),false);
  assert.equal(f.appendQuote([draft], "   ",true),false);
  assert.equal(draft.prompt,"existing");
  assert.equal(f.appendQuote([draft],"first\nsecond",false),true);
  assert.equal(draft.prompt,"existing\n\n> first\n> second\n\n");
  assert.equal(f.appendQuote([draft],"  x\n```",true),true);
  assert.equal(draft.prompt,"existing\n\n> first\n> second\n\n````\n  x\n```\n````\n\n");
  assert.equal(f.appendQuote([{prompt:"",setPrompt(){throw Error("closed");}}],"copy",false),false);
});

test("Find only opens the addressed chat, preserves manual choices and cancels obsolete queries", (t) => {
  const f = fixture();
  t.after(f.cleanup);
  const a = f.block(f.left),
    b = f.block(f.right);
  const [input, count] = f.findBar();
  f.right.input.focus();
  press(f.window, "f", true);
  const search = (value) => {
    input.value = value;
    input.dispatchEvent(new Event("input"));
  };
  search("a.b test");
  f.flush();
  assert.equal(a.open, false);
  assert.equal(b.open, true);
  assert.equal(count.textContent, "1 of 2");
  assert.equal(f.left.code.scrolled, undefined);
  assert.equal(f.right.code.scrolled, true);
  press(input, "Enter");
  f.flush();
  assert.equal(count.textContent, "2 of 2");
  search("elsewhere");
  f.flush();
  assert.equal(b.open, false);
  search("a.b test");
  f.flush();
  b.setOpen(false);
  press(input, "Enter");
  f.flush();
  assert.equal(b.open, false, "Next must not reopen an explicitly closed match");
  search("test");
  f.flush();
  assert.equal(b.open, true, "A new search must reveal a different match in that same block");
  b.setOpen(true);
  search("pending");
  press(input, "Escape");
  f.flush();
  assert.equal(f.highlights.size, 0);
  assert.equal(a.open, false);
  assert.equal(b.open, true, "Closing Find must preserve a manual expansion");
});

test("Moving Find to another conversation restores the first immediately and clearing restores the second", (t) => {
  const f = fixture();
  t.after(f.cleanup);
  const a = f.block(f.left),
    b = f.block(f.right);
  const [input] = f.findBar();
  f.left.input.focus();
  press(f.window, "f", true);
  input.value = "a.b";
  input.dispatchEvent(new Event("input"));
  f.flush();
  assert.ok(a.open && !b.open);
  f.right.input.focus();
  press(f.window, "f", true);
  assert.equal(a.open, false);
  f.flush();
  assert.ok(!a.open && b.open);
  input.value = "a";
  input.dispatchEvent(new Event("input"));
  f.flush();
  assert.ok(!a.open && !b.open);
});

test("Add to chat inserts indented code into the selected pane, falls back when ambiguous", async (t) => {
  const f = fixture();
  t.after(f.cleanup);
  const [, add] = f.selectionBar();
  f.left.input.value = "other draft";
  f.select(f.right.code, "    return 42;");
  add.dispatchEvent(new Event("click"));
  assert.equal(add.textContent, "Added");
  assert.equal(f.left.input.value, "other draft");
  assert.equal(f.right.input.value, "```\n    return 42;\n```\n\n");
  f.right.input.hidden = true;
  let copied;
  f.host.copyText = async (text) => {
    copied = text;
  };
  add.dispatchEvent(new Event("click"));
  await Promise.resolve();
  assert.equal(add.textContent, "Copied instead");
  assert.equal(copied, "    return 42;");
  assert.equal(f.left.input.value, "other draft");
  f.right.input.hidden = false;
  const second = f.right.addComposer();
  add.dispatchEvent(new Event("click"));
  await Promise.resolve();
  assert.equal(add.textContent, "Copied instead");
  assert.equal(second.value, "");
  assert.equal(f.right.input.value, "```\n    return 42;\n```\n\n");
});

test("Clipboard success waits for the host, failures are visible and stale results are ignored", async (t) => {
  const f = fixture();
  t.after(f.cleanup);
  const [copy, add] = f.selectionBar();
  f.select(f.left.code, "  line");
  let finish;
  f.host.copyText = () =>
    new Promise((resolve) => {
      finish = resolve;
    });
  copy.dispatchEvent(new Event("click"));
  assert.equal(copy.textContent, "Copy");
  f.host.copyText = async () => {
    throw new Error("denied");
  };
  f.left.input.readOnly = true;
  add.dispatchEvent(new Event("click"));
  await Promise.resolve();
  assert.equal(add.textContent, "Copy failed");
  finish();
  await Promise.resolve();
  assert.equal(copy.textContent, "Copy");
  copy.dispatchEvent(new Event("click"));
  await Promise.resolve();
  assert.equal(copy.textContent, "Copy failed");
});
