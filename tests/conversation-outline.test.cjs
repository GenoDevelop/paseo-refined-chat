const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const cache = new Map();
function load(file) {
  if (cache.has(file)) return cache.get(file).exports;
  const module = { exports: {} };
  cache.set(file, module);
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  new Function("exports", "require", "module", code)(
    module.exports,
    (name) =>
      name.startsWith(".") ? load(path.resolve(path.dirname(file), name + ".ts")) : require(name),
    module,
  );
  return module.exports;
}
const { outlineEntries, passageText, searchExcerpt } = load(
  path.resolve(__dirname, "../client/conversation-outline.ts"),
);
const row = (seq, item) => ({
  seqStart: seq,
  seqEnd: seq,
  timestamp: "2026-11-11T12:00:00Z",
  item,
});
const tool = (callId, name, detail, status = "completed", metadata) => ({
  type: "tool_call",
  callId,
  name,
  detail,
  status,
  metadata,
});

test("Phone selections use the same offsets as multiline inputs after Windows line endings", () => {
  const value = passageText("readme.txt\r\nfirst\r\nsecond\rlast");
  assert.equal(value.slice(17, 23), "second");
  assert.equal(value, "readme.txt\nfirst\nsecond\nlast");
  assert.equal(passageText("🔥\r\n  indented").slice(3), "  indented");
});

test("A phone result shows the matched passage even when the heading omits it", () => {
  const entry = {
    title: "shell · tests",
    body: "ignored ".repeat(100) + "\r\nTest Passed\n" + "more ".repeat(100),
  };
  const found = searchExcerpt(entry, "test passed");
  assert.equal(found.match, "Test Passed");
  assert.match(found.before, /^…/);
  assert.match(found.after, /…$/);
  assert.doesNotMatch(found.before + found.after, /[\r\n]/);
  assert.equal(searchExcerpt(entry, "shell").match, "shell");
  assert.equal(searchExcerpt(entry, ""), null);
});

test("Indexes the requested kinds without filling the outline with reads and shell output", () => {
  const entries = outlineEntries([
    row(1, { type: "user_message", messageId: "prompt", text: "Please build it\nDetails" }),
    row(2, tool("plan", "plan", { type: "plan", text: "# Checkout\n\nSteps" })),
    row(
      3,
      tool("question", "request_user_input", {}, "completed", {
        questions: [{ id: "colour", question: "Colour?", options: [{ label: "Purple" }] }],
        answers: { colour: ["Purple"] },
      }),
    ),
    row(
      4,
      tool("write", "write", { type: "write", filePath: "src/app.ts", content: "new content" }),
    ),
    row(5, { ...tool("failed", "shell", {}, "failed"), error: "Tests failed" }),
    row(6, tool("read", "read", { type: "read", content: "lots of code" })),
    row(7, tool("shell", "shell", { output: "success" })),
  ]);
  assert.deepEqual(
    entries.map((entry) => entry.kind),
    ["Prompt", "Plan", "Question", "Error"],
  );
  assert.equal(entries[1].title, "Checkout");
  assert.equal(entries[1].body, "# Checkout\n\nSteps");
  assert.match(entries[2].body, /Answer:\*\* Purple/);
  assert.equal(entries[3].title, "shell: Tests failed");
  assert.equal(entries[0].messageId, "prompt");
});

test("Merges request and answer lifecycle records at their first history position", () => {
  const entries = outlineEntries([
    row(
      4,
      tool("ask", "request_user_input_async", { type: "plain_text", text: "Colour?\nPurple" }),
    ),
    row(2, { type: "user_message", text: "A later prompt" }),
    row(
      1,
      tool("ask", "request_user_input_async", {
        type: "plain_text",
        text: "Colour?\nGreen, Purple",
      }),
    ),
  ]);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].id, "entry:1");
  assert.equal(entries[0].body, "Colour?\nPurple");
});

