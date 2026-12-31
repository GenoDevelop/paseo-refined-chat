const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

function load(file, mocks = {}) {
  const js = ts.transpileModule(fs.readFileSync(require.resolve("../client/" + file), "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const exports = {};
  new Function("exports", "require", js)(exports, (name) => mocks[name] ?? require(name));
  return exports;
}
const folding = load("tool-collapse.ts");
const model = load("settings-preview-model.ts", { "./tool-collapse": folding });
const native = {
  Platform: { OS: "web" },
  StyleSheet: { create: (x) => x },
  View: "View",
  Text: "Text",
  Pressable: "Pressable",
  TextInput: "TextInput",
};
const preferences = load("preferences.ts", {
  "./tool-collapse": folding,
  "react-native": native,
  "../shared/preferences-settings": {},
});
const saved = preferences.DEFAULT_PREFERENCES;

test("Editing a visual setting brings the applicable sample into view", () => {
  const target = (patch) => model.previewForChange(patch, saved);
  assert.deepEqual(target({ replyScale: 1.5 }), { tab: "chat", focus: "reply" });
  assert.deepEqual(target({ markCustomColor: "#eeeeee" }), { tab: "chat", focus: "marks" });
  assert.deepEqual(target({ highlightMarks: false }), { tab: "chat", focus: "marks" });
  assert.deepEqual(target({ codeFont: "plain" }), { tab: "chat", focus: "code" });
  assert.deepEqual(target({ toolScale: 0.9 }), { tab: "tools" });
  assert.deepEqual(target({ shellMaxLines: 2 }), { tab: "long", sample: "output" });
  assert.deepEqual(target({ codeMaxLines: 10 }), { tab: "long", sample: "source" });
  assert.deepEqual(target({ promptMaxLines: 5 }), { tab: "long", sample: "prompt" });
  assert.deepEqual(
    model.previewForChange({ codeScale: 1.1 }, { ...saved, assistantMarkdown: false }),
    { tab: "long", sample: "source" },
  );
  assert.equal(target({ loadRemoteImages: true }), undefined);
  assert.equal(target({ previewOutsideProject: true }), undefined);
});

test("Every folding choice has a corresponding example and changing order cannot mutate the samples", () => {
  const original = model.orderedSamples();
  const kind = (card) => (card === "thinking" ? card : folding.collapseKind(card.tool));
  assert.deepEqual(original.map(kind).sort(), [...folding.COLLAPSE_KINDS].sort());
  for (const first of folding.COLLAPSE_KINDS) {
    for (const key of ["startCollapsedKinds", "autoCollapseKinds"]) {
      const on = model.previewForChange({ [key]: [first] }, saved);
      const off = model.previewForChange({ [key]: [] }, { ...saved, [key]: [first] });
      assert.equal(on.first, first);
      assert.equal(on.running, key === "startCollapsedKinds");
      assert.deepEqual(off, on);
      assert.equal(kind(model.orderedSamples(on.first)[0]), first);
    }
  }
  assert.deepEqual(model.orderedSamples(), original);
  const target = model.previewForChange(
    { autoCollapseMinLines: 15 },
    { ...saved, autoCollapseKinds: ["thinking", "shell", "read"], startCollapsedKinds: ["shell"] },
  );
  assert.equal(target.first, "read");
});

test("Sample fold decisions honour starting state, completion, line limits and answered questions", () => {
  const read = model.toolSamples.find((card) => card.tool === "read");
  const running = { ...read, status: "running" };
  const auto = { ...saved, autoCollapseKinds: ["read"], autoCollapseMinLines: 42 };
  assert.equal(model.sampleExpanded(read, saved), true);
  assert.equal(model.sampleExpanded(read, auto), false);
  assert.equal(model.sampleExpanded(read, { ...auto, autoCollapseMinLines: 43 }), true);
  assert.equal(model.sampleExpanded(running, auto), true);
  assert.equal(model.sampleExpanded(running, { ...auto, startCollapsedKinds: ["read"] }), false);
  assert.equal(
    model.sampleExpanded(
      model.toolSamples.find((c) => c.tool === "ask"),
      { ...saved, autoCollapseKinds: ["ask"] },
    ),
    false,
  );
});

test("Editing a card rule keeps the group open without overriding the saved run rule", () => {
  for (const cardRunCollapse of ["always", "finished"]) {
    const p = { ...saved, cardRunBar: true, cardRunCollapse, autoCollapseKinds: ["read"] };
    assert.equal(model.sampleGroupClosed({ tab: "tools" }, p), true);
    for (const autoCollapseMinLines of [10, 50]) {
      const target = model.previewForChange({ autoCollapseMinLines }, p);
      assert.equal(model.sampleGroupClosed(target, p), false);
      assert.equal(model.sampleGroupClosed({ ...target, groupClosed: true }, p), true);
    }
    assert.equal(model.sampleGroupClosed({ tab: "tools" }, p), true);
  }
});

test("Long examples demonstrate the default folds using a fixed amount of sample text", () => {
  const { planFold } = load("fold.ts", { "./components/chat-pane": {} });
  for (const [text, limit, hidden] of [
    [model.codeSample, saved.codeMaxLines, 12],
    [model.outputSample, saved.shellMaxLines, 12],
    [model.promptSample, saved.promptMaxLines, 5],
  ]) {
    const count = text.split("\n").length;
    assert.equal(planFold(count, limit, "head").hidden, hidden);
    assert.equal(planFold(count, 0, "head"), null);
    assert.equal(planFold(count, 10000, "head"), null);
  }
});

// Exercise real input handlers with a minimal state store. Typing must never
// publish to the live chat or storage until the existing commit action.
function editor(row, props) {
  const values = [],
    drafts = [],
    writes = [];
  let index;
  const react = {
    useState(init) {
      const slot = index++;
      if (!(slot in values)) values[slot] = typeof init === "function" ? init() : init;
      return [
        values[slot],
        (value) => {
          values[slot] = value;
        },
      ];
    },
    useRef: (current) => ({ current }),
    useEffect() {},
  };
  const controls = load("settings-controls.tsx", {
    react,
    "react-native": native,
    "./preferences": preferences,
    "./components/glyph": {},
    "./components/reduced-motion": {},
    "./components/theme-tokens": { radius: {}, spacing: {} },
  });
  function findInput(node) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.map(findInput).find(Boolean);
    if (node.type === "TextInput") return node.props;
    if (node.type?.name === "ColourPicker") return findInput(node.type(node.props));
    return findInput(node.props?.children);
  }
  const render = () => {
    index = 0;
    return findInput(
      controls[row]({
        ...props,
        tokens: {},
        onDraft: (value) => drafts.push(value),
        onChange: (value) => writes.push(value),
        onCustomHex: (value) => writes.push(value),
      }),
    );
  };
  return {
    drafts,
    writes,
    type: (text) => render().onChangeText(text),
    blur: () => render().onBlur(),
    enter: () => render().onSubmitEditing(),
  };
}

test("Numeric drafts preview decimal commas and discard out-of-range values before publishing", () => {
  const percent = editor("PercentageRow", { value: 1 });
  percent.type("112,5%");
  assert.equal(percent.drafts.at(-1), 1.125);
  assert.deepEqual(percent.writes, []);
  percent.type("777");
  assert.equal(percent.drafts.at(-1), undefined);
  percent.blur();
  assert.deepEqual(percent.writes, []);
  percent.type("125");
  percent.enter();
  assert.equal(percent.drafts.at(-1), undefined);
  assert.deepEqual(percent.writes, [1.25]);

  const limit = editor("LimitRow", { value: 30, fallback: 30 });
  for (const bad of ["", "0", "2.5", "10001"]) {
    limit.type(bad);
    assert.equal(limit.drafts.at(-1), undefined);
  }
  limit.type("8");
  assert.equal(limit.drafts.at(-1), 8);
  assert.deepEqual(limit.writes, []);
  limit.blur();
  assert.deepEqual(limit.writes, [8]);
});

test("Incomplete custom colours stay local and a valid colour previews before it is saved", () => {
  const colour = editor("ColourRow", { value: "custom", options: [], customHex: "#eeeeee" });
  colour.type("#aa");
  assert.equal(colour.drafts.at(-1), undefined);
  colour.type("#AABBFF");
  assert.equal(colour.drafts.at(-1), "#AABBFF");
  assert.deepEqual(colour.writes, []);
  colour.blur();
  assert.deepEqual(colour.writes, ["#aabbff"]);
});

function mobileProfile(OS, constants = {}, globals = {}) {
  const js = ts.transpileModule(fs.readFileSync("client/preferences.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const modules = {
    "./tool-collapse": folding,
    "react-native": { Platform: { OS, constants } },
    "../shared/preferences-settings": { preferencesRpc: { read: "read", write: "write" } },
  };
  const result = {};
  let scheduled;
  new Function("exports", "require", "globalThis", "setTimeout", "clearTimeout", js)(
    result,
    (name) => modules[name] || require(name),
    globals,
    (fn) => (scheduled = fn),
    () => {
      scheduled = undefined;
    },
  );
  return {
    ...result,
    async flush() {
      await new Promise((resolve) => setImmediate(resolve));
      const action = scheduled;
      scheduled = undefined;
      action?.();
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}

test("Blocked mobile web storage cannot break plugin startup or use a shared host profile", () => {
  const web = mobileProfile(
    "web",
    {},
    {
      get localStorage() {
        throw new Error("blocked");
      },
    },
  );
  const calls = [];
  const detach = web.attachRemotePreferences((id) => calls.push(id));
  web.updateEnhancerPreferences({ replyScale: 1.75 });
  assert.equal(web.getEnhancerPreferences().replyScale, 1.75);
  assert.deepEqual(calls, []);
  detach();
});

test("An early edit merges with the iOS profile and preserves both the iPad and legacy defaults", async () => {
  const phone = mobileProfile("ios", { interfaceIdiom: "phone" });
  const profiles = {
    "ios:unknown:unknown": JSON.stringify({ replyScale: 1.75, assistantMarkdown: false }),
    "ios:pad": JSON.stringify({ accent: "blue" }),
  };
  const writes = [];
  let resolve;
  const detach = phone.attachRemotePreferences((id, input) => {
    if (id === "read") return new Promise((done) => (resolve = done));
    writes.push(input);
    return { status: "saved", revision: "two" };
  });
  phone.updateEnhancerPreferences({ accent: "green" });
  await phone.flush();
  assert.equal(writes.length, 0);
  resolve({ status: "ready", values: { profiles }, revision: "one" });
  await phone.flush();
  assert.equal(writes.length, 1);
  const saved = writes[0].values.profiles;
  assert.equal(saved["ios:pad"], profiles["ios:pad"]);
  assert.equal(saved["ios:unknown:unknown"], profiles["ios:unknown:unknown"]);
  assert.equal(JSON.parse(saved["ios:phone"]).accent, "green");
  assert.equal(phone.getEnhancerPreferences().assistantMarkdown, false);
  assert.equal(phone.getEnhancerPreferences().replyScale, 1.75);
  phone.resetEnhancerPreferences();
  await phone.flush();
  assert.deepEqual(JSON.parse(writes[1].values.profiles["ios:phone"]), phone.DEFAULT_PREFERENCES);
  detach();
});

test("A stale Android response cannot replace the active host profile, even across a write conflict", async () => {
  const phone = mobileProfile("android", { Brand: "Vendor", Model: "Mobile" });
  const key = "android:Vendor:Mobile";
  let release;
  const detachOld = phone.attachRemotePreferences(() => new Promise((done) => (release = done)));
  detachOld();
  const writes = [];
  const detach = phone.attachRemotePreferences(async (id, input) => {
    if (id === "read")
      return {
        status: "ready",
        revision: String(writes.length),
        values: {
          profiles: {
            [key]: JSON.stringify({ replyScale: writes.length ? 2 : 1.25 }),
            other: "{}",
          },
        },
      };
    writes.push(input);
    return writes.length === 1 ? { status: "conflict" } : { status: "saved", revision: "done" };
  });
  await phone.flush();
  release({
    status: "ready",
    revision: "old",
    values: { profiles: { [key]: JSON.stringify({ replyScale: 3 }) } },
  });
  await phone.flush();
  assert.equal(phone.getEnhancerPreferences().replyScale, 1.25);
  phone.updateEnhancerPreferences({ accent: "green" });
  await phone.flush();
  await phone.flush();
  const latest = writes[1];
  assert.equal(latest.revision, "1");
  assert.equal(latest.values.profiles.other, "{}");
  assert.equal(JSON.parse(latest.values.profiles[key]).replyScale, 2);
  assert.equal(JSON.parse(latest.values.profiles[key]).accent, "green");
  detach();
});

test("The next edit retries an offline native profile without erasing its other fields", async () => {
  const phone = mobileProfile("ios", { interfaceIdiom: "phone" });
  const calls = [];
  const stop = phone.attachRemotePreferences(async (id, input) => {
    calls.push(id);
    if (calls.length === 1) throw Error("offline");
    if (id === "read")
      return {
        status: "ready",
        revision: "one",
        values: { profiles: { "ios:phone": JSON.stringify({ replyScale: 1.75 }) } },
      };
    assert.equal(JSON.parse(input.values.profiles["ios:phone"]).accent, "blue");
    return { status: "saved", revision: "two" };
  });
  await phone.flush();
  phone.updateEnhancerPreferences({ accent: "blue" });
  await phone.flush();
  assert.deepEqual(calls, ["read", "read", "write"]);
  assert.equal(phone.getEnhancerPreferences().replyScale, 1.75);
  stop();
});

test("Switching native hosts clears the last host's permissions before a slow or failed read", async () => {
  const phone = mobileProfile("ios", { interfaceIdiom: "phone" });
  const first = phone.attachRemotePreferences(async () => ({
    status: "ready",
    revision: "one",
    values: {
      profiles: {
        "ios:phone": JSON.stringify({ loadRemoteImages: true, previewOutsideProject: true }),
      },
    },
  }));
  await phone.flush();
  assert.equal(phone.getEnhancerPreferences().loadRemoteImages, true);
  assert.equal(phone.getEnhancerPreferences().previewOutsideProject, true);
  first();
  let fail;
  const second = phone.attachRemotePreferences(
    () =>
      new Promise((_, reject) => {
        fail = reject;
      }),
  );
  const check = () => {
    assert.equal(phone.getEnhancerPreferences().loadRemoteImages, false);
    assert.equal(phone.getEnhancerPreferences().previewOutsideProject, false);
  };
  check();
  fail(new Error("offline"));
  await phone.flush();
  check();
  second();
});
