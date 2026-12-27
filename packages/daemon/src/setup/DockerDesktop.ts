import type { SetupPartState, SetupWork } from "@agent-os/domain"
import { Context, type Effect, Schema } from "effect"

/** Docker does not answer after the install or the start. `reason` is for the user. */
export class DockerNotReady extends Schema.TaggedError<DockerNotReady>()("DockerNotReady", {
  reason: Schema.String,
}) {}

/**
 * - `Ready`: an engine answers. It can also be another one, such as OrbStack or Colima.
 * - `Stopped`: installed, but no engine answers. `canStart` is true for Docker Desktop on macOS, and
 *   false on Linux, where the start needs admin rights.
 * - `Missing`: nothing here that can run an engine. On macOS this is so when Docker Desktop is not in
 *   Applications, also when a `docker` command is there: alone it has nothing to start.
 *   `canInstall` is true on macOS, and false on Linux, where Docker Engine needs admin rights.
 */
export type DockerState = Extract<SetupPartState, { _tag: "Ready" | "Stopped" | "Missing" }>

/**
 * Installs Docker Desktop after the user's yes and starts it, as Docker's own guide does by hand:
 * download `Docker.dmg` from docker.com, copy `Docker.app` to Applications, open it. It needs no
 * password on a user account that can add apps. Agent OS never accepts Docker's terms: Docker
 * Desktop asks the user at its first start.
 *
 * Rules for every Layer:
 * - the download goes in the home folder (through DeviceGuard) and is deleted at the end;
 * - the copy becomes `Docker.app` only when its code signature is valid and is from Docker Inc;
 * - the copy gets its name `Docker.app` only when it is whole: it is made under another name, and
 *   renamed last. A new install first deletes a copy that a stop or a crash left;
 * - a `Docker.app` that is in Applications already is never replaced, only started.
 */
export class DockerDesktop extends Context.Service<
  DockerDesktop,
  {
    readonly state: Effect.Effect<DockerState>
    /**
     * Installs only when it is `Missing`. Ends when the engine answers. It calls `showWork` with
     * each new thing it does.
     */
    readonly installAndStart: (
      showWork: (work: SetupWork) => Effect.Effect<void>,
    ) => Effect.Effect<void, DockerNotReady>
    /**
     * Starts Docker with no question to the user, so it never installs: a `Missing` Docker fails.
     * Its window stays behind the others. Ends when the engine answers, like `installAndStart`.
     */
    readonly startInstalled: (
      showWork: (work: SetupWork) => Effect.Effect<void>,
    ) => Effect.Effect<void, DockerNotReady>
  }
>()("@agent-os/daemon/setup/DockerDesktop") {}
