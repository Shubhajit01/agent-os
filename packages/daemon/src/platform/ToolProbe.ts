import { Context, type Effect } from "effect"

export interface ToolInfo {
  readonly name: string
  readonly path: string | undefined
  readonly version: string | undefined
}

/** Finds external tools on this device (git, docker, ACP adapters). Journey step 1 (`doctor`). */
export class ToolProbe extends Context.Service<
  ToolProbe,
  { readonly find: (name: string) => Effect.Effect<ToolInfo> }
>()("@agent-os/daemon/platform/ToolProbe") {}
