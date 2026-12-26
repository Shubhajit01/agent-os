import { createContext, useContext } from "solid-js"

/**
 * `daemon.restartInNewProcess` for the screens under `ConnectionGate`: the page shows "Restarting
 * Agent OS", then loads again from the new daemon process, at the same address.
 */
export const DaemonRestartContext = createContext<() => void>()

/** Restarts the daemon. Only under `ConnectionGate`, which provides it. */
export const useDaemonRestart = (): (() => void) => useContext(DaemonRestartContext)
