import { Context, Duration, type Effect, type Redacted, Schema } from "effect"

/** The code is unknown, was used before, or is older than `SIGN_IN_CODE_LIFETIME`. */
export class SignInCodeNotValid extends Schema.TaggedError<SignInCodeNotValid>()(
  "SignInCodeNotValid",
  {},
) {}

/** A sign-in code works for this long, and only once. */
export const SIGN_IN_CODE_LIFETIME = Duration.seconds(60)

/**
 * Who may use the GUI over the WebSocket (docs/plans/local-gui.md, D3). `agent-os open` gets a
 * one-time code over the Unix socket; the page swaps it for a session token; the WebSocket
 * accepts only a valid session token. Codes and tokens live only in daemon memory: a restart ends
 * every session. Every value is `Redacted`, so a log shows `<redacted>`.
 */
export class GuiSignIn extends Context.Service<
  GuiSignIn,
  {
    /** A new random code, valid for `SIGN_IN_CODE_LIFETIME`, used once. */
    readonly createSignInCode: Effect.Effect<Redacted.Redacted<string>>
    /** Uses up the code and starts a session. The token is valid until the daemon stops. */
    readonly exchangeCodeForSessionToken: (
      code: Redacted.Redacted<string>,
    ) => Effect.Effect<Redacted.Redacted<string>, SignInCodeNotValid>
    /** True when the token belongs to a session of this daemon. Compares in constant time. */
    readonly isSessionTokenValid: (token: Redacted.Redacted<string>) => Effect.Effect<boolean>
  }
>()("@agent-os/daemon/gui/GuiSignIn") {}
