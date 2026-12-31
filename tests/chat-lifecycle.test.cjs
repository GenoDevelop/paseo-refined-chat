const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

function load(file, mocks = {}) {
  const js = ts.transpileModule(
    fs.readFileSync(require.resolve("../client/" + file + ".ts"), "utf8"),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    },
  ).outputText;
  const exports = {};
  new Function("exports", "require", js)(exports, (name) => mocks[name] ?? require(name));
  return exports;
}

test("Durations carry into the next minute or hour without printing a 60-second field", () => {
  const { formatDuration } = load("components/duration");
  for (const [ms, label] of [
    [-1, ""],
    [NaN, ""],
    [0, "0 ms"],
    [734, "734 ms"],
    [1701, "1.7 s"],
    [59999, "1 min"],
    [124532, "2 min 5 s"],
    [3599900, "1 h"],
    [3720000, "1 h 2 min"],
  ]) {
    assert.equal(formatDuration(ms), label);
  }
});

test("Prompt figures preserve reported zeroes and skip unavailable counts", () => {
  const { promptFigures } = load("components/prompt-usage");
  assert.deepEqual(promptFigures(), []);
  assert.deepEqual(promptFigures(null), []);
  assert.deepEqual(promptFigures({ contextWindowUsedTokens: 42, contextWindowMaxTokens: 100 }), []);
  assert.deepEqual(promptFigures({ inputTokens: -1, cachedInputTokens: NaN, outputTokens: Infinity }), []);
  assert.deepEqual(promptFigures({ outputTokens: 0 }), [{ label: "out", value: "0" }]);
  assert.deepEqual(promptFigures({ inputTokens: 154902, cachedInputTokens: 154618, outputTokens: 180 }), [
    { label: "in", value: "154.9k" },
    { label: "cached", value: "154.6k" },
    { label: "out", value: "180" },
  ]);
});

test("Prompt token counts round to tenths and carry into millions", () => {
  const { promptFigures } = load("components/prompt-usage");
  for (const [inputTokens, value] of [
    [999, "999"],
    [1000, "1.0k"],
    [97850, "97.9k"],
    [999949, "999.9k"],
    [999950, "1.0M"],
    [1250000, "1.3M"],
  ]) {
    assert.deepEqual(promptFigures({ inputTokens }), [{ label: "in", value }]);
  }
});

test("An incoming reply only updates the two affected rows in its conversation", async () => {
  const stops = [],
    changed = [];
  const { useIsTimelineTail, noteTimelineItem, getTimelineTail } = load("timeline-tail", {
    react: {
      useCallback: (fn) => fn,
      useSyncExternalStore(subscribe, read) {
        const row = stops.length;
        stops.push(subscribe(() => changed.push(row)));
        return read();
      },
    },
  });
  for (const agent of ["left", "right"]) {
    for (let i = 0; i < 500; i++) useIsTimelineTail(agent, String(i));
    noteTimelineItem(agent, "498", 500);
  }
  changed.length = 0;
  noteTimelineItem("right", "499", 501);
  noteTimelineItem("right", "350", 30);
  assert.deepEqual(changed, [998, 999]);
  assert.equal(getTimelineTail("left"), "498");
  assert.equal(getTimelineTail("right"), "499");
  stops.splice(0, 500).forEach((stop) => stop());
  await Promise.resolve();
  assert.equal(getTimelineTail("left"), null);
  assert.equal(getTimelineTail("right"), "499");
  stops.forEach((stop) => stop());
});

