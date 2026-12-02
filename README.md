# localgrammar

An open source grammar and spelling checker for Chrome that runs entirely on your device.

- **Fully local.** Your text never leaves your machine, and the extension makes no network requests at all.
- **Free and open.** No accounts, no telemetry, no paywalled features.
- **Out of your way.** Quiet underlines instead of floating buttons and sidebars.

localgrammar is powered by [Harper](https://github.com/Automattic/harper), a fast rule-based grammar engine compiled to WebAssembly.

> **Status:** early development.
> Checking works in plain text boxes and rich text editors (`contenteditable`), but not in Google Docs.
> Automatic fixes can be turned on for each category in the popup.
> Other settings, such as a personal dictionary, are not built yet.
> See the [plan](docs/plan.md) for milestones.

## Development

Requirements: Node.js 24 or newer and pnpm.

```bash
pnpm install
pnpm dev
```

`pnpm dev` opens a development Chrome with the extension loaded and reloads it as you edit.

To load a production build into your own Chrome, run `pnpm build`, open `chrome://extensions`, turn on Developer mode, choose "Load unpacked", and select `.output/chrome-mv3`.

### Checks

```bash
pnpm check
```

This runs the type checker, linter, formatter check, unit tests, and end-to-end tests.
The first end-to-end run needs Playwright's Chromium: `pnpm exec playwright install chromium`.

## License

[Apache-2.0](LICENSE)
