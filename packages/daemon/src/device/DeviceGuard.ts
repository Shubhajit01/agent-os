import { Context, type Effect, Schema } from "effect"

/**
 * Device guard: the daemon never changes the user's real home folder without consent.
 *
 * Rules
 * 1. `Home` only computes paths. It never creates or writes anything.
 * 2. The home folder is made only by `setup`, after the user confirms
 *    (an interactive prompt, or `--yes` in scripts). No TTY and no `--yes` = refuse.
 * 3. `setup` writes a marker file `.agent-os-home` in the folder. A folder that exists, is not
 *    empty and has no marker is not ours: `setup` refuses unless the user confirms to adopt it.
 * 4. Every daemon write first calls `allowWrite(path)`. Only paths inside the home folder pass,
 *    following symlinks, so a link cannot lead a write out. Agent OS writes nothing in a repo
 *    clone (git itself writes the refs under `refs/agent-os/`).
 * 5. Tests never see the real home: `bun test` preloads a temp `AGENT_OS_HOME`, and
 *    `setup` refuses the real `$HOME/.agent-os` while running under `bun test`.
 */

export const GuardState = Schema.Literals([
  "missing", // no home folder yet: needs setup with consent
  "ready", // our marker is there
  "foreign", // the folder exists, is not empty, and has no marker
])
export type GuardState = typeof GuardState.Type

/** How the user gave consent. Stored in the marker for audit. */
export const Consent = Schema.Struct({
  /** `gui`: a click on "Set up" in a GUI page that signed in with a one-time code (D7). */
  via: Schema.Literals(["prompt", "flag", "gui"]),
  at: Schema.DateTimeUtcFromString,
  /** Also take over a folder that exists without our marker. */
  adoptExisting: Schema.Boolean,
})
export type Consent = typeof Consent.Type

export class HomeNotSetUp extends Schema.TaggedError<HomeNotSetUp>()("HomeNotSetUp", {
  root: Schema.String,
}) {
  override get message() {
    return `Agent OS is not set up on this device. Run "agent-os setup" to create ${this.root}.`
  }
}

export class HomeNotOurs extends Schema.TaggedError<HomeNotOurs>()("HomeNotOurs", {
  root: Schema.String,
}) {
  override get message() {
    return `${this.root} exists and was not made by Agent OS. Use another AGENT_OS_HOME, or confirm to adopt it.`
  }
}

export class WriteOutsideAllowed extends Schema.TaggedError<WriteOutsideAllowed>()(
  "WriteOutsideAllowed",
  { path: Schema.String },
) {}

export class RealHomeInTests extends Schema.TaggedError<RealHomeInTests>()("RealHomeInTests", {
  root: Schema.String,
}) {}

export class GuardError extends Schema.TaggedError<GuardError>()("GuardError", {
  reason: Schema.String,
}) {}

export class DeviceGuard extends Context.Service<
  DeviceGuard,
  {
    readonly state: Effect.Effect<GuardState, GuardError>
    /** Makes the home folder (mode 0700) and the marker. Idempotent when already `ready`. */
    readonly setup: (
      consent: Consent,
    ) => Effect.Effect<void, HomeNotOurs | RealHomeInTests | GuardError>
    /** Daemon start calls this first. Fails if setup has not run. */
    readonly ensureReady: Effect.Effect<void, HomeNotSetUp | HomeNotOurs | GuardError>
    /**
     * For `agent-os uninstall`: removes the home folder, only when its marker shows that Agent OS
     * made it. Each top-level entry named in `keep` stays (such as `forge`), and so does the folder
     * then, unless none of them exists. The marker always goes.
     */
    readonly removeHome: (
      keep: ReadonlyArray<string>,
    ) => Effect.Effect<void, HomeNotSetUp | HomeNotOurs | GuardError>
    /** Every write path goes through this check. */
    readonly allowWrite: (path: string) => Effect.Effect<void, WriteOutsideAllowed>
  }
>()("@agent-os/daemon/platform/DeviceGuard") {}
