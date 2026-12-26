import { ConfigProvider, Effect } from "effect"
import { GUI_HANDOVER_ENVIRONMENT } from "../GuiSignIn.ts"

/**
 * Takes the `GuiHandover` variables out of this process's environment, so the agents and git
 * commands that the daemon starts, which inherit its environment, never get the sign-in code.
 */
const takeGuiHandoverOutOfProcessEnvironment = Effect.sync(() => {
  const taken: Record<string, string> = {}
  for (const name of Object.values(GUI_HANDOVER_ENVIRONMENT)) {
    // biome-ignore lint/style/noRestrictedGlobals: Effect has no API to remove an environment variable
    const value = process.env[name]
    if (value !== undefined) taken[name] = value
    // biome-ignore lint/style/noRestrictedGlobals: Effect has no API to remove an environment variable
    delete process.env[name]
  }
  return taken
})

/**
 * The daemon's config gets the `GuiHandover` variables, which leave the process environment. For
 * `agent-os daemon run`, before anything reads the config or starts a process.
 */
export const GuiHandoverFromProcessEnvironment = ConfigProvider.layerAdd(
  Effect.map(takeGuiHandoverOutOfProcessEnvironment, (taken) =>
    ConfigProvider.fromEnvRecord(taken),
  ),
  { asPrimary: true },
)
