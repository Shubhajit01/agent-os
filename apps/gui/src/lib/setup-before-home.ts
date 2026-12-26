import { computerIsReady } from "@agent-os/domain"
import { onSettled } from "solid-js"
import type { ComputerSetupWatch } from "./computer-setup.ts"
import { askDaemon, type DaemonClient } from "./daemon-client.ts"
import { HOME_PATH } from "./screen-paths.ts"

/**
 * When the app opens on Home, there is no project, and this computer is not ready, the user starts
 * on Setup. Only once, so that "Do the rest later" goes to Home.
 */
export function createSetupBeforeHome(
  daemon: DaemonClient,
  computerSetup: ComputerSetupWatch,
  goToSetup: () => void,
) {
  const userIsOnHome = () => window.location.pathname === HOME_PATH
  const goToSetupWhenItComesFirst = async () => {
    const [setup, projects] = await Promise.all([
      computerSetup.waitForSetup(),
      askDaemon(daemon["project.list"]()),
    ])
    if (userIsOnHome() && projects.length === 0 && !computerIsReady(setup)) goToSetup()
  }
  onSettled(() => {
    if (userIsOnHome()) void goToSetupWhenItComesFirst().catch(() => undefined)
  })
}
