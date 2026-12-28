import { type ProjectId, ProjectNotFound } from "@agent-os/domain"
import { Effect } from "effect"
import type { ProjectRegistry } from "../ProjectRegistry.ts"

/** The repo root of the project on this device. */
export const findFolderOfProject = (registry: ProjectRegistry["Service"], project: ProjectId) =>
  Effect.gen(function* () {
    const listed = (yield* registry.list).find(({ record }) => record.id === project)
    return listed === undefined ? yield* new ProjectNotFound({ project }) : listed.record.repo
  })
