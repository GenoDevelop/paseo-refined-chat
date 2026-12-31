# Manual verification guide

There is intentionally **no hosted CI**. Run these checks locally before merging
a change and after updating the Paseo SDK.

## Local checks

```powershell
npm ci
npm run typecheck
npm test
```

Run from the repository root, using the Node/npm version supported by Paseo.
No GitHub Actions minutes are consumed.

## Codex references

- With Assistant markdown on, render the following as reply text, then as fenced source.
  Check the archive card, clickable line range and inert browser summary in the reply.
  The code sample must retain every marker.

```text
:codex-file-citation{path="dist/Results 2027.zip" purpose="output"}

See :codex-file-citation{path="index.client.tsx" line_range_start=4 line_range_end=9} and 【F:README.md†L5】.

::code-comment{title="Check the import" body="Verify the path." file="index.client.tsx" start=4 end=9 priority=1}
::browser-complete{title="Checked the preview"}
```

- Use an existing local archive for the first line. With the panel selected, press the archive
  and verify it is selected in the file manager. Check that the source file opens at line 4.
  Switch to file manager mode and check both paths again. Verify that rendering alone performs
  no file access and that a live reference without a URL has no action.

## Phone checks

Repeat on iOS, Android and a touch browser. Test a narrow portrait layout, a short
landscape layout and large system text. Browser emulation cannot verify system file
pickers, native text selection, the software keyboard or safe-area padding.

- Switch hosts while offline. Remote images and outside-project reads should stay off
  until the correct profile arrives. Edit another setting before reconnecting. Check the
  saved settings on a second launch and verify that an iPad keeps its own choices.
- Copy a folded prompt and expand it. Try a bare file name and a colour swatch inside
  formatted iOS prose. Cancel a mismatched link and check the URL in the confirmation.
  Approve a remote image and change its URL. The new image must wait for consent.
- Use **Outline → Find in chat** to find a reply, an edited line, a command and a failure.
  Load earlier entries, inspect the previous and next messages and return to the same search.
  Use **Select text** to copy or append an indented snippet to an existing draft. Verify
  that another conversation stays unchanged and that nothing is sent.
- Open a multipage PDF. Check page navigation, fullscreen zoom, portrait and landscape,
  a damaged file, an oversized file and a file outside the project. Verify that the
  browser still downloads a PDF and a DOCX with identical bytes. Switch HTML between
  source and rendered view and confirm that remote images stay blocked.
- Open and close a diff, a plan comparison and the image viewer. Keep the header reachable
  above the keyboard and under a cutout. Share a plan and cancel. Collapse a group, then load
  the same thought text in a second conversation and verify it is visible there.

## Conversation regressions

- Open two chats side by side. Find a phrase inside the folded part of a code block with
  Ctrl/Cmd+F. Check the match count, change the query and close with Escape. Only the active
  chat should move. A manually opened block should remain open.
- Select indented code, then use **Add to chat**. Check the target composer, indentation and
  the other draft. Deny clipboard access and check that Copy reports a failure.
- Scroll a manually opened card out of view and back with grouping off, then with it on.
  Use the bottom **Collapse** button on a long card and verify its header is visible.
  Check that short cards have only the header control.
- Compare a successful edit, a canceled edit and a failed edit with and without a patch.
  Check that only a successful edit shows change counts. Open the file from an empty card.
- Try both themes at narrow widths with tool text at 100%, 150% and 300%. Check MCP,
  approvals, terminal output, settings and the inline and split diff controls. Switch on
  reduced motion and verify that indicators and disclosure arrows settle without animation.
- In a long streaming reply check lists, incomplete fences and the final text. Copy a
  folded code block and compare its full text. Open an image-only prompt and check the
  loading and unavailable states without an empty Copy action.
- Send a short prompt and watch the token counts arrive. The bubble should keep its size
  and position. Verify that the footer wraps at narrow widths and at 300% text size.
  Copy a folded prompt and compare the entire original, including whitespace. Open and
  close both pasted images and uploaded files, then check the prompt in the settings preview.

## Settings preview

- On a wide desktop, scroll the settings and verify the preview stays alongside the controls.
  Resize to a narrow panel. Check that the preview moves above the settings and can be collapsed.
- Enter `150` in **Assistant replies**. Confirm that the preview grows immediately while the
  conversation keeps its saved size until Enter or blur. Verify the same behaviour for valid
  custom colours, font names and line limits. Invalid numbers must leave the saved value intact.
