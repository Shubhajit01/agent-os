import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// Signing in to the local GUI (docs/plans/local-gui.md, D3). Handlers: the `gui` feature. Only the
// Unix socket serves it: the GUI itself never gets it (`rpcsTheGuiNeverGets`). Not served yet.

export const GuiSignInRpcs = RpcGroup.make(
  /**
   * For `agent-os open`: the GUI address with a new one-time sign-in code in the fragment, such
   * as `http://127.0.0.1:53121/#code=...`. The code works once, for a short time (`SIGN_IN_CODE_LIFETIME` in the daemon).
   */
  Rpc.make("gui.createSignInLink", {
    success: Schema.Struct({ url: Schema.RedactedFromValue(Schema.String) }),
    error: ApiError,
  }),
)
