# localgrammar - Project Plan

## Vision

localgrammar is an open source, fully local grammar and spelling checker for Chrome.
Your text never leaves your machine.
There are no accounts, no telemetry, no paywalls, and no UI that covers what you are writing.

## Goals for v1

- Check spelling, grammar, and punctuation in English as you type, in any normal text field in Chrome.
- Show issues as quiet underlines, with a suggestion popover on hover or click.
- Offer an optional auto-fix mode that silently corrects high-confidence mistakes.
- Work on Windows, macOS, Linux, and ChromeOS by running entirely inside the extension.
- Make zero network requests, enforced by the manifest and by tests.

## Non-goals for v1

- AI rewrites, tone changes, or clarity suggestions (planned for a later phase with a local LLM).
- Languages other than English.
- Browsers other than Chrome.
- Google Docs, which renders text on a canvas and needs dedicated support later.
- Code editors embedded in pages (CodeMirror, Monaco), which are detected and skipped.

## Engine

The checking engine is [Harper](https://github.com/Automattic/harper), used through its `harper.js` package.
Harper is a rule-based checker written in Rust and compiled to WebAssembly.
It is not an AI model: it uses a dictionary and hand-written grammar rules, so it is fast, deterministic, and needs no GPU.
It is Apache-2.0 licensed and checks a paragraph in milliseconds.

Harper misses contractions typed with a space instead of an apostrophe, such as `don t` or `I m`, because both halves can be real words.
localgrammar adds its own rule for those, which takes priority over Harper wherever the two overlap.

All engine access goes through a small `Checker` interface owned by localgrammar.
This keeps Harper replaceable, and lets us add LanguageTool or an LLM later without touching the UI.

## Architecture

```
 Web page (any site)                       Extension
 ┌──────────────────────────────┐          ┌──────────────────────────────┐
 │ Content script               │ messages │ Engine host                  │
 │  - finds editable fields     │ ───────► │  (offscreen document)        │
 │  - extracts text             │          │  - Harper WASM, loaded once  │
 │  - draws underlines          │ ◄─────── │  - shared by all tabs        │
 │  - suggestion popover        │   lints  │                              │
 │  - applies fixes / auto-fix  │          │ Service worker               │
 └──────────────────────────────┘          │  - settings, per-site state  │
                                           │ Popup + Options pages        │
                                           └──────────────────────────────┘
```

### Content script

The content script detects editable fields: `textarea`, text-like `input` elements, and `contenteditable` regions.
It sends the field's text to the engine host after a short pause in typing (about 150 ms), and only re-checks changed paragraphs.
Only the most recently used field is checked.
Password, email, and other personal fields are skipped, as are code editors and fields that turn off spellcheck.
While a field is checked, the browser's own spellcheck is turned off for it, so that underlines do not overlap.
Text longer than 30,000 characters is left to the browser's spellcheck for now, because measuring it slows down typing.
All of our own UI lives inside a shadow root, so page styles cannot break it and our styles cannot break the page.

### Underlines

For `contenteditable` regions we use the CSS Custom Highlight API, which draws wavy underlines without changing the page's DOM.
Not touching the DOM is the main defense against breaking rich editors like Gmail or Notion.
The editor's content is read into plain text along with a map back to its text nodes.
Code, quoted email replies, and text that cannot be edited, such as mentions, are never underlined.
For `textarea` and `input`, whose text is not part of the DOM, we measure an invisible mirror with the same text layout and draw the underlines over the field.
The overlay is shown in the browser's top layer, and underlines are hidden wherever page content covers the text.

### Applying fixes

We select the range and use the browser's `insertText` editing command, in plain fields and `contenteditable` alike.
It keeps the native undo stack working and fires the events that frameworks like React rely on.
`setRangeText` is not an option, because it bypasses the undo stack.

Chrome does not fire `beforeinput` for scripted edits, so we send it first and only edit if the page does not cancel it.
Editors such as Slate update their own document in response to it.
Without it, the page shows the fix while the editor keeps, and later saves, the old text.
Selecting, editing, and deselecting happen in one step, because a key pressed while the text is selected would replace it.
If the page shows the edit at once, the cursor goes back immediately.
Otherwise the cursor stays at the fix until the page shows the result, because the editor's own cursor is there too.
Editors can also take a moment to catch up with the page after that, and Slate does both for single letters.
So after every fix, keys that type are held back until the page has gone a whole frame without changing the text or the cursor, usually one or two frames.
Then they are typed at the cursor, the same way fixes are made.
Edits that would delete hidden content, images, or anything else that is not in the text are refused, and fixes are not offered while the user is composing text with an input method.
Ctrl+Z (Cmd+Z on macOS) must always undo any fix localgrammar made, including auto-fixes.

### Engine host

Harper's WebAssembly is loaded once and shared across all tabs.
This keeps memory use low compared to loading the engine into every page.
The service worker creates an offscreen document on demand, and that document runs Harper in a dedicated worker.
The service worker cannot host the engine itself, because Chrome stops it when idle and it cannot spawn workers.

M0 measured this setup in Chromium through the real messaging path:

| Check                                 | Time         |
| ------------------------------------- | ------------ |
| First check, including engine startup | about 470 ms |
| Later short checks                    | about 6 ms   |
| 18 KB document                        | about 190 ms |

The full WebAssembly binary adds about 21 MB to the extension.

## Suggestion UX

- Issues appear as underlines only, colored by type: spelling, grammar, and style.
- Hovering or clicking an underline opens a small popover with the explanation and one-click fixes.
- The popover also offers "Ignore", which lasts until the page is reloaded, and "Add to dictionary" (M4).
- A keyboard shortcut jumps to the next issue and opens its popover (M4).
- No floating buttons, badges, counters, or sidebars on the page.

## Auto-fix mode

Auto-fix is off by default and is turned on from the popup.
Each category has its own auto-fix setting, so you can auto-correct everything or only what you trust:

| Category              | Examples                                | When it is applied            |
| --------------------- | --------------------------------------- | ----------------------------- |
| Spelling              | `problm` to `problem`                   | After you finish the word     |
| Grammar               | `I has` to `I have`, `the the` to `the` | After you finish the sentence |
| Style and conciseness | `very unique` to `unique`               | After you finish the sentence |

Fixes wait until you have moved past them, because the right fix often depends on the words that follow.
A misspelling is fixed once the cursor has left the word.
Other issues are fixed once the cursor has left a sentence that has ended, with punctuation followed by a space, or a line break.
A fix is never applied to the text you are typing, never in a field that does not have focus, and never in a way that moves your cursor.

Each category is set to one of:

- **Off:** never fix automatically. This is the default.
- **Certain:** apply a fix only when the engine offers exactly one suggestion.
- **Best guess:** apply the engine's top suggestion even when there are several.

Each auto-fix briefly tints the fixed text green so you notice it, and Ctrl+Z (Cmd+Z on macOS) undoes it.
A fix that you undo is never applied again on that page, but stays underlined.

Harper's rules cover spelling and grammar well, but its conciseness rules are limited.
For example, it does not flag `in order to`.
Its `WordChoice` kind also mixes real mistakes (`could of`) with style advice (`very unique`), and its first suggestion for `very unique` is `very special`.
Auto-fix therefore treats all of `WordChoice` as style for now, and classifying individual rules is planned for M4.
Rewriting whole sentences for clarity or brevity needs the later AI layer, which will plug into the same per-category auto-fix settings.

## Settings

- On or off globally, and per site.
- Auto-fix for each category: off, certain, or best guess (done in M3), and per site.
- A short "recent fixes" list in the popup to review and revert automatic fixes.
- Personal dictionary.
- Enable or disable individual rules.
- Dialect: American, British, Canadian, or Australian English.

Settings are stored in `chrome.storage.local`, and optionally `chrome.storage.sync` so they follow your Chrome profile, which uses your own Google account rather than any server of ours.

## Privacy guarantees

- The manifest requests no network permissions beyond what is needed to run on pages.
- The extension's content security policy forbids outgoing connections from extension pages.
- An end-to-end test types text on a page and asserts that the extension made zero network requests.
- No analytics, no crash reporting, no remote configuration.

## Tech stack

- **Language:** TypeScript in strict mode.
- **Extension framework:** WXT (Manifest V3, Vite-based, fast reload in development).
- **UI:** plain DOM code for everything injected into pages, to stay small, and Preact for the settings UI in M4.
- **Engine:** `harper.js` (WebAssembly).
- **Package manager:** pnpm.
- **Lint and format:** ESLint with type-aware `typescript-eslint` rules, plus Prettier.
- **Unit tests:** Vitest.
- **End-to-end tests:** Playwright, loading the real extension into Chrome against a set of test pages.
- **CI:** GitHub Actions running lint, type check, unit tests, and end-to-end tests on every pull request.
- **License:** Apache-2.0, matching Harper.

## Repository layout

```
localgrammar/
├── src/
│   ├── entrypoints/      # WXT entrypoints: background, content, offscreen, popup, options
│   ├── engine/           # Checker interface and Harper adapter
│   ├── fields/           # Field detection, text extraction, edit application per field type
│   ├── ui/               # Underlines, popover, shared components
│   └── settings/         # Settings schema, storage, per-site rules
├── tests/
│   ├── unit/
│   └── e2e/              # Playwright tests and fixture pages (textarea, contenteditable, React, etc.)
├── docs/
├── CLAUDE.md
└── README.md
```

## Milestones

1. **M0 - Foundation.** Done.
   Scaffold WXT, tooling, CI, and CLAUDE.md.
   Spike the engine host and measure latency.
2. **M1 - Textarea checking.** Done.
   Underlines, popover, and one-click fixes in `textarea` and `input` fields.
3. **M2 - Rich text.** Done.
   Tested with ProseMirror, Lexical, Slate, and Quill, comparing each editor's own document with the page.
   The same experience in `contenteditable`, tested on generic editors and React-controlled fields.
4. **M3 - Auto-fix.** Done.
   Auto-fix with a setting for each category, word and sentence timing, visual feedback, and undo.
   Keys typed while an editor is still applying any fix are held back and typed at the cursor.
5. **M4 - Settings.**
   Options page, personal dictionary, per-site controls, rule toggles and classification, a recent fixes list, and dialects.
6. **M5 - Hardening and release.**
   Test on real sites (Gmail, GitHub, Reddit, Slack web, LinkedIn), tune performance on long documents, and publish to the Chrome Web Store.

## Later phases

- An AI layer for deeper checks and rewrites, using Chrome's built-in Proofreader API (Gemini Nano) where available, or a local LLM through a small companion app (Ollama or bundled llama.cpp).
- Firefox and other Chromium browsers.
- Google Docs support.
- More languages, likely through an optional local LanguageTool backend.

## Main risks

- **Rich editors:** sites like Gmail and Notion react badly to outside DOM changes.
  We reduce this by never modifying their DOM except through native editing commands, and by testing real sites.
- **Underline positioning:** scrolling, resizing, and zoom can cause misaligned underlines.
  We recompute positions on scroll and resize, and cover this in end-to-end tests with screenshots.
- **Auto-fix trust:** one bad auto-fix makes users turn the feature off.
  We keep the allowed categories narrow and make undo reliable.
- **Harper coverage:** Harper has fewer rules than LanguageTool.
  The `Checker` interface lets us add a second engine if this becomes a real gap.
