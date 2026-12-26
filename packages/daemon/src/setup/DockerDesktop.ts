import type { SetupWork } from "@agent-os/domain"
import { Context, type Effect, Schema, type Stream } from "effect"

/** Docker does not answer after the install or the start. `reason` is for the user. */
export class DockerNotReady extends Schema.TaggedError<DockerNotReady>()("DockerNotReady", {
  reason: Schema.String,
}) {}

/**
 * - `NotInstalled`: no `docker` command and no Docker Desktop.
 * - `Stopped`: installed, but the engine does not answer.
 * - `Running`: an engine answers. It can also be another one, such as OrbStack or Colima.
 */
export type DockerState = "NotInstalled" | "Stopped" | "Running"

/**
 * Installs and starts Docker Desktop after the user's yes, as Docker's own guide does by hand:
 * download `Docker.dmg` from docker.com, copy `Docker.app` to Applications, open it. It needs no
 * password on a user account that can add apps. Agent OS never accepts Docker's terms: Docker
 * Desktop asks the user at its first start.
 *
 * Rules for every Layer:
 * - the download goes in the home folder (through DeviceGuard) and is deleted at the end;
 * - `Docker.app` is copied only when its code signature is valid and is from Docker Inc;
 * - an app that is in Applications already is never replaced, only started.
 */
export class DockerDesktop extends Context.Service<
  DockerDesktop,
  {
    /** True on macOS. On Linux, Docker Engine needs admin rights: the user installs it. */
    readonly canInstall: boolean
    readonly state: Effect.Effect<DockerState>
    /** What it does now. Installs only when nothing is installed. Ends when the engine answers. */
    readonly installAndStart: Stream.Stream<SetupWork, DockerNotReady>
  }
>()("@agent-os/daemon/setup/DockerDesktop") {}
