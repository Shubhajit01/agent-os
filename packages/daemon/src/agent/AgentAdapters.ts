import type { AgentName } from "@agent-os/domain"
import { Context, type Effect, Schema } from "effect"

/** The name has no preset with an npm package (only `claude` and `codex` have one). */
export class NoAdapterToInstall extends Schema.TaggedError<NoAdapterToInstall>()(
  "NoAdapterToInstall",
  { agent: Schema.String },
) {}

/**
 * The preset's ACP adapter is not installed. `agent.add` fails with this unless the user agreed
 * that Agent OS installs it (`installAdapter`). `npmPackage` is what Agent OS would install.
 */
export class AdapterNotInstalled extends Schema.TaggedError<AdapterNotInstalled>()(
  "AdapterNotInstalled",
  { agent: Schema.String, npmPackage: Schema.String },
) {
  override get message() {
    return `The ${this.agent} adapter (${this.npmPackage}) is not installed.`
  }
}

/** The install ran and failed. `reason`: the last lines of its output. Nothing else changed. */
export class AdapterInstallFailed extends Schema.TaggedError<AdapterInstallFailed>()(
  "AdapterInstallFailed",
  { npmPackage: Schema.String, reason: Schema.String },
) {
  override get message() {
    return `Could not install ${this.npmPackage}: ${this.reason}`
  }
}

/**
 * The ACP adapters that Agent OS installs for the user (docs/agents.md, "Adapters that Agent OS
 * installs"). A GUI user never needs a terminal: after a yes, `install` puts the preset's npm
 * package in `<home>/tools`, with the Bun that runs Agent OS, and writes one start script per
 * adapter in `commandFolder`. Nothing is installed outside the home folder, and no admin rights.
 */
export class AgentAdapters extends Context.Service<
  AgentAdapters,
  {
    /** The folder of start scripts. */
    readonly commandFolder: string
    /**
     * `commandFolder`, then the PATH of this process: where the ACP driver, the tool check and
     * `needsInstall` look for an adapter command.
     */
    readonly commandSearchPath: string
    /** The preset has an npm package and its command is neither in `commandFolder` nor on the PATH. */
    readonly needsInstall: (name: AgentName) => Effect.Effect<boolean>
    /** Installs the preset's adapter (again, when it is there). Takes up to a few minutes. */
    readonly install: (
      name: AgentName,
    ) => Effect.Effect<void, NoAdapterToInstall | AdapterInstallFailed>
  }
>()("@agent-os/daemon/agent/AgentAdapters") {}
