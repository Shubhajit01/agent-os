import { GuiSignInRpcs } from "@agent-os/protocol"
import { Effect, Redacted } from "effect"
import { GuiOrigin } from "./GuiOrigin.ts"
import { GuiSignIn } from "./GuiSignIn.ts"

/** Handlers for `GuiSignInRpcs`. Only the Unix socket serves them. Transport-free. */
export const GuiSignInHandlersLive = GuiSignInRpcs.toLayer(
  Effect.gen(function* () {
    const signIn = yield* GuiSignIn
    const { origin } = yield* GuiOrigin
    return {
      "gui.createSignInLink": () =>
        Effect.map(signIn.createSignInCode, (code) => ({
          url: Redacted.make(`${origin}/#code=${Redacted.value(code)}`),
        })),
    }
  }),
)
