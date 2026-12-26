import { Context } from "effect"

/**
 * Where the GUI server listens. `DaemonServerWebSocket` picks a free port on `127.0.0.1` at start
 * and provides this, so no port number is configured or written to disk. Only a process started by
 * a restart gets the port of the process before, from `GuiHandover`.
 */
export class GuiOrigin extends Context.Service<
  GuiOrigin,
  {
    /** Such as `http://127.0.0.1:53121`. The server accepts only this Origin and this Host. */
    readonly origin: string
  }
>()("@agent-os/daemon/gui/GuiOrigin") {}
