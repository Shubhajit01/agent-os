import { Context, Duration, type Effect, Redacted, Schema } from "effect"

/** The code is unknown, was used before, or is older than `SIGN_IN_CODE_LIFETIME`. */
export class SignInCodeNotValid extends Schema.TaggedError<SignInCodeNotValid>()(
  "SignInCodeNotValid",
  {},
) {}

/** A sign-in code works for this long, and only once. */
export const SIGN_IN_CODE_LIFETIME = Duration.seconds(60)

/**
 * What the daemon process that starts after `daemon.restartInNewProcess` needs, so the GUI tab
 * that asked keeps its address and signs in again on its own: the GUI port of the process before,
 * and a sign-in code that only the new process accepts, once.
 */
export interface GuiHandover {
  readonly guiPort: number
  readonly signInCode: Redacted.Redacted<string>
}

/** The environment variables that give a `GuiHandover` to the new daemon process. */
export const GUI_HANDOVER_ENVIRONMENT = {
  guiPort: "AGENT_OS_GUI_PORT",
  signInCode: "AGENT_OS_GUI_SIGN_IN_CODE",
} as const

/**
 * The environment of the new daemon process for `handover`. The code goes in the environment,
 * never in the command line: other users of the computer can read a command line, not this.
 */
export const guiHandoverEnvironment = (handover: GuiHandover): Record<string, string> => ({
  [GUI_HANDOVER_ENVIRONMENT.guiPort]: String(handover.guiPort),
  [GUI_HANDOVER_ENVIRONMENT.signInCode]: Redacted.value(handover.signInCode),
})

/**
 * Who may use the GUI over the WebSocket (docs/plans/local-gui.md, D3). `agent-os open` gets a
 * one-time code over the Unix socket; the page swaps it for a session token; the WebSocket
 * accepts only a valid session token. Codes and tokens live only in daemon memory: a restart ends
 * every session, and the tab that asked for it signs in again with the code of its `GuiHandover`. Every value is `Redacted`, so a log shows `<redacted>`.
 */
export class GuiSignIn extends Context.Service<
  GuiSignIn,
  {
    /** A new random code, valid for `SIGN_IN_CODE_LIFETIME`, used once. */
    readonly createSignInCode: Effect.Effect<Redacted.Redacted<string>>
    /**
     * A new random code for the `GuiHandover` of a restart. This process never accepts it; the new
     * process accepts it once, within `SIGN_IN_CODE_LIFETIME` of its start.
     */
    readonly createSignInCodeForTheNextProcess: Effect.Effect<Redacted.Redacted<string>>
    /** Uses up the code and starts a session. The token is valid until the daemon stops. */
    readonly exchangeCodeForSessionToken: (
      code: Redacted.Redacted<string>,
    ) => Effect.Effect<Redacted.Redacted<string>, SignInCodeNotValid>
    /** True when the token belongs to a session of this daemon. Compares in constant time. */
    readonly isSessionTokenValid: (token: Redacted.Redacted<string>) => Effect.Effect<boolean>
  }
>()("@agent-os/daemon/gui/GuiSignIn") {}
