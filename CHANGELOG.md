# Changelog

All notable changes to Refined Chat are documented here.
The project is an independent MIT-licensed fork of Beautiful Chat.

## [Unreleased]

## [0.7.0] - 2026-12-31

### Changed
- Adapt phone panels, image and code viewers, prompt folding and link warnings to narrow screens, large text and touch. Keep file and colour links interactive in iOS prose.
- Keep iPhone and iPad settings separate. Merge edits during connection and clear inherited permissions when switching hosts.
- Keep repeated thoughts in other conversations visible when grouping tool cards.
- Fit prompt bubbles to the text and images. Place the timestamp, copy button and token counts underneath so live usage does not resize the bubble.
- Make tool groups and cards more compact. Align tool labels, emphasize running and failed calls, separate change counts from durations and fit short commands beside Copy.
- Refine the File preview, Plan and Conversation outline panels with responsive controls, clearer file locations and feedback, and keyboard navigation. Restore reading positions when returning from linked files, comparisons and outline details.
- Isolate file navigation by workspace. Keep search and filter choices during history loads and render long outlines in a virtualized list.

### Added
- On phones, search loaded conversation entries from Outline, read adjacent messages and copy or quote a passage into the current draft.
- Display Codex file and source citations as inline references or standalone cards. Show review locations, document context and informational directives. Send archives to the file manager.
- Preview the appearance of a sample conversation, running and finished tool cards, and long content while editing settings. Expand the preview for more space or collapse it to focus on the controls.
- Render official Paseo UploadedImage attachments in enhanced prompt cards, including image-only prompts and Claude messages. Resolve image bytes through the daemon RPC for remote clients, retain filenames and viewer metadata, and show unavailable/oversized attachment placeholders.
- Raw/render toggle for HTML and HTM files in the side panel on desktop, web and native clients with HtmlFrame. Rendered HTML uses an opaque sandbox with inline scripts/styles and embedded resources; external subresources are blocked. Older native clients retain source view.
- PDF and Word document cards in the file side panel, with name, byte size and browser/desktop downloads. PDFs use the browser viewer on web and page-by-page local rendering with fullscreen zoom on iOS and Android. Document transfers preserve project boundaries, reject network paths and cap files at 20 MB.
- Route Codex sandbox artifact links to the existing file preview/file manager, including Windows drive paths and percent-encoded filenames. Preserve normal web links and existing file-access restrictions.
- Display prompt attachments as small expandable thumbnails below a separator and above token usage. The enlarged viewer shows decoded image byte size and dimensions from supported image headers.
- HEX color swatches in rendered prose and inline code, with an enlarged preview, transparency checkerboard, RGB/HSL values and HEX copying. iOS uses interactive spans for colour swatches.

### Fixed
- Decode Codex `sandbox:` URLs before loading Markdown images. Show a clear message for unsupported paths and fit wide screenshots within narrow replies.
- Keep search results, quoted selections and the latest reply footer in the correct conversation when two chats are open. Restore temporary search folds and preserve manual card choices across scrolling.
- Count each tool result once for folding. Distinguish cancellation from success, show the reported error for an unsuccessful edit, and keep the path available when a file card has no preview.
- Reuse finished Markdown blocks during streaming and highlight only the visible preview of folded code. Limit highlight cache size and ignore stale results.
- Keep card actions and status labels readable at narrow widths. Respect reduced motion, show the lower collapse button only on long cards and report clipboard failures.
- Refresh the conversation outline and plan list after updates arrive during an earlier history request.
- Prevent question-card mount/unmount updates from re-registering timeline transformers. Reproject user messages only when an answer duplicate actually becomes hidden, and keep ordinary tool cards unsubscribed from question updates.
- Remove Codex session-file image recovery, including large log reads and JSON parsing on chat load. Use only official Paseo attachments. Share all attachment-history pages across simultaneous prompts, retain only prompt metadata in the cache, and stop image retries for verified text-only messages.
- Render image-only prompts through daemon attachment recovery and keep thumbnails free of filenames and diagnostic source labels; filenames remain available in the image viewer.
- Recover official Paseo attachment metadata by exact message ID through daemon history when the client transformer omits images; this also works independently of the provider.
- Keep tool names on one line and constrain long command/path titles to the remaining header width, preventing vertically wrapped tool labels in narrow cards.
- Image viewer obtains intrinsic dimensions when metadata is missing, enabling zoom, pan, percentage, actual-size and fit controls for attached images too.
- Do not show HEX swatches for contextual PR/issue numbers or GitHub link labels, including numbers inside formatted text and inline code.