test("Skips only exact technical duplicates with matching plan or question records", () => {
  const body = "# Plan\n\nDo work";
  const technical =
    "The user approved the plan. Implement it now. Do not restate or revise the plan unless blocked.\n\nApproved plan:\n\n" +
    body +
    "\n\nCarry out the work, make the necessary code changes, and verify the result.";
  const entries = outlineEntries([
    row(
      1,
      tool("plan", "plan_approval", { type: "plan", text: body }, "completed", { approved: true }),
    ),
    row(2, { type: "user_message", text: technical }),
    row(3, tool("ask", "request_user_input_async", { text: "Colour?\nPurple" })),
    row(4, { type: "user_message", text: "Answers to your questions:\n\nColour?\nPurple" }),
    row(5, { type: "user_message", text: technical + "\nMy extra instruction" }),
  ]);
  assert.deepEqual(
    entries.map((entry) => entry.kind),
    ["Plan", "Question", "Prompt"],
  );
});

test("Successful file edits are omitted while Claude answers and failed edits remain visible", () => {
  const entries = outlineEntries([
    row(1, tool("edit", "edit", { filePath: "app.ts", oldString: "before", newString: "after" })),
    row(
      2,
      tool("ask", "AskUserQuestion", {
        input: { questions: [{ question: "Pick?", options: [{ label: "A" }] }] },
        output: 'User has answered your questions: "Pick?"="A".',
      }),
    ),
    row(3, { ...tool("failed-edit", "edit", {}, "failed"), error: "Edit failed" }),
    row(4, tool("patch", "apply_patch", { text: "Patch applied" })),
  ]);
  assert.deepEqual(
    entries.map((entry) => entry.kind),
    ["Question", "Error"],
  );
  assert.match(entries[0].body, /Answer:\*\* A/);
});

test("Phone chat search covers replies and tool results without duplicating lifecycle rows or exposing raw metadata", () => {
  const rows = [
    row(1, { type: "user_message", text: "Look here" }),
    row(2, { type: "reasoning", text: "Opening the report" }),
    row(3, tool("shell", "shell", { command: "test" }, "running")),
    row(
      4,
      tool("shell", "shell", {
        command: "test",
        output: { stdout: "3 passed" },
        secret: "never include",
      }),
    ),
    row(5, { type: "assistant_message", text: "All done" }),
  ];
  assert.deepEqual(
    outlineEntries(rows).map((e) => e.kind),
    ["Prompt"],
  );
  const entries = outlineEntries(rows, true);
  assert.deepEqual(
    entries.map((e) => e.kind),
    ["Prompt", "Thought", "Tool", "Reply"],
  );
  assert.equal(entries[2].body, "test\n3 passed");
  assert.doesNotMatch(JSON.stringify(entries), /never include/);
});

test("Phone search includes edits, patches, nested commands and readable failures", () => {
  const entries = outlineEntries(
    [
      row(
        1,
        tool("edit", "edit", { filePath: "file.ts", oldString: "before", newString: "after" }),
      ),
      row(
        2,
        tool("patch", "edit", {
          input: { file_path: "file.ts" },
          unifiedDiff: "@@ -1 +1 @@\n-a\n+b",
        }),
      ),
      row(
        3,
        tool("bash", "Bash", {
          input: { command: "npm test", token: "hidden" },
          output: { stdout: "running" },
        }),
      ),
      row(4, {
        ...tool(
          "failure",
          "Bash",
          { input: { command: "build" }, output: { stderr: "exception" } },
          "failed",
        ),
        error: { content: [{ text: "interrupted" }], secret: "hidden" },
      }),
    ],
    true,
  );
  assert.equal(entries[0].body, "file.ts\nbefore\nafter");
  assert.equal(entries[1].body, "file.ts\n@@ -1 +1 @@\n-a\n+b");
  assert.equal(entries[2].body, "npm test\nrunning");
  assert.equal(entries[3].kind, "Error");
  assert.equal(entries[3].body, "interrupted\nbuild\nexception");
  assert.doesNotMatch(JSON.stringify(entries), /hidden/);
});

