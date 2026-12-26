/** The systems that Agent OS sets up in different ways. */
export type ComputerSystem = "macOS" | "Linux"

export const systemOfThisComputer = (): ComputerSystem =>
  // biome-ignore lint/style/noRestrictedGlobals: Effect has no service for the operating system name
  process.platform === "darwin" ? "macOS" : "Linux"
