# Local GUI server

The daemon serves the local GUI next to the Unix socket. The GUI pages are not built yet; this page
describes the server and the sign-in. The plan for the rest is in
[plans/local-gui.md](plans/local-gui.md).

## Where it listens

`DaemonServerWebSocket` listens on `127.0.0.1` only, on a free port that the OS picks at start.
`GuiOrigin` holds the address (such as `http://127.0.0.1:53121`). Nothing about it is written to
disk.

| Path            | What it does                                                  |
| --------------- | ------------------------------------------------------------- |
| `POST /session` | Swaps a one-time sign-in code for a session token             |
| `GET /rpc`      | WebSocket: Effect RPC with JSON frames, `DaemonGuiServedRpcs` |
| anything else   | 404                                                           |

Every request must have our `Host`, so a page that points its own name at `127.0.0.1` (DNS
rebinding) gets nothing. `/session` and `/rpc` must also have our `Origin`, so another web page
cannot call them.

## How a tab signs in

1. `gui.createSignInLink` (Unix socket only) makes a code and answers `<origin>/#code=<code>`.
   A code works once, for `SIGN_IN_CODE_LIFETIME` (60 seconds).
2. The page sends `POST /session` with `{ "code": "<code>" }` and gets `{ "token": "<token>" }`.
   A used, old or unknown code gets 401.
3. The page opens `/rpc?token=<token>`. A missing or unknown token gets 401 before the upgrade.

`GuiSignInMemory` keeps codes and tokens in daemon memory only, so a daemon restart ends every
session. Codes and tokens are 32 random bytes, `Redacted` in every type, and tokens are compared in
constant time.

## What the GUI cannot call

`DaemonGuiServedRpcs` is what the daemon serves, less `rpcsTheGuiNeverGets`: `task.gitCredential`
(the forge token is for git only), `daemon.shutdown`, and `gui.createSignInLink`. The handlers are
the same ones the Unix socket uses (`DaemonHandlersForEveryTransport`).