test("Phone search follows Git, evaluation, task, agent and hub cards without leaking raw fields", () => {
  const entries = outlineEntries(
    [
      row(1, tool("git", "git", { type: "unknown", input: "git diff --stat", output: "" })),
      row(
        2,
        tool("eval", "eval", {
          input: {},
          output: {
            details: {
              cells: [null, { title: "Example", code: "print(42)", output: "42", raw: "private" }],
            },
          },
        }),
      ),
      row(
        3,
        tool("task", "task", {
          input: {
            context: "Read docs",
            tasks: [{ name: "writer", task: "Draft notes", token: "private" }],
          },
          output: "OK",
        }),
      ),
      row(
        4,
        tool("agent", "create_agent", {
          input: { initialPrompt: "Check coverage", provider: "codex", token: "private" },
        }),
      ),
      row(
        5,
        tool("hub", "hub", {
          input: { op: "jobs" },
          output: {
            details: {
              jobs: [
                {
                  id: "1",
                  type: "task",
                  status: "completed",
                  resultText: "Done job",
                  metadata: "private",
                },
              ],
            },
          },
        }),
      ),
      row(6, { type: "todo", items: [{ text: "Read tests", id: "private", completed: true }] }),
    ],
    true,
  );
  assert.equal(entries.length, 6);
  assert.equal(entries[0].body, "git diff --stat");
  assert.equal(entries[1].body, "Example\nprint(42)\n42");
  assert.match(entries[2].body, /Read docs[\s\S]*Draft notes/);
  assert.match(entries[3].body, /Check coverage/);
  assert.match(entries[4].body, /Done job/);
  assert.equal(entries[5].body, "Read tests");
  assert.doesNotMatch(JSON.stringify(entries), /private/);
});

test("Phone search preserves structured results, image-only prompts and adjacent messages", () => {
  const rows = [
    row(
      1,
      tool("grep", "Grep", {
        type: "search",
        query: "UserCard",
        filePaths: ["client/ui/UserCard.ts"],
      }),
    ),
    row(
      2,
      tool("web", "Search", {
        type: "search",
        query: "Guide",
        webResults: [{ title: "Docs", url: "https://example.test/guide", token: "hidden" }],
        annotations: ["Reference"],
      }),
    ),
    row(
      3,
      tool("fetch", "Fetch", {
        type: "fetch",
        url: "https://example.test",
        prompt: "Read the guide",
      }),
    ),
    row(
      4,
      tool("agent", "Agent", {
        type: "sub_agent",
        description: "UI review",
        log: "Looks good",
        childSessionId: "hidden",
        actions: [{ toolName: "Read", summary: "Check the card" }],
      }),
    ),
    row(
      5,
      tool("setup", "Setup", {
        type: "worktree_setup",
        worktreePath: "dev",
        branchName: "fix",
        log: "Ready",
        commands: [{ command: "npm ci", log: "Installed" }],
      }),
    ),
    row(6, tool("unknown", "Inspect", { type: "unknown", input: { token: "hidden" } })),
    row(7, { type: "notification", message: "Analysis complete", level: "info" }),
    row(8, { type: "user_message", text: "", images: [{ fileName: "card.png", id: "hidden" }] }),
  ];
  assert.equal(outlineEntries(rows).length, 0);
  const entries = outlineEntries(rows, true);
  assert.deepEqual(
    entries.map((entry) => entry.body),
    [
      "UserCard\nclient/ui/UserCard.ts",
      "Guide\nDocs\nhttps://example.test/guide\nReference",
      "https://example.test\nRead the guide",
      "UI review\nLooks good\nRead\nCheck the card",
      "dev\nfix\nReady\nnpm ci\nInstalled",
      "Inspect",
      "Analysis complete",
      "card.png",
    ],
  );
  assert.doesNotMatch(JSON.stringify(entries), /hidden/);
});
