# localgrammar

Open source, fully local grammar and spelling checker for Chrome, built as a Manifest V3 extension.
The full plan and milestones are in `docs/plan.md`.

## Commands

- `pnpm dev` - run the extension in a development Chrome with hot reload.
- `pnpm build` - production build into `.output/chrome-mv3/`.
- `pnpm typecheck`, `pnpm lint`, `pnpm format:check` - static checks.
- `pnpm test` - unit tests (Vitest, Node).
- `pnpm test:e2e` - builds, then runs Playwright with the real extension loaded in Chromium.
- `pnpm check` - everything above; run it before considering a change done.

## Architecture

- `src/engine/` owns all checking.
  `types.ts` defines the engine-agnostic `Issue` and `Checker` types, and `harper-checker.ts` adapts Harper to them.
  `contraction-checker.ts` adds our own rules for what Harper misses, and `CombinedChecker` lets them win where both report an issue.
- Callers send a `CheckRequest` to the service worker (`src/entrypoints/background.ts`).
  It creates the offscreen document on demand and forwards the request.
- The offscreen document (`src/entrypoints/offscreen/`) keeps one dedicated worker (`src/entrypoints/engine-worker.ts`) that runs Harper for all tabs.
  The worker and `harper.wasm` are built as real files inside the extension (paths in `src/engine/paths.ts`), because Chrome only runs workers from the extension's own origin, including under `pnpm dev`.
- Message shapes live in `src/engine/protocol.ts`.
- The content script (`src/entrypoints/content.ts`) runs one `FieldSession` (`src/content/field-session.ts`) for the most recently used field.
- `src/fields/` decides which fields are checked, and reads and edits them through the `Field` interface.
  `PlainField` handles `textarea` and `input`, and `RichField` handles `contenteditable`.
  `rich-text.ts` turns an editor's DOM into text with a map back to its text nodes.
- `src/content/auto-fix.ts` decides which fix to apply automatically and when the user has finished the word or sentence; `FieldSession` applies it and remembers undone fixes.
- `src/settings/` holds the settings, stored in `chrome.storage.local` and edited in the popup.
- `src/ui/` shows issues through the `Underlines` interface, and fixes in `popover.ts`.
  `MirrorUnderlines` measures plain fields with `text-mirror.ts` and draws over them, and `HighlightUnderlines` uses the CSS Custom Highlight API for rich text.
  Use `paddingBox` for field geometry, because Chrome's `clientWidth` and `clientLeft` mean something different for an `input`.

## Rules

- Never make network requests from extension code.
  ESLint bans `fetch`, `XMLHttpRequest`, `WebSocket`, and `EventSource`, the CSP blocks them, and an e2e test asserts none happen.
- Only `src/engine/` and the engine worker may import `harper.js`; everything else uses the types in `src/engine/types.ts`.
- Issue offsets are UTF-16 code units, matching JavaScript string indices.
- Content scripts must not mutate a page's DOM inside editors except through native editing commands (`insertText`, `delete`).
  Never use `setRangeText` or set `value`, because they break undo.
  Never wait (`await`) while text is selected for an edit, because the user's next key would replace it.
  Always edit through `replaceSelection` or `runEditingCommand`, which send the `beforeinput` event that editors need to keep their own document in sync.
  After a rich text edit, `RichField` holds back typed keys until the editor has settled, then types them at the cursor.
  The only attribute we change is `spellcheck`, which is restored when checking stops.
  Our own UI lives in a shadow root.
- WXT auto-imports are disabled; import everything explicitly (for example `import { browser } from 'wxt/browser'`).
- TypeScript is pinned to 6.0 because `typescript-eslint` does not support TypeScript 7 yet.
- Every behavior change comes with a unit or e2e test.
  Changes to how rich text is edited must pass `tests/e2e/rich-editors.spec.ts`, which compares the DOM with the editors' own documents.
