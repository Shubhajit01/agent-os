import type { SetupPartState } from "@agent-os/domain"
import type { ComputerSystem } from "@/lib/computer-system.ts"

/** The parts that the user installs or starts alone, where Agent OS cannot. */
export type ToolWithHelp = "git" | "docker"

/** What the user does: one sentence, a command to copy if there is one, the official page. */
export interface ToolHelp {
  readonly steps: string
  readonly command?: string
  readonly officialPage?: { readonly href: string; readonly label: string }
}

/** Agent OS installs git and Docker Desktop itself on macOS. */
type SystemWithoutInstall = Exclude<ComputerSystem, "macOS">

const INSTALL_HELP: Record<ToolWithHelp, Record<SystemWithoutInstall, ToolHelp>> = {
  git: {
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
    Windows: {
      steps: "Download Docker Desktop, open it once, and accept its terms.",
      officialPage: { href: "https://docs.docker.com/desktop/", label: "Get Docker Desktop" },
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

const DOCKER_START_HELP: Record<SystemWithoutInstall, ToolHelp> = {
  Windows: { steps: "Open Docker Desktop." },
  Linux: { steps: "Start Docker:", command: "sudo systemctl start docker" },
}

/** What the user does when their own Gitea is down, or `undefined` when Agent OS starts the forge. */
export const helpForForge = (state: SetupPartState): ToolHelp | undefined =>
  state._tag === "Stopped" && !state.canStart
    ? { steps: "Your Gitea does not answer. Start it." }
    : undefined

/** What the user must do for a tool, or `undefined` when Agent OS does it. */
export const helpForTool = (
  tool: ToolWithHelp,
  state: SetupPartState,
  system: ComputerSystem,
): ToolHelp | undefined => {
  if (system === "macOS") return undefined
  if (state._tag === "Missing" && !state.canInstall) return INSTALL_HELP[tool][system]
  if (state._tag === "Stopped" && !state.canStart) return DOCKER_START_HELP[system]
  return undefined
}