## [0.6.1] - 2026-11-14

### Fixed
- Render image-only prompts in enhanced cards even when attachment metadata must be recovered from daemon history. Omit empty text and diagnostic image-source labels.
- Clean Git installations no longer need to resolve a direct type-only import from `@getpaseo/client`; history cursor types are inferred through the supported plugin SDK.

## [0.6.0] - 2026-11-14 (withdrawn: clean-install issue)

### Fixed
- Multiple plan cards no longer overwrite one shared `live-plan` identity and repeatedly invalidate the conversation. Tool cards use their actual call ID, keeping plan history, side-panel updates and comparison scoped to the correct call.

### Added
- Experimental iOS prose selection reuses the installed enriched Markdown component with plugin typography. Compatible paragraphs, headings, lists and quotes share a selection area within an answer; prompts support partial selection too. Clipboard change notifications reset selection without reading clipboard contents or matching localized menu labels. Rich links, paths and unsupported blocks retain their existing renderer. Android and web retain their original text tree. Selection and reset were confirmed on an iPad; broader device validation is ongoing.
- Group headers count plans separately from other tools; plans keep the existing Other tools collapse settings.
- Diff blocks offer inline / side by side views and a fullscreen viewer, closed with its button, Escape on web or native back. The fullscreen viewer uses an opaque theme background and a single fixed toolbar. Copy preserves the original unified diff.
- Diff bodies retain source-language syntax colours, with backgrounds and markers indicating changes. C#, Razor and Java grammars are supported; unknown file types use neutral text rather than monochrome red/green.
- Plan comparison treats the open plan as the new version and the selected plan as the baseline: additions and removals describe changes made by the open plan.
- Compare with beside plan copy/export actions lets the reader select another plan from the same conversation, including earlier history, and inspect a directional Markdown diff. Identical plans show a no-differences message. Plans are never paired automatically.
- Plan cards, the side-panel reader and plan details opened from Outline offer Copy Markdown and desktop Export .md, preserving the original plan text. Outline's list stays free of export controls. Native clients offer Share Markdown through the system share sheet. Export filenames are derived from the plan heading.
- Experimental desktop outline navigation can use Paseo's private history window and viewport bindings to reveal an unloaded entry. It validates host, agent and history epoch, opens the destination card and its collapsed group, then keeps the card aligned until layout changes settle. Navigation supports cancellation and keeps the entry preview available when the installed Paseo version is unsupported.
- Conversation outline: use the visible Outline button beside the message composer, or `/outline`, for an agent's searchable index of prompts, questions, plans and decisions, and errors. Types have distinct icons, colours and independent toggle filters with search-aware counts. Routine file changes, reads and successful commands stay out of the index. Load earlier history and preview entries without mounting the corresponding chat cards.
- Codex and Claude plans remain readable in conversation history as expandable Markdown cards, with descriptive titles and approval outcomes reported by Paseo. Claude's pending ExitPlanMode is supported too. Open a plan in its workspace's side panel to keep it beside the conversation. An exact duplicate of Codex's technical implementation prompt is hidden from the view without changing history.
- Synchronous Codex question cards read structured timeline metadata, preserving question headings, option descriptions and answers matched by question ID.
- Codex async question cards retain their full options through the live permission API and archive question definitions on the daemon, so the cards survive plugin reloads. Matching request/answer rows are combined, and an exact duplicate user answer is hidden even in an automatically collapsed group. Older questions without archived options keep a text fallback.
- Questions (ask) is a separate card kind for start-collapsed and collapse-on-finish settings. Questions remain expanded by default; collapse-on-finish waits for all answers and respects the length threshold and manual card state.
- "Bar over runs of cards" (off by default): two or more tool and reasoning cards in a row get a bar above the first one. It says what they did ("Ran 3 commands, read 2 files, 1 thought"), shows "Working" or how many failed, and one press hides all the other cards or shows them again. Hidden cards are removed from the timeline through the timeline transformers, which are registered again so the host projects the list anew, so a closed run leaves no gaps; each card keeps its own open or folded state, which the bar never changes. The order of cards is the order on the page, since a call is stamped when it settles. A reply, a prompt, a to-do list or a notice ends a run. A tool call with no call id cannot be told apart and stays visible. A closed run opens again when the plugin is reloaded, and a long run the host draws only in part is counted by what is drawn.
- "Collapse runs of cards" (shown with the bar; Never by default): a run can close by itself, when cards have ended (cards still going stay drawn under the bar) or as soon as it has two cards. A failed card keeps its run open unless its kind starts collapsed, and a run you opened or closed with the bar is left alone.
- A path in command output is a link, as it is in a reply: pressing `src/a.ts(12,5)` in a compiler error, `C:\work\app\index.js:10:5` in a stack trace, `tests/test_a.py` after `File "…", line 12`, `docs/TESTING.md` in `git status`, or a path in a test failure opens it in the side panel (or the file manager, following "File paths in replies") at that line. This covers the output and the error output of Bash, PowerShell and other shell tools, `git`, eval cells, and tools whose result is plain text. A line written as `(12,5)` or `, line 12` is read as `:12:5` or `:12`. A URL, a version number and a network path are never links, and a path with a space in it is not found, because the output does not say where it ends. The link only reveals; nothing is run. A relative path is resolved against the agent's working directory, so one printed by a command that ran in another folder may not exist and then does nothing.
- Double tap on the full-size image preview zooms in around the tap, or back to fit when already zoomed. Two quick taps that did not move and used one finger count; a drag or a pinch never does. A double click does the same with a mouse.
- Shortcuts to the plugin's settings: a button in the header of every workspace (the blocks icon, "Refined Chat settings"), the `/refined` command in the message box, and "Refined Chat settings" in the Command Center. A workspace created while Paseo is running gets its button too.

