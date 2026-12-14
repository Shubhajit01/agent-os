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
 *    following symlinks: so `<repo>/.agent-os/` of a linked project passes (through its link
 *    in `projects/`), and the rest of the repo does not.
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
  via: Schema.Literals(["prompt", "flag"]),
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

/** The link name is in use for another repo. */
export class ProjectLinkTaken extends Schema.TaggedError<ProjectLinkTaken>()("ProjectLinkTaken", {
  project: Schema.String,
  target: Schema.String,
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
    /** Every write path goes through this check. */
    readonly allowWrite: (path: string) => Effect.Effect<void, WriteOutsideAllowed>
    /**
     * Called by `Projects.init` only. Makes `<repo>/.agent-os/` (mode 0700), adds it to
     * `<repo>/.git/info/exclude` (never to the user's .gitignore), and links
     * `~/.agent-os/projects/<project>` to it. Idempotent for the same project and repo.
     */
    readonly linkProject: (input: {
      readonly project: string
      readonly repo: string
    }) => Effect.Effect<string, ProjectLinkTaken | GuardError>
    /** Removes the link only; never deletes anything in the repo. For `agent-os projects forget`. */
    readonly unlinkProject: (project: string) => Effect.Effect<void, GuardError>
  }
>()("@agent-os/daemon/platform/DeviceGuard") {}
