import { Context, type Effect } from "effect"
import type { HomeNotOurs, HomeNotSetUp } from "../device/index.ts"

/** What `uninstall` did, for the CLI to show. */
export interface UninstallReport {
  /** The project clones that hold nothing of Agent OS now but the task branches. */
  readonly cleanedRepos: ReadonlyArray<string>
  /**
   * Each step that did not work, in words with what to do by hand. A failed step does not stop
   * the next ones; a home folder that cannot be removed in full is a problem too.
   */
  readonly problems: ReadonlyArray<string>
  /** The folder that keeps the forge data (code and PRs), when one is left. */
  readonly forgeDataKeptIn?: string
}

/**
 * Removes Agent OS from this device, for `agent-os uninstall`. The daemon must be stopped first.
 * In order: the git refs of Agent OS in each project clone, and the `agent-os` remote of an older
 * version (the task branches stay: they are the user's code), the forge token in the OS keychain, the local Gitea binary (its data folder
 * stays), the home folder through `DeviceGuard.removeHome`, then `git worktree prune` in each
 * clone, so git forgets the task work trees that were in the home folder. With `removeForgeData`, the
 * forge data folder goes too, and with it the code and PRs in the forge.
 */
export class Uninstaller extends Context.Service<
  Uninstaller,
  {
    readonly uninstall: (options: {
      readonly removeForgeData: boolean
    }) => Effect.Effect<UninstallReport, HomeNotSetUp | HomeNotOurs>
  }
>()("@agent-os/daemon/uninstall/Uninstaller") {}
