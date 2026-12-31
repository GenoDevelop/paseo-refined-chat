const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const path = require("node:path");

function load(file) {
  const module = { exports: {} };
  const js = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  new Function("exports", "require", "module", js)(
    module.exports,
    (name) => {
      if (name === "react" || name === "@getpaseo/plugin/client") return {};
      return name.startsWith(".")
        ? load(path.resolve(path.dirname(file), name + ".ts"))
        : require(name);
    },
    module,
  );
  return module.exports;
}

const { toolCardData, separateCardError } = load(require.resolve("../client/tool-card-data.ts"));

test("Only a command can have a process exit code", () => {
  const card = (name, detail) => toolCardData({ name, status: "completed", detail }, "id");
  assert.equal(card("read", { filePath: "src/app.ts", code: 200 }).exitCode, undefined);
  assert.equal(card("mcp", { code: 404 }).exitCode, undefined);
  const fetch = card("WebFetch", {
    type: "fetch",
    url: "https://example.test",
    result: "OK",
    code: 200,
  });
  assert.equal(fetch.exitCode, undefined);
  assert.equal(fetch.tool, "other");
  assert.equal(fetch.output, "OK");
  assert.equal(card("bash", { code: 127 }).exitCode, 127);
});

test("Unmapped tools keep explicit commands, while arbitrary input stays plain text", () => {
  const project = (detail) =>
    toolCardData({ name: "run_terminal_cmd", status: "completed", detail }, "id");
  const command = "npm run build";
  for (const payload of [{ input: { command } }, { command }]) {
    const data = project({ type: "unknown", ...payload, output: "" });
    assert.equal(data.tool, "shell");
    assert.equal(data.command, command);
    assert.equal(data.title, "$ npm run build");
  }
  assert.equal(project({ type: "unknown", input: "some text" }).tool, "other");
  assert.equal(project({ type: "unknown", input: "git documentation" }).tool, "other");
});

test("Eval keeps source separate from stdout even without a structured cell", () => {
  const result = "stdout message";
  const output = { content: [{ type: "text", text: result }] };
  const evaluate = (input, output) =>
    toolCardData(
      { name: "eval", status: "completed", detail: { type: "unknown", input, output } },
      "id",
    );
  const onlyOutput = evaluate({}, output);
  assert.equal(onlyOutput.output, result);
  assert.equal(onlyOutput.code, undefined);
  assert.equal(onlyOutput.cells, undefined);
  for (const response of [result, output]) {
    const withSource = evaluate({ code: "print(42)" }, response);
    assert.equal(withSource.cells[0].code, "print(42)");
    assert.equal(withSource.cells[0].output, result);
    assert.equal(withSource.output, undefined);
  }
});

test("An error appears once even when a specialised card replaces the raw output", () => {
  const error = "Provider offline";
  const failed = (name, input = {}) =>
    toolCardData(
      { name, status: "failed", error, detail: { type: "unknown", input, output: error } },
      "id",
    );
  const create = failed("create_agent", { provider: "paseo" });
  assert.equal(create.paseo.createAgent.status, "failed");
  assert.equal(separateCardError(create), error);
  assert.equal(separateCardError(failed("task", { tasks: [{ task: "Read files" }] })), error);
  assert.equal(
    separateCardError({ ...failed("plan"), tool: "plan", plan: { text: "Plan" } }),
    error,
  );
  for (const name of ["bash", "eval", "mcp", "custom"]) {
    assert.equal(separateCardError(failed(name)), undefined, name);
  }
  assert.equal(separateCardError({ ...failed("bash"), output: "partial output" }), error);
});

test("A missing patch never becomes a successful edit and retains the actual error", () => {
  const detail = { type: "edit", filePath: "src/app.ts" };
  const failed = toolCardData(
    { name: "edit", status: "failed", error: "No match", detail },
    "fallback",
  );
  assert.equal(failed.status, "failed");
  assert.equal(failed.error, "No match");
  assert.equal(failed.diff, undefined);
  const canceled = toolCardData({ name: "edit", status: "canceled", detail }, "fallback");
  assert.equal(canceled.status, "canceled");
  const attempted = toolCardData(
    {
      name: "edit",
      status: "failed",
      error: "Not found",
      detail: { ...detail, oldString: "x", newString: "y" },
    },
    "fallback",
  );
  assert.match(attempted.diff, /-x\n\+y/);
  assert.equal(attempted.error, "Not found");
  const inResult = toolCardData(
    {
      name: "edit",
      status: "failed",
      detail: { ...detail, oldString: "x", newString: "y", output: "No match" },
    },
    "fallback",
  );
  assert.equal(inResult.error, "No match");
  assert.match(inResult.diff, /-x\n\+y/);
});

test("Real read and write cards resolve the same source grammars as previews", () => {
  for (const name of ["read", "write"]) {
    for (const [filePath, grammar] of [
      ["src/Some File.cs", "csharp"],
      ["App.java", "java"],
      ["Example.razor", "razor"],
      ["app.scss", "css"],
      ["my app.tsx:12", "tsx"],
    ]) {
      const card = toolCardData(
        { name, status: "completed", detail: { type: name, filePath, content: "x" } },
        "id",
      );
      assert.equal(card.language, grammar);
    }
  }
});

test("Read extracts provider blocks, write shows the file instead of the acknowledgement", () => {
  const text = "class App {\n  int x;\n}";
  const read = toolCardData(
    {
      name: "read",
      status: "completed",
      detail: {
        filePath: "App.cs",
        output: { content: [{ type: "text", text }] },
      },
    },
    "read",
  );
  assert.equal(read.code, text);
  for (const content of [text, ""]) {
    const write = toolCardData(
      {
        name: "write",
        status: "completed",
        detail: {
          input: { file_path: "App.java", content },
          output: "File successfully created.",
        },
      },
      "write",
    );
    assert.equal(write.code, content);
  }
});
