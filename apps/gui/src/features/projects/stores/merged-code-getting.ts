import type { ProjectId } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { Effect } from "effect"
import { type Accessor, createSignal } from "solid-js"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"

/** Where the last press of "Get merged code" is. */
export type MergedCodeGettingState =
  | { readonly _tag: "NothingAsked" }
  | { readonly _tag: "Getting"; readonly project: ProjectId }
  | { readonly _tag: "InFolder"; readonly folder: string }
  | { readonly _tag: "Failed"; readonly project: ProjectId; readonly reason: string }

export interface MergedCodeGetting {
  readonly gettingState: Accessor<MergedCodeGettingState>
  /** Counts the answers of the daemon: the list of projects loads again on it. */
  readonly gotCodeCount: Accessor<number>
  /** `project.getMergedCode`: moves the user's folder forward to the merged code. */
  readonly getMergedCode: (project: typeof ProjectSummary.Type) => void
}

export function createMergedCodeGetting(): MergedCodeGetting {
  const daemon = useDaemonClient()
  const [gettingState, setGettingState] = createSignal<MergedCodeGettingState>({
    _tag: "NothingAsked",
  })
  const [gotCodeCount, setGotCodeCount] = createSignal(0)
  const getMergedCode = (project: typeof ProjectSummary.Type) => {
    setGettingState({ _tag: "Getting", project: project.id })
    void askDaemon(
      Effect.match(daemon["project.getMergedCode"]({ project: project.id }), {
        onSuccess: (status) => {
          setGettingState(
            status._tag === "InFolder"
              ? { _tag: "InFolder", folder: project.path }
              : { _tag: "NothingAsked" },
          )
          setGotCodeCount((count) => count + 1)
        },
        onFailure: (error) =>
          setGettingState({
            _tag: "Failed",
            project: project.id,
            reason: daemonErrorMessage(error),
          }),
      }),
    )
  }
  return { gettingState, gotCodeCount, getMergedCode }
}