### Changed
- Each group on the settings page is set apart by the accent: a 3 px accent edge, a tinted header, and the title and fold arrow in the accent colour. It follows "Custom accent colour".

### Fixed
- Settings are kept on Android. The Android client has no browser storage, so every setting was lost when the plugin reloaded or the app restarted. Such a device now saves its settings on the daemon, in a profile of its own named by platform, brand and model (for example `android:OnePlus:NE2213`), so a phone and a computer keep different settings; a device with browser storage is unchanged. A change is saved after about half a second. The daemon needs the plugin's settings store; if it has none, settings stay in memory as before.
- The title of a shell or git card is one line ending in an ellipsis, as it was meant to be. A long or multi-line command wrapped on Android and the second line was cut off by the row, because a selectable text ignores `numberOfLines` there; the title is no longer selectable on native, and its whitespace is collapsed.
- A question the agent asks the user shows what was asked and what was answered. The card only recognised a tool named `ask`, so the question tools of opencode (`question`), Claude Code (`AskUserQuestion`) and Codex (`request_user_input`) drew an empty card. It also read only the first question of a call, and a call can carry several. Every question now shows its full text, its options, the option picked (more than one for a multiple-choice question) or the typed reply, and a question never answered says so. The answer is read from the answers the host reports, or else from the `"question"="answer"` line the tools write.
- A Codex reasoning summary draws as one step per heading (`1. Checking current query state`) instead of one block of `**…****…**` text. Codex sends its headings with no blank line between them and then sends them all again as the finished summary, so a heading that touches another, or sits on the next line, starts a new step, and a heading already shown is not drawn twice. A bold line on its own titles the paragraph after it. Plain reasoning text, such as Claude's, is split as before.

## [0.5.0] - 2026-11-01

