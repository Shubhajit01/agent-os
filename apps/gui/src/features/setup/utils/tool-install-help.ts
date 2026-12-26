/** The system the GUI runs on. The tab and the daemon run on the same computer. */
export type ComputerSystem = "macOS" | "Windows" | "Linux"

/** The tools whose install Setup explains: git is required, Docker runs the managed forge. */
export type ToolWithInstallHelp = "git" | "docker"

/** How the user installs a tool: one sentence, a command to copy if there is one, the official page. */
export interface ToolInstallHelp {
  readonly steps: string
  readonly command?: string
  readonly officialPage: { readonly href: string; readonly label: string }
}

/** The system of this computer, from the browser's user agent. */
export const computerSystemOfUserAgent = (userAgent: string): ComputerSystem => {
  if (/Mac OS X|Macintosh/.test(userAgent)) return "macOS"
  if (/Windows/.test(userAgent)) return "Windows"
  return "Linux"
}

const DOCKER_DESKTOP_PAGE = {
  href: "https://docs.docker.com/desktop/",
  label: "Get Docker Desktop",
}

const INSTALL_HELP: Record<ToolWithInstallHelp, Record<ComputerSystem, ToolInstallHelp>> = {
  git: {
    macOS: {
      steps: "Install Apple's command line tools, which include git:",
      command: "xcode-select --install",
      officialPage: { href: "https://git-scm.com/downloads/mac", label: "Other ways" },
    },
    Windows: {
      steps: "Download and run the Git for Windows installer.",
      officialPage: { href: "https://git-scm.com/downloads/win", label: "Get Git for Windows" },
    },
    Linux: {
      steps: "Install git with your package manager, for example:",
      command: "sudo apt install git",
      officialPage: { href: "https://git-scm.com/downloads/linux", label: "Other systems" },
    },
  },
  docker: {
    macOS: {
      steps: "Download Docker Desktop, open it once, and wait until it says it runs.",
      officialPage: DOCKER_DESKTOP_PAGE,
    },
    Windows: {
      steps: "Download Docker Desktop, open it once, and wait until it says it runs.",
      officialPage: DOCKER_DESKTOP_PAGE,
    },
    Linux: {
      steps: "Install Docker Engine for your system, then start it:",
      command: "sudo systemctl start docker",
      officialPage: {
        href: "https://docs.docker.com/engine/install/",
        label: "Install Docker Engine",
      },
    },
  },
}

/** How to install `tool` on `system`. */
export const toolInstallHelp = (
  tool: ToolWithInstallHelp,
  system: ComputerSystem,
): ToolInstallHelp => INSTALL_HELP[tool][system]

/** What to do when Docker is installed but its engine does not answer. */
export const dockerStartHelp = (system: ComputerSystem): string =>
  system === "Linux"
    ? "Docker is installed, but its engine does not answer. Start it with sudo systemctl start docker, then start the forge again."
    : "Docker is installed, but it does not run. Open Docker Desktop, wait until it says it runs, then start the forge again."
