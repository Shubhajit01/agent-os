import { SetupAnswer, SetupStatus } from "@agent-os/domain"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// Setup from the GUI (docs/plans/local-gui.md, D7). A daemon with no home folder serves this
// group and `daemon.doctor` (the Setup page's tool check) to the GUI: `SetupDaemonGuiServedRpcs`.
// Handlers: `SetupDaemonHandlersLive` in the `lifecycle` feature, over `GuiSetup`.

export const SetupRpcs = RpcGroup.make(
  Rpc.make("setup.status", { success: SetupStatus, error: ApiError }),
  /**
   * The user clicked "Create the folder" or "Use this folder": the same yes as the prompt of
   * `agent-os setup`. Makes the home folder, then the setup daemon hands over to the full daemon.
   */
  Rpc.make("setup.accept", { payload: SetupAnswer, success: SetupStatus, error: ApiError }),
)
