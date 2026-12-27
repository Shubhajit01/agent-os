import type { MergedCodeStatus, ProjectId } from "@agent-os/domain"
import { Effect } from "effect"
import type { DaemonClient } from "@/lib/daemon-client.ts"

/** Merged code that Agent OS could not get into the user's folder, and why. */
export interface MissingMergedCode {
  readonly folder: string
  readonly status: Exclude<MergedCodeStatus, { readonly _tag: "InFolder" }>
}

/**
 * Gets the merged code into the project's folder. Gives what is still missing after it: nothing
 * when the folder has it all. It asks the forge, so it can take long.
 */
export const getMergedCodeAndFindWhatIsMissing = (daemon: DaemonClient, projectId: ProjectId) =>
  Effect.gen(function* () {
    const project = (yield* daemon["project.list"]()).find(({ id }) => id === projectId)
    if (project === undefined || project.status === "missing") return undefined
    const status = yield* daemon["project.getMergedCode"]({ project: projectId })
    if (status._tag === "InFolder") return undefined
    return { folder: project.path, status } satisfies MissingMergedCode
  })
