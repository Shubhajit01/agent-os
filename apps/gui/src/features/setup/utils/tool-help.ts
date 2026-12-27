import type { SetupPartState } from "@agent-os/domain"
import type { ComputerSystem } from "@/lib/computer-system.ts"

/** The parts that the user installs or starts alone, where Agent OS cannot. */
export type ToolWithHelp = "git"

/** What the user does: one sentence, a command to copy if there is one, the official page. */
export interface ToolHelp {
  readonly steps: string
  readonly command?: string
  readonly officialPage?: { readonly href: string; readonly label: string }
}

/** Agent OS installs git itself on macOS. */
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
  return undefined
}
