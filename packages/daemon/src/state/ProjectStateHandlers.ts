import { ProjectStateRpcs, toApiError } from "@agent-os/protocol"
import { Effect } from "effect"
import { DaemonEvents } from "./DaemonEvents.ts"
import { ProjectStateStore } from "./ProjectStateStore.ts"

/**
 * Handlers for `ProjectStateRpcs` (docs/gui.md). Transport-free. `daemon.watch` streams
 * `DaemonEvents` until the caller stops; `project.history` reads one page of the Activity
 * screen, and an unknown project has none.
 */
export const ProjectStateHandlersLive = ProjectStateRpcs.toLayer(
  Effect.gen(function* () {
    const daemonEvents = yield* DaemonEvents
    const store = yield* ProjectStateStore
    return {
      "daemon.watch": () => daemonEvents.subscribe,
      "project.history": ({ project, before, limit }) =>
        store
          .projectHistory(project, { before, limit })
          .pipe(Effect.mapError((error) => toApiError(error, "named"))),
    }
  }),
)
