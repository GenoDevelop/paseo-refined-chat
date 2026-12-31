# Refined Chat

Refined Chat customizes how supported coding-agent conversations are displayed in Paseo. It provides structured tool cards, syntax-highlighted code and diffs, readable Markdown replies and optional controls for long tool or reasoning output.

## Text size and spacing

Three independent text-size controls cover **assistant replies**, **tool cards** and **code and terminal** output, each from **50% to 300%** (decimals allowed, default 100%). Reply line spacing is a fourth control, from 80% to 200%. A live sample shows how your choices affect chat, tools and long content. Browsers save settings locally. The native apps use profiles on the connected computer, shared by device class.

## Folding

You choose which cards start collapsed and which fold when they finish. The line threshold counts each displayed result once. Long terminal output, code, diffs and prompts can show a shorter preview. Copy still takes the entire block. Searching the active conversation can temporarily expand folded content. The plugin remembers recent cards you opened or closed yourself as you scroll.

## Colours

An optional custom accent, an optional colour for bold text, and optional `==highlight==` marks (off by default) draw from one palette or any hex colour.

## Cards, images and links

Shell, git, read, write, edit, MCP, eval, subagent, hub and Paseo tool calls get typed cards with a short summary of what each did, and failed edits are labelled as not applied. Images in replies and image reads show the picture with a viewer; remote images wait for a click unless you opt in. Links show where they go and warn when their text and target disagree.

## Finding a conversation entry

Open **Outline** to browse prompts, plans, questions and errors. On a phone, choose **Find in chat** to search the loaded conversation, including replies, thoughts and readable tool results. The arrows let you read the surrounding messages in the panel. **Select text** lets you copy a passage or add it to the matching chat draft when the host exposes that composer.

## File preview

A file path in a reply (`src/app.ts`, `C:\work\app.ts:55`) is a link. Pressing a file opens it read-only in a side panel, with syntax colours and line numbers. A line number (`app.ts:55`) marks that line and scrolls to it. A Markdown file opens rendered, with a button for its source, and its links to other files and headings work inside the panel, with a Back button. Pictures open drawn. The same applies to a file name on a read, write or edit card, which marks the line the call read or changed. A folder, or a file the panel cannot show, opens in your file manager instead. The setting **File paths in replies** switches between the panel and the file manager.

Text previews are limited to 1 MB, images to 3 MB and documents to 20 MB. Text and document previews stay inside the project unless you allow outside-project access. Image reads and file manager actions can access paths outside the project. Network paths are refused.

Codex file references open through the same file controls. HTML opens as source, with an isolated preview on the web and in apps with HtmlFrame. Browsers can display PDFs and download PDF or Word files. Native clients can zoom into a PDF one page at a time. Use the web app to save a document on your phone.

Other settings include an interface font, a code font (Iosevka, Paseo's own, or any installed font), code ligatures, frosted surfaces, user-message bubbles and Markdown presentation styles.

## Requirements and setup

- Requires Paseo **0.14.0 or later**. Use Node.js 22 or later on the daemon host. Native HTML previews and adding quotes to drafts depend on host APIs available in Paseo 0.22.4.
- Runs on the same machine/daemon as Paseo; no separate Refined Chat account or API key is needed.
- Works with conversation events that Paseo exposes to plugin timeline renderers. Coverage of specialized events may differ by agent provider.
- Disable Beautiful Chat and other plugins that replace the same timeline elements to avoid competing renderers.

The plugin uses a subset of Paseo's Markdown capabilities. Disable **Assistant markdown** in the plugin's settings to use Paseo's native rendering for features such as Mermaid diagrams, images or special file-path links. In that mode, the host's appearance settings control reply text size.

## Data access and permissions

Refined Chat receives the chat messages and tool results provided by Paseo. It uses official message IDs to recover attachment metadata from conversation history. The daemon reads local files for previews, highlights code and can reveal a path in the connected computer's file manager. Remote images in replies wait for your approval unless you enable automatic loading.

The plugin does not provide its own model service or require a separate external account. It does not add a separate network-based telemetry service. The configured agent provider may still receive chat data through Paseo as part of normal agent operation.

Git installation uses the locked production dependencies with npm lifecycle scripts disabled. A local build script packages the pinned PDFium library and its WebAssembly binary. The daemon renders PDF pages in a time-limited worker and sends a PNG to the phone. The plugin server runs with the daemon user's permissions.

For source code, known limitations and development documentation, see the [Refined Chat README](https://github.com/GenoDevelop/paseo-refined-chat#readme).