test("Copy waits for the clipboard and ignores both superseded and unmounted results", async () => {
  const requests = [],
    writes = [];
  let dispose;
  const { useCopy } = load("components/use-copy", {
    react: {
      useRef: (current) => ({ current }),
      useState: (initial) => [initial, (next) => writes.push(next)],
      useCallback: (fn) => fn,
      useEffect: (effect) => {
        dispose = effect();
      },
    },
    "@getpaseo/plugin/client/react-native": {
      copyText: (text) =>
        new Promise((resolve, reject) => requests.push({ text, resolve, reject })),
    },
  });
  const { copy } = useCopy("  full text\n");
  const old = copy(),
    latest = copy();
  assert.equal(writes.at(-1), "idle");
  assert.equal(requests[1].text, "  full text\n");
  requests[1].reject(new Error("blocked"));
  await latest;
  assert.equal(writes.at(-1), "failed");
  requests[0].resolve();
  await old;
  assert.equal(writes.at(-1), "failed");
  const ok = copy();
  requests[2].resolve();
  await ok;
  assert.equal(writes.at(-1), "copied");
  const ending = copy();
  dispose();
  requests[3].resolve();
  await ending;
  assert.equal(writes.at(-1), "idle");
});

test("All rows share one motion listener and newer native events outrank a late initial read", async () => {
  let reads = 0,
    events = 0,
    removed = 0,
    report,
    finish;
  const cleanups = [];
  const { useReducedMotion } = load("components/reduced-motion", {
    react: {
      useSyncExternalStore(subscribe, read) {
        cleanups.push(subscribe(() => events++));
        return read();
      },
    },
    "react-native": {
      Platform: { OS: "ios" },
      AccessibilityInfo: {
        addEventListener(name, fn) {
          assert.equal(name, "reduceMotionChanged");
          report = fn;
          return { remove: () => removed++ };
        },
        isReduceMotionEnabled() {
          reads++;
          return new Promise((resolve) => {
            finish = resolve;
          });
        },
      },
    },
  });
  for (let i = 0; i < 100; i++) useReducedMotion();
  assert.equal(reads, 1);
  report(true);
  finish(false);
  await Promise.resolve();
  assert.equal(events, 100);
  assert.equal(useReducedMotion(), true);
  cleanups.forEach((stop) => stop());
  assert.equal(removed, 1);
});

test("A burst of updates during a history request triggers exactly one final refresh", async () => {
  const requests = [],
    states = [],
    stops = [];
  const handle = {
    timeline: {
      refetch: (input) => new Promise((resolve) => requests.push({ input, resolve })),
      subscribe: () => Object.assign(() => {}, { ready: Promise.resolve() }),
    },
  };
  const { useConversationHistory } = load("conversation-history", {
    react: {
      useCallback: (fn) => fn,
      useMemo: (fn) => fn(),
      useRef: (current) => ({ current }),
      useEffect: (effect) => stops.push(effect()),
      useState: (initial) => {
        const i = states.length;
        states.push(typeof initial === "function" ? initial() : initial);
        return [
          states[i],
          (next) => {
            states[i] = typeof next === "function" ? next(states[i]) : next;
          },
        ];
      },
    },
    "@getpaseo/plugin/client": { usePaseo: () => ({ agents: { ref: () => handle } }) },
  });
  const { load: refresh } = useConversationHistory("left");
  for (let i = 0; i < 20; i++) void refresh();
  assert.equal(requests.length, 1);
  requests[0].resolve({ epoch: "a", entries: [{ seqStart: 1 }], hasOlder: false });
  await Promise.resolve();
  assert.equal(requests.length, 2);
  assert.equal(requests[1].input.direction, "tail");
  requests[1].resolve({ epoch: "a", entries: [{ seqStart: 2 }], hasOlder: false });
  await Promise.resolve();
  assert.deepEqual(
    states[0].rows.map((r) => r.seqStart),
    [1, 2],
  );
  assert.equal(states[1], false);
  void refresh();
  void refresh();
  stops.forEach((stop) => stop());
  requests[2].resolve({ epoch: "b", entries: [], hasOlder: false });
  await Promise.resolve();
  assert.equal(requests.length, 3, "An unmounted chat must not start another refresh");
  assert.equal(states[0].epoch, "a");
});
