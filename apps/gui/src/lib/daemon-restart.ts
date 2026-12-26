import { createContext, useContext } from "solid-js"

/**
 * `daemon.restartInSameProcess` for the screens under `ConnectionGate`: the page shows "Restarting Agent OS",
 * then connects to the daemon's next run with the same session.
 */
export const DaemonRestartContext = createContext<() => void>()

/** Restarts the daemon. Only under `ConnectionGate`, which provides it. */
export const useDaemonRestart = (): (() => void) => useContext(DaemonRestartContext)
