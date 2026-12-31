const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

function store() {
  const module = { exports: {} };
  const js = ts.transpileModule(
    fs.readFileSync(require.resolve("../client/card-runs.ts"), "utf8"),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    },
  ).outputText;
  new Function("exports", "require", "module", js)(
    module.exports,
    (name) => {
      if (name === "react")
        return {
          useRef: (current) => ({ current }),
          useEffect: (effect) => effect(),
          useSyncExternalStore: (_, read) => read(),
        };
      return require(name);
    },
    module,
  );
  return module.exports;
}

test("Open and closed groups count plans separately from other tools", () => {
  const run = store();
  for (const [i, kind] of ["thinking", "plan", "other"].entries()) {
    run.useRunMember("agent", `row-${i}`, `call-${i}`, i * 3000, { kind, status: "done" }, true);
  }
  let view = run.freshView("agent", "row-0");
  assert.equal(view.summary, "1 plan, used 1 other tool, 1 thought");
  assert.equal(run.compactKinds(view.kinds), "1 plan · 1 other tool · 1 thought");
  run.closeRun("row-0", view);
  view = run.freshView("agent", "row-0");
  assert.equal(view.closed, true);
  assert.equal(view.summary, "1 plan, used 1 other tool, 1 thought");
  assert.equal(run.compactKinds(view.kinds), "1 plan · 1 other tool · 1 thought");
  run.openRun("row-0");
});

test("A folded group keeps the full breakdown as the hidden calls finish", () => {
  const run = store();
  const kinds = ["read", "edit", "ask", "write", "shell", "read", "shell"];
  for (const [i, kind] of kinds.entries()) {
    run.useRunMember("agent", `row-${i}`, `call-${i}`, i * 3000, { kind, status: "done" }, true);
  }
  const current = () => run.freshView("agent", "row-0");
  const expected = "2 commands · 2 reads · 1 edit · 1 write · 1 question";
  assert.equal(run.compactKinds(current().kinds), expected);
  run.closeRun("row-0", current());
  run.noteCardStatus("call-4", "running");
  assert.equal(current().running, true);
  assert.equal(run.compactKinds(current().kinds), expected);
  run.noteCardStatus("call-4", "failed");
  assert.equal(current().failed, 1);
  assert.equal(current().running, false);
  assert.equal(run.compactKinds(current().kinds), expected);
  run.openRun("row-0");
  assert.equal(run.compactKinds(current().kinds), expected);
});

test("A failed plan follows the existing Other tools grouping preference", () => {
  for (const collapsed of [[], ["other"]]) {
    const run = store();
    run.useRunMember(
      "agent",
      "thought",
      "call-thought",
      0,
      { kind: "thinking", status: "done" },
      true,
    );
    run.useRunMember("agent", "plan", "call-plan", 3000, { kind: "plan", status: "failed" }, true);
    run.applyCollapseRule("thought", run.freshView("agent", "thought"), "finished", collapsed);
    assert.equal(run.freshView("agent", "thought").closed, collapsed.includes("other"));
    run.openRun("thought");
  }
});

test("A folded thought cannot suppress the same text in late history or another agent", () => {
  for (const mode of ["manual", "always", "finished"]) {
    const run = store();
    const thought = (agent, at) => run.reasoningCardId(agent, at, "Inspecting files");
    const id = thought("one", 6000);
    run.useRunMember("one", "read", "a", 3000, { kind: "read", status: "done" }, true);
    run.useRunMember("one", id, id, 6000, { kind: "thinking", status: "done" }, true);
    const current = run.freshView("one", "read");
    if (mode === "manual") run.closeRun("read", current);
    else run.applyCollapseRule("read", current, mode, []);
    assert.equal(run.useCardHidden(id, true), true);
    assert.equal(run.useCardHidden(id, false), false);
    assert.equal(run.useCardHidden(thought("two", 6000), true), false);
    assert.equal(run.useCardHidden(thought("one", 0), true), false);
    assert.equal(run.useCardHidden(run.reasoningCardId("one", 6000, "Another trace"), true), false);
    run.openRun("read");
    assert.equal(run.useCardHidden(id, true), false);
  }
});

test("Repeated thoughts in independent groups retain both reopen controls", () => {
  const run = store();
  const thought = (at) => run.reasoningCardId("one", at, "Inspecting files");
  const add = (i, key, kind) =>
    run.useRunMember("one", key, key, i * 3000, kind ? { kind, status: "done" } : undefined, true);
  add(0, thought(0), "thinking");
  add(1, "a", "read");
  add(2, "prompt");
  add(3, "b", "read");
  add(4, thought(12000), "thinking");
  run.closeRun(thought(0), run.freshView("one", thought(0)));
  run.closeRun("b", run.freshView("one", "b"));
  assert.equal(run.useCardHidden(thought(0), true), false);
  assert.equal(run.useCardHidden(thought(12000), true), true);
  assert.equal(run.freshView("one", thought(0)).closed, true);
  run.openRun("b");
  assert.equal(run.useCardHidden(thought(12000), true), false);
  assert.equal(run.isCardHidden("a"), true);
  run.openRun(thought(0));
  assert.equal(run.isCardHidden("a"), false);
});
