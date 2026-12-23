# Playwright

- [BrowserType.connectOverCDP](https://playwright.dev/docs/api/class-browsertype#browser-type-connect-over-cdp) — attach to the Chromium renderer of the isolated Obsidian instance via the WebSocket endpoint printed on startup. A new profile can also open a separate Settings window.
- [Page.waitForFunction](https://playwright.dev/docs/api/class-page#page-wait-for-function), [Locator.waitFor](https://playwright.dev/docs/api/class-locator#locator-wait-for) and [Locator.click](https://playwright.dev/docs/api/class-locator#locator-click) — verify the active document and wait for the plugin to load before interacting with dialogs. Check the rendered card and saved Markdown after a click.
