import type { EnhancerPreferences } from "./preferences";
import type { CollapseKind } from "./tool-collapse";
import { collapseKind, shouldAutoCollapse } from "./tool-collapse";
import type { ToolCalloutData } from "../shared/contracts";

/** Preview navigation is local to the settings page, never a saved preference. */
export type PreviewTarget =
  | { tab: "chat"; focus?: "reply" | "marks" | "code" }
  | { tab: "tools"; first?: CollapseKind; running?: boolean; groupClosed?: boolean }
  | { tab: "long"; sample: "output" | "source" | "prompt" };

export function previewForChange(
  patch: Partial<EnhancerPreferences>,
  saved: EnhancerPreferences,
): PreviewTarget | undefined {
  if ("codeMaxLines" in patch) return { tab: "long", sample: "source" };
  if ("shellMaxLines" in patch) return { tab: "long", sample: "output" };
  if ("promptMaxLines" in patch) return { tab: "long", sample: "prompt" };
  for (const key of ["startCollapsedKinds", "autoCollapseKinds"] as const) {
    const next = patch[key];
    if (next) {
      const first =
        next.find((kind) => !saved[key].includes(kind)) ??
        saved[key].find((kind) => !next.includes(kind));
      return { tab: "tools", first, running: key === "startCollapsedKinds" };
    }
  }
  if ("autoCollapseMinLines" in patch) {
    const first = saved.autoCollapseKinds.find(
      (k) => !saved.startCollapsedKinds.includes(k) && k !== "thinking",
    );
    return { tab: "tools", first };
  }
  if (
    "cardRunCollapse" in patch ||
    "cardRunBar" in patch ||
    "toolScale" in patch ||
    "pointerGlow" in patch ||
    "frostedGlass" in patch
  )
    return { tab: "tools" };
  if (
    "codeScale" in patch ||
    "codeFont" in patch ||
    "monoFont" in patch ||
    "monoCustomFont" in patch
  ) {
    return saved.assistantMarkdown
      ? { tab: "chat", focus: "code" }
      : { tab: "long", sample: "source" };
  }
  if ("enhancedUserBubble" in patch || "uiFont" in patch) return { tab: "chat" };
  if ("highlightMarks" in patch || "markColor" in patch || "markCustomColor" in patch) {
    return { tab: "chat", focus: "marks" };
  }
  if (
    "assistantMarkdown" in patch ||
    "markdownVariant" in patch ||
    "replyScale" in patch ||
    "replySpacing" in patch ||
    "boldColor" in patch ||
    "boldCustomColor" in patch
  ) {
    return { tab: "chat", focus: "reply" };
  }
  // An accent applies everywhere. Integration and permission controls have no visual simulation.
  return undefined;
}

/** When editing one card the group must stay open so the result remains visible. */
export function sampleGroupClosed(
  target: Extract<PreviewTarget, { tab: "tools" }>,
  p: EnhancerPreferences,
) {
  return p.cardRunBar && (target.groupClosed ?? (!target.first && p.cardRunCollapse !== "never"));
}

/** Fixed sample sizes keep a very large user limit from allocating a huge preview. */
export const outputSample = [
  "$ npm test",
  ...Array.from({ length: 30 }, (_, i) => `PASS  tasks / case ${String(i + 1).padStart(2, "0")}`),
  "30 tests passed",
].join("\n");

export const codeSample = [
  "export const tasks = [",
  ...Array.from({ length: 40 }, (_, i) => `  { id: ${i + 1}, done: ${i % 3 === 0} },`),
  "];",
].join("\n");

export const promptSample = [
  "Review these changes before release.",
  "Check the task list on both themes.",
  "Keep archived tasks out of the count.",
  "Make sure the filters work together.",
  "Check an empty list.",
  "Test a missing due date.",
  "Try a title that spans three lines.",
  "Compare the card spacing.",
  "Review keyboard navigation.",
  "Check the narrow layout.",
  "Verify the loading state.",
  "Test offline mode.",
  "Restore the previous filters.",
  "Compare the sort order.",
  "Check status colours.",
  "Test reduced motion.",
  "Verify the selected task.",
  "Review the error message.",
  "Run the existing tests.",
  "Summarise the results.",
].join("\n");

export const toolSamples: readonly ToolCalloutData[] = [
  {
    id: "edit",
    tool: "edit",
    title: "tasks.ts",
    filePath: "src/tasks.ts",
    status: "completed",
    durationMs: 82,
    diff: "@@ -12,3 +12,3 @@\n export function active(tasks: Task[]) {\n-  return tasks;\n+  return tasks.filter(t => !t.done);\n }",
  },
  {
    id: "shell",
    tool: "bash",
    title: "$ npm test",
    command: "npm test",
    output: outputSample.slice(outputSample.indexOf("\n") + 1),
    status: "completed",
    durationMs: 1422,
    exitCode: 0,
  },
  {
    id: "read",
    tool: "read",
    title: "fixtures.ts",
    filePath: "src/fixtures.ts",
    code: codeSample,
    language: "typescript",
    status: "completed",
    durationMs: 43,
  },
  {
    id: "write",
    tool: "write",
    title: "tasks.test.ts",
    filePath: "tests/tasks.test.ts",
    language: "typescript",
    code: 'test("empty list", () => {\n  expect(active([])).toEqual([]);\n});',
    status: "completed",
    durationMs: 91,
  },
  {
    id: "ask",
    tool: "ask",
    title: "Which list should open first?",
    status: "completed",
    askQuestions: [
      {
        question: "Which list should open first?",
        multiple: false,
        options: [
          { id: "active", label: "Active" },
          { id: "all", label: "All tasks" },
        ],
        answers: ["Active"],
      },
    ],
  },
  {
    id: "other",
    tool: "mcp",
    title: "tasks / summary",
    status: "completed",
    durationMs: 124,
    mcp: {
      server: "tasks",
      tool: "summary",
      arguments: { list: "active" },
      result: { remaining: 3 },
    },
  },
];

export const chatEdit: ToolCalloutData = {
  id: "count",
  tool: "edit",
  title: "toolbar.ts",
  filePath: "src/toolbar.ts",
  status: "completed",
  durationMs: 68,
  diff: "@@ -8,3 +8,3 @@\n export function count() {\n-  return tasks.length;\n+  return active.length;\n }",
};

/** Reorder the examples when the reader edits a particular folding rule. */
export function orderedSamples(first?: CollapseKind) {
  const cards = [...toolSamples, "thinking" as const];
  const index = cards.findIndex(
    (item) => (item === "thinking" ? item : collapseKind(item.tool)) === first,
  );
  if (index > 0) cards.unshift(...cards.splice(index, 1));
  return cards;
}

/** Show the outcome of watching a call from start to finish, including the actual length rule. */
export function sampleExpanded(data: ToolCalloutData, preferences: EnhancerPreferences) {
  return (
    !preferences.startCollapsedKinds.includes(collapseKind(data.tool)) &&
    !shouldAutoCollapse(data, {
      kinds: preferences.autoCollapseKinds,
      minLines: preferences.autoCollapseMinLines,
    })
  );
}