### Added
- "Code font": choose the font for code, diffs, terminal output and paths. Iosevka stays the default; "Paseo" follows the Code font set in Paseo's Appearance settings, live; "Custom" takes the name of an installed font and falls back to Paseo's Code font if it is missing. "Code glyphs" (ligatures or literal) applies to Iosevka only. Paseo's Code size is not followed: the "Code and terminal" text size still sets the size. Web and desktop follow Paseo's font; iOS and Android use the platform monospace for "Paseo".
- File and folder paths in inline code in replies (`src/app.ts`, `C:\work\app.ts:55`, `src/`, `~/app`) are links: pressing a file shows it in the file manager, as a file name on a tool card does, and pressing a folder opens it. A link has a file or folder icon and a hover bubble saying what it does. The link only reveals and never opens or runs a file. A path that does not exist does nothing. A folder needs a trailing separator or a drive or `~` root, so `and/or` and `/api/users` stay text. A path from a root with no extension and no trailing separator (`~/.gitconfig`, `C:\work\Makefile`) looks like a folder, so pressing it asks the daemon (`file.kind`, which only runs `stat`) and a file goes to the side panel.
- A "File preview" side panel: pressing a file path in a reply shows the file read-only, with syntax colours and line numbers; a Markdown file opens rendered, with a button for its source. A path with a line (`app.ts:55`, `app.ts:55-85`) marks that line and scrolls to it, a third of the way down the panel (in a rendered Markdown file, the block that holds the line is tinted). In a rendered Markdown file, a link to another file beside it (`docs/TESTING.md`, `../README.md#L12`) shows that file in the panel, with a Back button, and a link to a heading (`#usage`, `docs/X.md#usage`) scrolls to it and tints it; links to the web and to folders behave as before. A picture file opens drawn, with a Full screen button; one over 3 MB says so and points to the file manager. The daemon reads it only if it is inside the agent's working directory (symbolic links resolved), at most 1 MB and text; anything else, and every folder, goes to the file manager. The setting "File paths in replies" switches between the side panel (default) and the file manager. The Advanced setting "Preview files outside the project (at your own risk)", off by default, lets the panel read a text file outside the working directory too; network paths, the size limit and the text check still apply.

### Changed
- The path above the code or diff on a read, write or edit card is shown relative to the agent's working directory when the file lies inside it (`CHANGELOG.md`, not `C:\Users\you\project\CHANGELOG.md`). A file outside it keeps its full path, and pressing the path still opens the full one.

### Fixed
- A file name or path on a tool card (edit, read, write, and the path above a diff) now follows "File paths in replies" like a path in a reply: a file opens in the side panel, a folder in the file manager. It always went to the file manager before. A read marks the line it began at, and an edit the line it changed.
- The daemon refuses to reveal, read or look up a network path (`\\host\share`, `//host/share`): on Windows, looking one up contacts that host. This covers pictures and the line numbers of edit cards as well, which 0.4.0 did not guard.
- The Copy button on code blocks uses the host clipboard instead of the browser one, which native apps lack, and shows "Copied" only after the copy succeeded.
- The selection bar (Copy, Add to chat) and the find bar now use the interface font chosen in the settings. The selection bar passed the setting to CSS as a React Native name, which the browser ignored for System, and the find bar took the host font.

## [0.4.0] - 2026-10-31

