import { DaemonEvent, HistoryPage, HistoryPosition, ProjectId } from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// The local GUI follows the Core state as it changes (docs/plans/local-gui.md, D6). Handlers: the
// `state` feature (`ProjectStateHandlers`), fed by `DaemonEvents`.

/** The most entries one `project.history` page gives. */
export const MOST_HISTORY_ENTRIES_IN_ONE_PAGE = 500

export const ProjectStateRpcs = RpcGroup.make(
  /**
   * Every event of every project, from now on, until the caller closes the stream. No replay: on
   * connect the GUI calls it first and keeps the events, loads the state with the list RPCs, then
   * applies the kept events. Named `daemon.`
   * because it carries all projects and the scheduler.
   */
  Rpc.make("daemon.watch", { success: DaemonEvent, error: ApiError, stream: true }),
  /**
   * The Activity screen: one page of history, newest first, below `before` when it is set (the
   * `nextPageBefore` of the page before).
   */
  Rpc.make("project.history", {
    payload: {
      project: ProjectId,
      before: Schema.optionalKey(HistoryPosition),
      limit: Schema.Int.check(
        Schema.isBetween({ minimum: 1, maximum: MOST_HISTORY_ENTRIES_IN_ONE_PAGE }),
      ),
    },
    success: HistoryPage,
    error: ApiError,
  }),
)
