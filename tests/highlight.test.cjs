const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

function load(file, mocks = {}, schedule, cancel) {
  const out = {};
  const js = ts.transpileModule(fs.readFileSync(require.resolve("../" + file), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("exports", "require", "setTimeout", "clearTimeout", js)(
    out,
    (name) => mocks[name] ?? require(name),
    schedule,
    cancel,
  );
  return out;
}

const { canHighlightCode } = load("shared/highlight-limits.ts");
const { HighlightCache } = load("shared/highlight-cache.ts");

test("Shared size guard enforces inclusive line, length and UTF-8 limits", () => {
  assert.ok(canHighlightCode("x\n".repeat(3999)));
  assert.ok(!canHighlightCode("x\n".repeat(4000)));
  assert.ok(canHighlightCode("x".repeat(1000)));
  assert.ok(!canHighlightCode("x".repeat(1001)));
  const prefix = ("\u{1f4a1}".repeat(499) + "\n").repeat(205);
  const exact = prefix + "x".repeat(400 * 1024 - Buffer.byteLength(prefix));
  assert.ok(canHighlightCode(exact));
  assert.ok(!canHighlightCode(exact + "x"));
  assert.ok(!canHighlightCode(exact.slice(0, -1) + "\u0142"));
});

test("Cache evicts by both token volume and key count", () => {
  const cache = new HighlightCache();
  for (let i = 0; i <= 200; i++) cache.set(String(i), []);
  assert.equal(cache.has("0"), false);
  assert.equal(cache.has("1"), true);
  const lines = [new Array(90000).fill({ text: "x", color: null })];
  cache.set("a", lines);
  cache.set("b", { lines: [], diffLines: lines });
  assert.equal(cache.has("a"), false);
  assert.equal(cache.get("b").diffLines, lines);
});

/** Drive the effect lifecycle and settle timer without a network or wall-clock wait. */
function hooks(call) {
  let state;
  const timers = new Set();
  const useHighlightedLines = load(
    "client/highlight.ts",
    {
      react: {
        useMemo: (fn) => fn(),
        useRef: () => state.ref,
        useState: () => {
          const owner = state;
          return [
            owner.value,
            (value) => {
              owner.value = value;
            },
          ];
        },
        useEffect: (effect) => {
          state.cleanup = effect();
        },
      },
      "@getpaseo/plugin/client": { useRpc: () => call },
      "../shared/highlight-rpc": { highlightRpc: {} },
      "../shared/highlight-cache": { HighlightCache },
    },
    (fn) => {
      timers.add(fn);
      return fn;
    },
    (id) => timers.delete(id),
  ).useHighlightedLines;

  return {
    mount() {
      const owner = { ref: { current: true } };
      return (code) => {
        owner.cleanup?.();
        state = owner;
        return useHighlightedLines(
          code === null ? null : { code, dark: true, language: "typescript" },
        );
      };
    },
    settle() {
      for (const fn of timers) fn();
      timers.clear();
    },
  };
}

test("Concurrent mounts share requests, streaming skips intermediate edits, and stale tokens stay hidden", async () => {
  const requests = [];
  const answers = new Map();
  const ui = hooks(
    ({ code }) =>
      new Promise((resolve) => {
        requests.push(code);
        answers.set(code, () =>
          resolve({ language: "typescript", lines: [[{ text: code, color: null }]] }),
        );
      }),
  );
  const left = ui.mount(),
    right = ui.mount();
  left("a");
  right("a");
  assert.deepEqual(requests, ["a"]);
  left("ab");
  left("abc");
  ui.settle();
  assert.deepEqual(requests, ["a", "abc"]);
  answers.get("abc")();
  answers.get("a")();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(left("abc").lines[0][0].text, "abc");
  assert.equal(right("a").lines[0][0].text, "a");
  assert.equal(ui.mount()("abc").lines[0][0].text, "abc");
  left("abcd");
  left(null);
  ui.settle();
  assert.deepEqual(requests, ["a", "abc"]);
});