### Added
- "Reply line spacing": a percentage (80% to 200%, default 100%) that sets the height of each line in assistant replies, apart from the text size. Body text, lists, tables and headings follow it; the gaps between blocks, tool cards and code do not.
- "Let Paseo fold tool calls and turns" (off by default). Paseo's Chat display can fold tool calls into one row, or a whole turn into its reply, but only for rows it draws itself, and this plugin replaces them with its own. With the setting on and Chat display set to Collapse tool calls, tool calls and reasoning are left to Paseo; with Collapse turns, prompts and replies are too. Rows are drawn once when they load, so after changing either setting reload the plugin or restart the app.
- Links in replies show where they go and look like links in Codex: an icon before the text (GitHub, mail or web), a dashed underline on hover, and the full address in a bubble above the link on hover. When the text reads as an address that differs from the real target, the icon turns into an amber warning and the bubble names both. File paths and links on tool cards get the same hover underline. Web and desktop only; a touch screen keeps its permanent underline.
- A command card (shell, git) says what the command did on the right of its header, folded or open: what git changed (`+53 −0`), how many lines the command printed (`8 lines`), or `no output`. A failed call keeps its exit code and a call that wrote to stderr shows none.
- Long prompts fold in the prompt bubble: past "Long prompts" lines (default 15, 0 never folds) a prompt shows its first rows behind a "Show full prompt" control. A long paragraph with no line breaks counts by about 70 characters a line. Copy still copies the whole prompt, and the find bar opens a folded prompt that holds the search.
- Code blocks in replies fold under the existing "Long code and diffs" limit, with the same "Show N more lines" control as tool cards.
- Choose which cards fold and when. "Cards to collapse when finished" picks the kinds (Shell and Git, Writes, Edits, Reads, Other tools, Thinking) that fold back up once they finish; a thinking stream stays open while it streams, then folds. "Cards that start collapsed" picks the kinds drawn folded from the start, even while running and when the call fails. "Collapse length" keeps a tool card open while its output, code and diff total fewer lines than the limit. An ask card never folds, and a card you opened or closed yourself keeps its state.
- Custom colours. The accent setting is a switch (off follows the Paseo theme) and ends in a Custom chip with a hue strip and a hex field, and a new Bold colour setting tints bold text in replies (off by default, then a palette colour or a custom hex). Accent, bold text and marks share one palette (soft pastels: Rose, Orange, Yellow, Green, Sky, Violet, a step deeper on light themes), so a name is the same colour everywhere, and each remembers its own custom hex when you switch to a preset and back. Saved Jade, Amber and Blue map to Green, Yellow and Sky. Adapted from the open upstream PR #7.
- Highlight marks: `==text==` in a reply draws as a highlighter mark. Off by default, since it is not standard markdown and the assistant writes it only when asked. The colour comes from the shared palette or a custom hex. Adapted from the open upstream PR #6.

### Changed
- The size of an edit, write or read (`+X −Y`, `N lines`, `lines A–B`) moved from beside the title to the right of the header, with the new command summary, so every card keeps its measurements in one place and a long file path no longer pushes them out.
- "Cards to collapse when finished" replaces the "Auto-collapse tools" switch (no kind selected means no folding), and "Cards that start collapsed" replaces "Collapse thinking" and covers tool cards too. Saved settings carry over: switch on selects every kind, "Collapse thinking" on selects Thinking.
- The settings page is grouped into collapsible sections (Appearance, Text size and spacing, Replies and prompts, Tool card folding, Long content, Advanced), with the open state remembered on the client. Each fold limit is now a switch with a number field that appears when it is on, instead of a number where 0 means off; saved values carry over. "Collapse length" became "Only fold longer cards". A kind chosen in "Cards that start collapsed" is dimmed in "Cards to collapse when finished", and the length limit dims when no kind is left to fold.
- The README is rewritten around the settings page and what the plugin does today, with new screenshots; OVERVIEW.md follows it.

### Fixed
- The Bash and Rust file marks, drawn in black or near black, were nearly invisible on a dark card. They now take the text colour, like the Markdown mark.
- A link whose text is a file name (`tool-collapse.ts`, `README.md`) no longer shows the amber warning: its extension looked like a domain that differed from the link target.
- A failed edit or write no longer shows a `+X -Y` count in its header, and a failed edit labels its diff as not applied, since nothing changed on disk.

## [0.3.0] - 2026-10-31

