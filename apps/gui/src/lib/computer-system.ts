/** The system the GUI runs on. The tab and the daemon run on the same computer. */
export type ComputerSystem = "macOS" | "Windows" | "Linux"

/** The system of this computer, from the browser's user agent. */
export const computerSystemOfUserAgent = (userAgent: string): ComputerSystem => {
  if (/Mac OS X|Macintosh/.test(userAgent)) return "macOS"
  if (/Windows/.test(userAgent)) return "Windows"
  return "Linux"
}

export const systemOfThisComputer = () => computerSystemOfUserAgent(navigator.userAgent)

/** What the user calls Docker: an app with a window, or only the engine on Linux. */
export const dockerNameOn = (system: ComputerSystem) =>
  system === "Linux" ? "Docker" : "Docker Desktop"