- In **Tools**, select **Running**, enlarge the preview, open a fullscreen diff and press Escape.
  The expanded preview should remain open in Running mode. Close it and check the inline preview.
- Set card grouping to **When finished** and collapse reads on completion. Change the minimum
  from 10 to 50. The 42-line sample should open and the containing group should remain visible.
- Check the three **Long content** samples, then reset defaults. No sample operation should open
  a real file, run a command, change a live card or insert text into a conversation.

## Typography

- Open **Settings → Plugins → Refined Chat**.
- Test each percentage field with `100`, `112.5`, `127,5` and `200`.
- Test invalid/empty/non-numeric input and values outside **50–300**. An
  invalid field must show a warning without changing the saved value.
- Press Enter and click outside the input to confirm both commit paths.
- Reload Paseo and verify that the last valid values persist independently.
- Use **Reset defaults** and check all scales return to 100%.
- In a long Markdown reply verify headings, lists, tables, inline code and
  code fences; increasing Reply should not change code-fence font size.
- Test a large Bash output, diff, file read, and MCP card. Increasing Tool
  should not alter body text of a fenced code block; increasing Code should
  not alter card titles and status badges.
- Confirm terminal and diff line numbers remain aligned when Code is larger.
- Compare Document, Compact and Terminal Markdown variants.
- Verify changes in both light and dark themes and at a narrow desktop width.

## Collapsing behavior

- Defaults: nothing folds on its own. "Only fold longer cards" and the
  per-kind lists are empty.
- Under "Collapse when finished", pick a kind, start a long call of that kind
  and watch it finish. The card should fold on success if untouched.
- Under "Start collapsed", pick a kind: its cards open folded, even if the call
  later fails. Those kinds appear dimmed and locked under "Collapse when
  finished". When every kind starts collapsed, "Only fold longer cards" dims.
- A manual expand or collapse must not be overridden.
- Failed calls stay open unless start-collapsed. Questions (ask) can be selected
  independently for start-collapsed and collapse-on-finish; unanswered questions
  stay open on finish. Check a Codex async question folds when its answers arrive.
- A failed edit or write shows no `+X -Y` count, and a failed edit labels its
  diff "Not applied".
- Verify the **Collapse** action at the bottom of an expanded long card.
- Turn on **Bar over runs of cards**. Two or more consecutive cards get a bar
  with the step count, a breakdown by kind and a disclosure arrow. Wide bars also
  show **Expand** or **Collapse**. Press the bar to hide the cards without gaps.
  Press it again and verify each card returns to its previous state.
  A card that arrives while the run is closed shows under the bar. A reply or
  a prompt between cards starts a new run, and a single card has no bar. Check an
  old conversation, scroll up through a long history, and fold and unfold a run
  several times: the counts and the description must match the cards and not
  change.
- With the bar on, set **Collapse runs of cards** to When finished: a run folds
  its ended cards while a card still going stays drawn under the bar, unless a card failed (the bar says how many). Add that
  card's kind to Cards that start collapsed: the run now closes. Set it to Always
  and watch a run close as it grows, the bar saying Working. A run you opened or
  closed with the bar is not closed again by itself. With the bar off, the setting
  is not shown.
- Switch the rules off again and verify the original display returns.

### Tool card layout

- Compare the same cards before and after the change at narrow and wide chat
  widths, with light and dark themes and independent code and tool text sizes.
  Check individual heights, including running groups, failures, plans, long
  commands and five-digit diff counts. Cards should stay the same height or shrink.
- Verify a short command shares a line with **Copy** when space permits. A long
  command must wrap without overlapping the button. Copy the full command.
- Use Enter and Space on a group and on an individual card. Check the disclosure
  arrows and accessible expanded states, and that **Open panel** on a plan leaves
  the card open or folded as it was. Repeat in the **Tools** preview where applicable.

## File preview

- Open separate files in two workspaces. Follow a link near the end of one Markdown file.
  Press Back and verify the previous reading position, then verify the other workspace.
  Press Enter on a local link to a heading and a line. Neither should add an extra Back step.
- Replace a slowly loading file with HTML. Check that the source appears first, even after
  previewing a different HTML page. Verify a missing file and a failed file-manager request.
- Try narrow and short panels in both themes, including enlarged text. Keep the controls
  reachable and verify that PDF and HTML frames shrink within the remaining height.

Use a project that holds a Markdown file with a heading, a link to another file and a link to a heading.

