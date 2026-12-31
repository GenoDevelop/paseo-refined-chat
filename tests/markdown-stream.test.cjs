const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

function load(file, resolve = require) {
  const source = fs.readFileSync(require.resolve("../client/components/" + file), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const result = {};
  new Function("exports", "require", js)(result, resolve);
  return result;
}

const sandbox = load("../sandbox-path.ts");
const markers = load("markdown/codex-marker.ts", (name) =>
  name === "../../sandbox-path" ? sandbox : require(name),
);
const parser = load("markdown/parse.ts", (name) =>
  name === "./codex-marker" ? markers : require(name),
);
const { parseMarkdown, parseMarkdownStream } = parser;

function marker(source) {
  const [block] = parseMarkdown(source);
  assert.equal(block.kind, "paragraph", source);
  assert.equal(block.spans.length, 1, source);
  assert.equal(block.spans[0].kind, "marker", source);
  return block.spans[0];
}

test("Codex outputs keep the full archive target and show a readable filename", () => {
  const path = "C:/Users/Example/Projects/Demo/.tmp/Example-documents-2027-v4.5.zip";
  const output = marker(':codex-file-citation{path="' + path + '" purpose="output"}');
  assert.equal(output.title, "Example-documents-2027-v4.5.zip");
  assert.equal(output.category, "Output");
  assert.deepEqual(output.target, { kind: "file", href: path });
  assert.equal(sandbox.isArchivePath(path), true);
  assert.equal(sandbox.isArchivePath("report.ZIP:1"), true);
  assert.equal(sandbox.isArchivePath("code.zip.ts"), false);
});

test("Real paths, quoted braces, spaces and Windows escapes survive all supported field spellings", () => {
  for (const [source, href, kind] of [
    [
      ':codex-file-citation{purpose=output path="C:\\tmp\\new folder\\żółć {1}.pdf"}',
      "C:\\tmp\\new folder\\żółć {1}.pdf",
    ],
    [
      '::codex-file-citation{"path":"D:\\\\tmp\\\\A (2).docx","purpose":"source"}',
      "D:\\tmp\\A (2).docx",
    ],
    [
      ":file-citation{file_path = 'src/some file.ts' startLine=5 end_line=12}",
      "src/some file.ts:5-12",
    ],
    [
      ':codex-image-citation{src="sandbox:/C:/Media/%C5%BC%C3%B3%C5%82%C4%87%20A.png"}',
      "C:/Media/żółć A.png",
    ],
    [":codex-file{path=../README.md#L7C2-L15C4}", "../README.md:7-15"],
    [':codex-file-citation{path="/Users/me/a.ts:5:4"}', "/Users/me/a.ts:5"],
    [
      ':codex-file-citation{path="/C:/work/a.ts" line_range_start=14 line_range_end=18}',
      "C:/work/a.ts:14-18",
    ],
    [":codex-citation{path=./build.sh lines=L10-L15}", "./build.sh:10-15"],
    [
      '::artifact-template{display_name="Report" skill_directory="/home/me/report"}',
      "/home/me/report",
      "folder",
    ],
    [":codex-directory-citation{path=docs}", "docs", "folder"],
    ["【F:src/task.ts†L5-L13】", "src/task.ts:5-13"],
    ["【F:README.md】", "README.md"],
    ["【/work/lib/a.ts†L8】", "/work/lib/a.ts:8"],
  ])
    assert.deepEqual(marker(source).target, { href, kind: kind ?? "file" }, source);
});

test("Spreadsheet, slide and document citations keep location hints out of the filename", () => {
  const source = marker(
    ':codex-file-citation{path="data.xlsx" purpose=source artifact_kind="workbook" sheet="Revenue Model" range="C27:D32"}',
  );
  assert.equal(source.title, "data.xlsx · Revenue Model · C27:D32");
  assert.equal(source.category, "Source · Workbook");
  assert.equal(source.target.href, "data.xlsx");
  assert.equal(
    marker(':codex-file-citation{path="draft.docx" page_number=4}').title,
    "draft.docx · p. 4",
  );
  assert.equal(
    marker(':codex-file-citation{path="deck.pptx" slide_number=3}').title,
    "deck.pptx · Slide 3",
  );
  const live = marker(
    ':codex-file-citation{path="remoteArtifactId" mode=live artifact_kind=presentation}',
  );
  assert.equal(live.target, undefined);
  assert.match(live.category, /Live/);
});

test("Inline, adjacent, emphasized, quoted, list and table markers share one parser", () => {
  const tag = ':codex-file-citation{path="src/a_b_c.ts" line=12}';
  const [paragraph, quote, list, table] = parseMarkdown(
    [
      "Przed **" + tag + "** " + tag + tag + " po.",
      "",
      "> " + tag,
      "",
      "- " + tag,
      "",
      "| File |",
      "| --- |",
      "| " + tag + " |",
    ].join("\n"),
  );
  assert.equal(
    parser.inlineToText(paragraph.spans),
    "Przed a_b_c.ts:12 a_b_c.ts:12 a_b_c.ts:12 po.",
  );
  for (const run of [
    paragraph.spans[1].spans,
    quote.paragraphs[0],
    list.items[0].spans,
    table.rows[0][0],
  ]) {
    assert.deepEqual(run[0], marker(tag));
  }
});

test("Code comments and future directives remain descriptive, even with quoted or nested fields", () => {
  const comment = marker(
    '::code-comment{title="Walidacja" body="Sprawdź \\"x\\" i {y}."\nfile="src/app.ts" start=21 end=23 priority=1 confidence=0.9}',
  );
  assert.equal(comment.category, "Code review · P1");
  assert.equal(comment.title, "Walidacja · app.ts:21-23");
  assert.equal(comment.body, 'Sprawdź "x" i {y}.');
  assert.equal(comment.target.href, "src/app.ts:21-23");
  for (const tag of [
    '::inbox-item{title="Done" summary="A report"}',
    '::browser-complete{title="Checked"}',
    '::git-commit{message="fix"}',
    "::archive-thread{}",
    "::automation-update{mode=create prompt=task}",
    ':codex-result{title="Information" args={"items":[{"x":"}"}]} path="/tmp/result" url="https://example.org"}',
    '::new-directive{title="Sample" command="run"}',
  ]) {
    const note = marker(tag);
    assert.equal(note.target, undefined);
    assert.doesNotMatch(markers.markerText(note), /^(?:codex-|:)/);
  }
});

test("Only explicit file and HTTP(S) references have a usable destination", () => {
  const web = marker(':codex-web-citation{url="https://example.com/doc?id=7" title="Guide"}');
  assert.deepEqual(web.target, { kind: "web", href: "https://example.com/doc?id=7" });
  assert.match(web.title, /example\.com/);
  for (const path of [
    "\\\\host\\share\\secret.txt",
    "//host/dir",
    "/\\host/dir",
    "~///host/file",
    "sandbox://host/dir",
    "sandbox:/%5chost/dir",
    "sandbox:../x",
    "sandbox:/tmp/%00",
    "javascript:alert(1)",
    "data:text/html,hi",
    "file:///tmp/x",
    "http:123",
    "mailto:a@b.com",
    "https://a.example@b.example/x",
    "a.txt:stream",
    "/tmp/bad\u0000x",
    "x\u202eexe.zip",
  ]) {
    assert.equal(marker(':codex-file-citation{path="' + path + '"}').target, undefined, path);
  }
});

test("Unfinished input, escapes, Markdown links, snippets and unrelated syntax stay literal", () => {
  const tag = ':codex-file-citation{path="a.zip"}';
  for (const source of [
    "::before{}",
    "Foo::Something{}",
    ":unknown{a=1}",
    "【普通】",
    ':codex-file-citation{path="https://example.com/abc',
    ":codex-file-citation{path=a path=b}",
    ':codex-file-citation{path="file',
    ":codex-file-citation{path=",
    ":codex-file-citation{",
    ':codex-file-citation{path="abc" path="https://example.org/fo',
    '\ue200link\ue202["Hello","https://example.org',
    ":codex-file-citation{malformed https://example.org}",
  ]) {
    assert.deepEqual(parseMarkdown(source)[0].spans, [{ kind: "text", text: source }], source);
  }
  assert.equal(parseMarkdown("\\" + tag)[0].spans[0].text, tag);
  assert.deepEqual(parseMarkdown("\x60" + tag + "\x60")[0].spans, [
    { kind: "codeSpan", text: tag },
  ]);
  assert.equal(parseMarkdown("[" + tag + "](https://example.org)")[0].spans[0].spans[0].text, tag);
  for (const fence of ["\x60\x60\x60", "~~~"]) {
    const example = fence + "md\n" + tag + "\n";
    assert.equal(parseMarkdown(example + fence)[0].code, tag);
    assert.equal(parseMarkdown(example)[0].kind, "plain");
  }
});

test("A citation directly after a URL never adds its attributes to the external address", () => {
  const href = "https://example.org:8080/doc?run=12:14#read";
  for (const tag of [
    ':codex-file-citation{path="/docs/task.ts" purpose="source"}',
    "【F:src/task.ts†L5-L13】",
    "\ue200cite\ue202turn2search4\ue201",
  ]) {
    const [url, ref] = parseMarkdown(href + tag)[0].spans;
    assert.equal(url.href, href);
    assert.equal(ref.kind, "marker");
  }
});

test("Legacy references, source placeholders and memory notes don't guess local targets", () => {
  for (const [source, title] of [
    ["【3†source】", "Source · 3"],
    ["【a8b221†L4-L8】", "a8b221 · L4–8"],
    [":contentReference[oaicite:2]{index=2}", "Source · 2"],
    ['::chatgpt-citation{index="0"}', "Source · 0"],
    ["\ue200cite\ue202turn2search4\ue202turn3view0\ue201", "Search 2.4 · View 3.0"],
    ['\ue200entity\ue202["place","Warszawa","Polska"]\ue201', "Warszawa"],
    ["\ue200filecite\ue202turn1file0\ue201", "File 1.0"],
  ]) {
    const ref = marker(source);
    assert.equal(ref.title, title);
    assert.equal(ref.target, undefined);
  }
  const memory = marker(
    "<oai-mem-citation>\n<citation_entries>\nMEMORY.md:5-9|note=[History]\n</citation_entries>\n<rollout_ids>\n123\n</rollout_ids>\n</oai-mem-citation>",
  );
  assert.equal(memory.body, "MEMORY.md:5-9 — History");
  assert.equal(memory.target, undefined);
  const adjacent =
    "Done.<oai-mem-citation><citation_entries>MEMORY.md:5-9|note=[History]</citation_entries></oai-mem-citation>";
  assert.deepEqual(parseMarkdown(adjacent)[0].spans, [{ kind: "text", text: "Done." }, memory]);
});

test("Streaming partial Codex markers and writing sections preserves Markdown and source offsets", () => {
  const source = [
    "Intro",
    ':::writing{variant="email" title="Hello" id=123}',
    "**Body**",
    "",
    "~~~",
    ":::",
    "~~~",
    ":::",
    "",
    ":::question_for_user{recommend=1}",
    "",
    "### Which?",
    "1. A",
    "2. B",
    ":::",
    "",
    '::code-comment{title="A"',
    'file="a.ts" start=3}',
    "",
    'See :codex-file-citation{path="/x y.png" purpose="output"} and 【F:src/task.ts†L5-L13】.',
  ].join("\r\n");
  verifyChunks(source, 1);
  const { blocks, starts } = parseMarkdownStream(source);
  assert.deepEqual(starts, [0, 1, 2, 4, 9, 11, 12, 16, 19]);
  assert.equal(blocks[1].spans[0].title, "Hello");
  assert.equal(blocks[2].spans[0].kind, "strong");
  assert.equal(blocks[3].code, ":::");
  assert.equal(blocks[6].items.length, 2);
  assert.equal(blocks[7].spans[0].target.href, "a.ts:3");
});

function verifyChunks(source, stride) {
  let previous;
  for (let i = 0; i < source.length + stride; i += stride) {
    const text = source.slice(0, i);
    const next = parseMarkdownStream(text, previous);
    const starts = [];
    assert.deepEqual(next.blocks, parseMarkdown(text, starts), text);
    assert.deepEqual(next.starts, starts, text);
    previous = next;
  }
}

test("Streamed Markdown matches a fresh parse at every boundary, including partial lines", () => {
  const source = [
    "# Plan",
    "Zażółć **gęślą** 🧑‍💻",
    "",
    "![A](a.png) ![B](b.png)",
    "",
    "Initial text",
    "header | header",
    "--- | ---",
    "x | y",
    "z | w",
    "",
    "- item",
    "",
    "  continued",
    "  - subitem",
    "1. numbered",
    "- [ ] task",
    "- ",
    "",
    "> quote",
    ">",
    "> next",
    "",
    "---",
    "## Plan",
    "[ref](#plan-1)",
    "```ts",
    "const value = 2;",
    "",
    "| not | a table |",
    "```",
    "after",
    "",
    "a | b | c",
    "- | -",
    "wrong | width",
    "",
    "~~~",
    "unfinished",
  ];
  verifyChunks(source.join("\n"), 1);
  verifyChunks(source.join("\r\n"), 1);
  verifyChunks(source.join("\r"), 7);
});

test("Streaming revisits a block boundary when a partial table or rule changes classification", () => {
  for (const tail of [
    "paragraph\n---ordinary text",
    "- a\n\n  a | b\n  - | -x",
    "> text\n---\nnext",
    "a | b\n- | -x\nnext",
    "![a](n) ![b](y)\nmore",
    "- \n1. \n2. hi",
    "a\n- \n- ---",
    "```\nold\n```unfinished\nmore\n```",
  ])
    verifyChunks("# Intro\n\nBody\n\n" + tail, 1);
});

test("Completed blocks keep their identity on append and rewrites discard stale content", () => {
  const initial = parseMarkdownStream("# A\n\nparagraph\n\n## B\n\ntrailing");
  const appended = parseMarkdownStream(initial.text + " text", initial);
  assert.equal(appended.blocks[0], initial.blocks[0]);
  assert.equal(appended.blocks[1], initial.blocks[1]);
  assert.equal(appended.blocks.at(-1).spans[0].text, "trailing text");
  assert.equal(initial.blocks.at(-1).spans[0].text, "trailing");
  assert.equal(parseMarkdownStream(appended.text, appended), appended);
  for (const text of [
    "",
    "# A",
    initial.text.replace("paragraph", "edit"),
    "# Replacement\n\n-p",
  ]) {
    const rewritten = parseMarkdownStream(text, appended);
    assert.deepEqual(rewritten.blocks, parseMarkdown(text));
  }
});

test("A newline commits the closing fence even before a paragraph follows", () => {
  const pending = parseMarkdownStream("```ts\n1\n```");
  assert.equal(parseMarkdownStream(pending.text + "x", pending).blocks[0].kind, "plain");
  const closed = parseMarkdownStream(pending.text + "\r", pending);
  const appended = parseMarkdownStream(closed.text + "\nNext", closed);
  assert.equal(appended.blocks[0], closed.blocks[0]);
  assert.deepEqual(appended.starts, [0, 3]);
});

function renderer(os) {
  const cache = [];
  let cursor = 0;
  const previous = {};
  const react = {
    createContext: (value) => ({ value }),
    memo: (component) => component,
    useRef: () => previous,
    useEffect: (effect) => effect(),
    useMemo: (build, deps) => {
      const i = cursor++;
      const last = cache[i];
      if (!last || !deps.every((dep, at) => Object.is(dep, last.deps[at]))) {
        cache[i] = { deps, value: build() };
      }
      return cache[i].value;
    },
  };
  const links = load("../file-link.ts", () => ({}));
  const ios = load("ios-selectable-prose.tsx", (name) =>
    name === "react/jsx-runtime" ? require(name) : name === "./markdown/hex-color" ? load("markdown/hex-color.ts", require) : {pathKind: () => null},
  );
  const mocks = {
    react,
    "react/jsx-runtime": require("react/jsx-runtime"),
    "react-native": {
      Platform: { OS: os },
      StyleSheet: { create: (styles) => styles },
      View: "View",
      ScrollView: "ScrollView",
      Text: "Text",
    },
    "./parse": parser,
    "./codex-marker": markers,
    "../../file-link": links,
    "./color-preview": { ColorPreview: "ColorPreview" },
    "../theme-tokens": { radius: {}, withAlpha: () => "" },
    "../ios-selectable-prose": { ...ios, IOSSelectableProse: "Prose" },
    "../../preferences": { useEnhancerPreferences: () => ({ codeMaxLines: 30 }) },
  };
  const { MarkdownView } = load("markdown/markdown-view.tsx", (name) => mocks[name] || {});
  const tokens = { scales: { reply: 1 }, replySpacing: 1 };
  return (text, props) => {
    cursor = 0;
    const root = MarkdownView({ text, tokens, variant: "document", ...props });
    return root.props.children.props.children;
  };
}

test("Table columns fit short proportional labels and still cap long unbroken text", () => {
  const [block] = renderer("web")(
    "| Element | Styl |\n| --- | --- |\n| Obramowanie | " + "x".repeat(200) + " |",
  );
  const table = block.type(block.props);
  const [header, rows] = table.props.children.props.children;
  const cells = rows[0].props.children;
  const width = (cell) => cell.props.style.at(-1).width;
  const padding = cells[0].props.style[0].paddingHorizontal;
  // The label alone exceeded 81 px in both themes in the web harness.
  assert.ok(width(cells[0]) - padding * 2 > 81);
  assert.equal(width(cells[0]), width(header.props.children[0]));
  assert.equal(width(cells[1]), block.props.context.metrics.columnMax);
});

test("A later token reuses rendered block inputs and preference changes refresh the styles", () => {
  const render = renderer("web");
  const text = "# Intro\n\nBody\n\n## Section\n\nSummary";
  const first = render(text);
  const extended = render(text + ".");
  assert.equal(first[1].props.block, extended[1].props.block);
  assert.equal(first[1].props.context, extended[1].props.context);
  assert.equal(first[1].props.context.styles.paragraph.fontSize, 14);
  const compact = render(text + ".", { variant: "compact" });
  assert.equal(compact[1].props.context.styles.paragraph.fontSize, 13);
});

test("Repeated heading anchors and source lines still highlight the right block after append", () => {
  const render = renderer("web");
  const text = "# Heading\r\nBody\r\n\r\n# Heading\r\nnext";
  render(text);
  const bySlug = render(text + " line", { anchor: "heading-1" });
  assert.equal(bySlug[2].props.children.props.block.kind, "heading");
  let y;
  const byLine = render(text + " line", {
    line: 5,
    onLinePosition: (top) => {
      y = top;
    },
  });
  assert.equal(byLine[3].props.children.props.block.spans[0].text, "next line");
  byLine[3].props.onLayout({ nativeEvent: { layout: { y: 120 } } });
  assert.equal(y, 120);
});

test("Native iOS selection still groups adjacent prose around fenced code while web renders separate blocks", () => {
  const text = "# Intro\r\n\r\nBody\r\n\r\n```js\r\n1\r\n```\r\nNext\r\n\r\n> quote";
  const ios = renderer("ios")(text);
  assert.equal(ios.length, 3);
  assert.equal(ios[0].props.markdown, "# Intro\n\nBody");
  assert.equal(ios[1].props.block.kind, "code");
  assert.equal(ios[2].props.markdown, "Next\n\n> quote");
  const web = renderer("web")(text);
  assert.deepEqual(
    web.map((entry) => entry.props.block.kind),
    ["heading", "paragraph", "code", "paragraph", "quote"],
  );
});

test("Native prose omits the closing line of a Codex block and preserves unrelated ::: lines", () => {
  const ios = renderer("ios");
  for (const opening of [':::writing{title="Hello"}', ":::question_for_user{}"]) {
    const source = opening + "\n**Body**\n:::\n\nAfter\n\n:::\n\nnext";
    for (const text of [source, source + " line"]) {
      const blocks = ios(text);
      assert.equal(blocks[0].props.block.spans[0].kind, "marker");
      assert.match(blocks[1].props.markdown, /^\*\*Body\*\*\n+After\n\n:::\n\nnext/);
    }
  }
});