### Added
- Images in assistant replies: a paragraph holding only `![alt](src)` is drawn as the picture instead of an "Image" link: a small thumbnail with no frame, several in a row, with the description, size and weight shown over it on hover. Local files (`file://`) load through the daemon and `data:` images as they are. A remote `http(s)` image is a tile of the same size that names the server and waits for a "Load" click; the setting "Load remote images automatically (at your own risk)" lifts that, and is off by default because the agent writes the address. Pixel size and, where the server allows it, weight are read after a remote image loads.
- Pictures and image cards open in a viewer on click: never larger than the image's own size, the wheel zooms around the pointer, a drag moves it, two fingers pinch and move it on a touch screen, and buttons give zoom, 1:1 and fit. Esc, the close button or a click on the backdrop closes it.
- Folding also covers stderr, eval output and code, MCP input and response, GitHub replies, files and requests, and subagent prompts, under the same two settings. Hub cards are left whole.
- Long tool output folds after a finished call: command output keeps its start and end (default 20 lines) and file reads, writes and diffs keep their first lines (default 30), each behind a "Show N more lines" control. Both limits are settings; 0 turns folding off. Copy still copies everything, and the find bar opens the folded blocks that contain the search and folds them again on close.
- Edit cards show a diff for providers that report an edit as the replaced and replacement text only (Claude, Codex, opencode), instead of a bare "[Edit: diff applied]".
- Edit and write cards show `+X -Y` beside the file name; read cards show how many lines came back, or which (`lines 120-179`) when the read began mid-file.
- Diffs draw old and new line numbers in two columns. For a diff built from old and new text the daemon locates the written text in the file; if it cannot do so unambiguously, no numbers are drawn rather than wrong ones.
- A changed word or value inside a modified line is highlighted more strongly than the rest of the row.
- Reads that start mid-file number their lines from the real first line.
- Read, edit and write cards are titled with the file name alone; the tool is already named by the pill beside it.

### Changed
- Tool-card icons breathe only while the call is running; finished cards are still, which stops an animation loop on every card in a long chat.
- Turning "Frosted glass" off now drops the backdrop blur itself, not only the translucent tint, so surfaces are no longer re-filtered on every repaint.
- The time under a prompt or a reply always includes seconds, and carries the weekday (within a week) or the date (older) when the message is not from today. Prompts previously showed only the clock.

### Fixed
- Image and reveal paths keep spaces in file names: a path such as `my shot.png` was cut at the first space, and a `file://` URL with `%20` or a bare `%` no longer fails.
- A prompt that is only a pasted image is left to Paseo's own bubble instead of being redrawn as an empty one. A prompt with text and an image still loses the image in the enhanced bubble, because Paseo does not pass images to plugins; the "Enhanced prompt bubble" setting hands prompts back to the host.
- Shell tool cards show the full command: the header is one line ending in an ellipsis instead of cutting the command at 55 characters, and the expanded card shows the whole command above its output.
- PowerShell, pwsh, cmd and other command-line tools are drawn as shell cards with a `$ command` title. Previously they got the tool name as title and a `bash` label.
- A tool result delivered as a list of text blocks (as Claude does) is shown instead of "Command completed without output."
- A failed tool call now shows its error message. Providers that report the error as an object (for example Claude) previously rendered as `[object Object]` or as "Command completed without output."

## [0.2.0] - 2026-10-30

### Added
- First public Refined Chat release based on Beautiful Chat.
- Independent percentage controls for assistant replies, tool cards and code/terminal text.
- Decimal percentage input from 50% through 300%, with persistent preferences.
- Proportional Markdown typography and layout spacing for readable scaling.
- Optional auto-collapse of finished tool cards, respecting manual interactions.
- Optional collapsed reasoning and collapse controls at the bottom of long cards.
- Independent plugin ID, preference namespace and DOM/CSS identifiers.
- Project provenance and licenses for original code and embedded Inter/Iosevka fonts.
- Public catalog metadata, an inherited default chat screenshot and a dedicated listing overview. A new screenshot showing the added settings is still recommended before catalog submission.

### Changed
- Git installations prepare production dependencies from the existing lockfile without running npm lifecycle scripts.
- Auto-collapse and collapse-thinking remain **off** unless explicitly enabled.
- Minimum Paseo version for the listing metadata is 0.11.0.

### Attribution
- Original plugin: [ABorakati/beautiful-chat](https://github.com/ABorakati/beautiful-chat).
- Typography and folding architecture adapted from [Moyf's PR #9](https://github.com/ABorakati/beautiful-chat/pull/9).
- MIT license for code; SIL OFL 1.1 for embedded fonts.

### Verification
- The redesigned presentation was manually exercised in Paseo Desktop by the project maintainer. Clean release installation and packaging still require separate local verification.
- The initial repository has no GitHub Actions or hosted CI workflow.
- Maintainers and contributors should run `npm ci` and `npm run typecheck` locally before publishing changes.