- Press a file path in inline code in a reply: the side panel opens with the
  file, syntax colours and line numbers. Press another: the panel shows that one.
- Press `file.ts:55`: the line is marked and scrolled to. Press a Markdown file
  with a line: the block holding it is tinted.
- In a rendered Markdown file, press a link to another file (Back returns), and a
  link to a heading (it scrolls and tints).
- Press the file name on a read card and an edit card: the panel opens at the
  line the read began at and the line the edit changed. The path above the code
  is relative to the working directory, and a file outside it keeps its full path.
- Press `~/.gitconfig` and a folder path (`src/`): the first opens in the panel
  if it is a file, the second opens the file manager.
- Open a picture (a panel with a Full screen button) and one over 3 MB (a message).
- Open a file outside the project: the panel says why, until **Preview files
  outside the project** is on. A network path never opens.
- Switch **File paths in replies** to the file manager: nothing opens in the panel.
- Run commands whose output names files, in Bash and in PowerShell: `git status`,
  a failing `tsc` or test run, a Node or Python stack trace. A path with a line
  (`src/a.ts(12,5)`, `app.js:10:5`, `File "t.py", line 12`) opens the panel at
  that line, in the output and in the error output alike. A URL, a version number
  and a `\\host\share` path stay plain text.

## Conversation outline

- Type a query and change a filter before the first history page arrives. On desktop check
  Space and Enter on filters. Open a row below the fold and return to it. Switch to another
  conversation and verify it has its own entries, filters and selection.
- Scroll a long plan, compare with an earlier version, then close the comparison. Verify
  the plan stays at its original position. Open another plan and verify it starts at the top.

- Click Outline beside the message composer, or use `/outline`, in an agent
  conversation. Both open the same agent's panel. Prompts, questions, plans and decisions,
  and failures appear newest first. Successful file changes, ordinary reads and
  successful shell output stay out of the index. Failed edits remain visible as errors.
  New history updates the panel.
- Select an entry to read its content, then return to the outline. Search filters
  loaded history. Load earlier history extends the index without duplicating calls.
- Toggle the coloured Prompt, Question, Plan and Error filters independently.
  Search and types combine; turning every type off shows an explanatory empty
  state. Refresh and loading older history preserve the selection.
- Technical plan/answer prompts disappear only when the matching content exists.
- On desktop, Find in chat jumps to an already mounted row. For an unloaded row,
  the experimental adapter loads a native window around its sequence and uses
  that chat's viewport to reveal it, including a collapsed card group. Cancel jump
  or scroll the chat manually to cancel. A different host/agent, stale epoch or
  unsupported private runtime must leave the preview readable and show a message.
- Collapse the destination card itself and its group, then jump to it from Outline.
  Both open before navigation completes. Repeat with start-collapsed and automatic
  collapse enabled: explicit navigation keeps the destination open. Closing it
  manually afterwards must still work.
- Switch agents: no entries from the previous conversation remain. Simulate an
  offline daemon and check the error and Refresh action. Check the panel on native:
  previews work while the unsupported chat-jump action is absent.

## Plans in history

- Open Compare with beside the copy/export controls in a plan card, the plan side
  panel and Outline's plan details. Choose another plan from the same conversation:
  Current plan (new) is the open plan and Baseline (old) is the selected one;
  green lines were added by the current plan and red lines were removed. Lines have
  the correct direction. The source call is excluded from the picker.
- Load earlier history if the second plan is older. Identical plans report no
  differences. Change the target or close comparison. Switch the source plan or
  agent and verify that the previous comparison does not remain on screen.

- In both the plan card and side panel, Copy Markdown copies the original source,
  including Polish text, code fences and links, without approval messages or badges.
- Open a Plan entry from Outline: its detail view offers the same copy/export
  actions using the original Markdown. The outline list and non-plan detail views
  do not show those actions.
- On desktop, Export .md starts a download named after the plan heading. Open it
  in an editor and compare the source. Check a title with punctuation and an
  unusually long title. On native, Share Markdown opens the system share sheet;
  canceling it must not claim a successful share.
- Switch the selected panel plan after copying: old action feedback clears and
  copying/exporting uses the newly selected plan. Clipboard/download failures
  show an error instead of claiming success.

- In Claude, `ExitPlanMode` with plan detail renders as Awaiting decision before
  approval. Its `plan_approval` update retains the Markdown and shows the outcome.

- Find Codex `plan` and `plan_approval` entries, including an accepted and a rejected
  plan. Expand them: headings, lists, tables and fenced code render as Markdown.
