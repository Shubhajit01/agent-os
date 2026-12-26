# gui

Who may use the local GUI, and where it listens (docs/plans/local-gui.md, D3).

- `GuiSignIn`: one-time sign-in codes and session tokens, in daemon memory only.
- `EmbeddedGuiFiles`: the GUI files inside a compiled binary, given by its entry.
- `BrowserOpener`: opens a sign-in link through a private page, in an app window of a Chromium
  browser, else in the default browser.
- `GuiOrigin`: the origin of the GUI server (`http://127.0.0.1:<free port>`).
- `GuiSignInHandlers.ts`: `gui.createSignInLink` (Unix socket only).
- `live/GuiSignInMemory.ts`: codes and tokens in a `Ref`, random from `crypto.getRandomValues`.
- The server itself is a transport: `DaemonServerWebSocket` in `rpc/`.

How a browser tab signs in:

1. `agent-os open` calls `gui.createSignInLink` over the Unix socket and opens
   `<origin>/#code=<code>`. The code works once, for `SIGN_IN_CODE_LIFETIME`.
2. The page sends `POST /session` with `{ "code": "<code>" }` and gets `{ "token": "<token>" }`.
   The server checks Host and Origin here too. The page keeps the token in `sessionStorage` and clears the fragment with `history.replaceState`.
3. The page opens the WebSocket at `/rpc?token=<token>`. The server checks Host, Origin and the
   token before the upgrade. The token goes in the query, not in a subprotocol, because the Bun
   server cannot send the subprotocol back; a WebSocket address is not kept in the browser history.
4. With no valid code or token, the page shows "Run `agent-os open` to connect".

- Docs: [docs/plans/local-gui.md](../../../../docs/plans/local-gui.md).
- Writes to disk: Yes: `BrowserOpenerSystemCommand` (`open-gui.html` in the setup daemon folder).
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
