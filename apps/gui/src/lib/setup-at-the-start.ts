import { computerIsReady } from "@agent-os/domain"
import { onSettled } from "solid-js"
import type { ComputerSetupWatch } from "./computer-setup.ts"
import { askDaemon, type DaemonClient } from "./daemon-client.ts"
import { START_PATH } from "./screen-paths.ts"

/**
 * When the app opens at its start, there is no project, and this computer is not ready, the user
 * starts on Setup. Only once, so that "Do the rest later" goes to the start.
 */
export function createSetupAtTheStart(
  daemon: DaemonClient,
  computerSetup: ComputerSetupWatch,
  goToSetup: () => void,
) {
  const userIsAtTheStart = () => window.location.pathname === START_PATH
  const goToSetupWhenItComesFirst = async () => {
    const [setup, projects] = await Promise.all([
      computerSetup.waitForSetup(),
      askDaemon(daemon["project.list"]()),
    ])
    if (userIsAtTheStart() && projects.length === 0 && !computerIsReady(setup)) goToSetup()
  }
  onSettled(() => {
    if (userIsAtTheStart()) void goToSetupWhenItComesFirst().catch(() => undefined)
  })
}