- Approval cards show Awaiting decision, Approved or Rejected only as reported by
  Paseo. A historical plan without an outcome shows Proposed plan.
- Press Open in side panel. The plan remains beside the conversation, and opening
  a different plan replaces it. A panel in another workspace keeps its own plan.
- Leave the panel open while accepting or rejecting that plan: its status updates
  when the corresponding history card receives the outcome. Reopen the conversation
  and check that plans remain readable from history.

## Questions the agent asks

Ask an agent to use its question tool, with one question and then with several
(in opencode, Claude Code and Codex if available).

- Each question shows its full text, then its options, with the recommended
  one badged.
- After you answer, the picked option is ticked and an "answered" line repeats
  it. A multiple-choice question ticks every pick.
- Type your own reply instead of picking: the line reads "typed" and no option
  is ticked.
- A call with several questions lists all of them, each with its own answer; the
  title reads "first question (+N more)".
- Dismiss the prompt without answering: the card says "no answer recorded".
- While it waits, the card stays open unless Questions (ask) is selected under
  Cards that start collapsed.
- In Codex, answer an async question with an option containing a comma. All
  options remain separate and the selected one is ticked. Reload the plugin:
  captured options and the selected answer should survive through daemon storage.
- Also test synchronous Codex `request_user_input`: questions, option descriptions
  and selections come directly from timeline metadata, including on history replay.
- Codex questions without archived definitions retain their readable text fallback.
- A Codex answer's duplicate user message disappears without a gap, including
  when its question card belongs to an automatically collapsed run. A message
  with different or additional text remains visible.
- With both Questions (ask) collapse settings off, an answered card remains open.
  Enable collapse-on-finish: it folds after all answers arrive, unless touched.

## Interoperability

- Keep the original Beautiful Chat plugin disabled. Both intercept the
  same Paseo timeline and should not be activated simultaneously.
- Check rendering separately in Codex and Claude Code conversations.

## Current verification status

Experimental iOS selection: run `node tests/ios-selectable-prose.test.cjs`.
On a native iPad, select across adjacent prose paragraphs, headings, lists and
quotes, including bold and inline code, copy using the system menu, then immediately select another range
in the same message and in a prompt. Repeat with another system language.
Copy should appear once and the previous selection should clear. Clipboard
content is never read by the selection reset listener. If the private Expo
module is unavailable, automatic reset is unsupported. Check Android and web
retain their original selection behavior. Selection across separate timeline
messages is not implemented. Rich links, paths and other blocks still use the
existing renderer. The owner confirmed partial selection, cross-block selection
within one answer and copy/reset on the native iPad app. Cross-message selection
was investigated and intentionally left out. Android and web visual regression
checks and additional iOS versions remain unverified. The adapter uses private
React/Expo bindings and may fall back to the existing renderer on another host.

Run `node tests/plan-history.test.cjs` to verify that mounting and reprojecting
two different plans converges without repeated history invalidation. On a long
conversation containing multiple plans, enable Refined Chat with grouping both
on and off: the conversation should remain responsive, and each plan should open
its own text in the side panel and comparison picker.

Run the focused parser, archive and collapse tests with
`node tests/ask-question.test.cjs`, `node tests/question-archive.test.cjs` and
`node tests/tool-collapse.test.cjs`. `npm run typecheck` must also pass.
Check UI changes by hand in a running Paseo (`paseo plugin reload`) on a dark
and a light theme. Each PR states what was and was not exercised.


## Diff views and syntax colours

Run `node tests/diff-view.test.cjs` and `npm run typecheck`.
In an edit card, check a C# or Razor diff: keywords, strings and comments
retain source colours while additions/removals have tinted backgrounds.
Switch Inline / Side by side: old content stays left, new content right,
context aligns, and unequal additions/removals leave empty cells. Check line
numbers and a multi-hunk change. Open Fullscreen from a folded long diff:
the viewer shows all rows while the chat block stays folded. Close with the
button, Escape on web or Android back. Copy still returns the original patch.
Repeat on a narrow viewport and both themes; check a plain-text diff and the
plan comparison too. Unknown file types should have neutral body text.

- In dark and light themes, fullscreen has an opaque theme background and one
  fixed toolbar; scrolling the diff does not hide Close, layout switching or Copy.
- Group a plan with a thought and another tool: its summary counts the plan
  separately, including while closed. Plan collapse preferences remain Other
  tools; no new Plan setting should appear.
