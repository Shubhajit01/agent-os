import type { MergedCodeStatus } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { Effect } from "effect"
import { type Accessor, createMemo } from "solid-js"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import { askDaemon, type DaemonClient, useDaemonClient } from "@/lib/daemon-client.ts"

/** Merged code that is not in the user's folder yet. */
export type MissingMergedCode = Exclude<MergedCodeStatus, { readonly _tag: "InFolder" }>

export interface ProjectWithMergedCodeToGet {
  readonly project: typeof ProjectSummary.Type
  readonly missing: MissingMergedCode
}

/** None when the folder has all of it, or when the forge does not answer: the next load asks again. */
const mergedCodeToGetOf = (daemon: DaemonClient, project: typeof ProjectSummary.Type) =>
  Effect.match(daemon["project.mergedCodeStatus"]({ project: project.id }), {
    onSuccess: (status): ReadonlyArray<ProjectWithMergedCodeToGet> =>
      status._tag === "InFolder" ? [] : [{ project, missing: status }],
    onFailure: () => [],
  })

const loadProjectsWithMergedCodeToGet = (daemon: DaemonClient) =>
  Effect.gen(function* () {
    const projects = yield* daemon["project.list"]()
    const eachProject = yield* Effect.forEach(
      projects.filter((project) => project.status === "ok"),
      (project) => mergedCodeToGetOf(daemon, project),
      { concurrency: "unbounded" },
    )
    return eachProject.flat()
  })

/**
 * The projects whose folder misses merged code. It loads again after each event of `daemon.watch`
 * and when `gotCodeCount` changes. Read it under `Loading`.
 */
export function createProjectsWithMergedCodeToGet(
  gotCodeCount: Accessor<number>,
): Accessor<ReadonlyArray<ProjectWithMergedCodeToGet>> {
  const daemon = useDaemonClient()
  const changeCount = useDaemonChangeCount()
  return createMemo(() => {
    changeCount()
    gotCodeCount()
    return askDaemon(loadProjectsWithMergedCodeToGet(daemon))
  })
}
