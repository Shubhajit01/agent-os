import { RequirementId } from "@agent-os/domain"
import { Effect, Layer } from "effect"
import { DeviceIdentity } from "../../device/index.ts"
import { IdGenerator } from "../../ids/index.ts"
import { Projects } from "../../project/index.ts"
import { ProjectStateStore } from "../../state/index.ts"
import { Requirements } from "../Requirements.ts"

/**
 * `Requirements` on the Core state. Flows 5a and 5b in docs/slice5-requirements.md.
 * Changes are made by this daemon for the local user (Phase 1 has no user accounts).
 * Needs `Projects`, `IdGenerator`, `ProjectStateStore` and `DeviceIdentity`.
 */
export const RequirementsLive = Layer.effect(
  Requirements,
  Effect.gen(function* () {
    const projects = yield* Projects
    const ids = yield* IdGenerator
    const state = yield* ProjectStateStore
    const device = yield* DeviceIdentity
    const actor = { kind: "daemon", id: device.deviceId } as const

    return Requirements.of({
      add: (project, text) =>
        Effect.gen(function* () {
          yield* projects.get(project)
          const id = RequirementId.make(yield* ids.make("requirement"))
          yield* state.apply(
            project,
            { type: "requirement.created", payload: { requirement: id, text } },
            actor,
          )
          return yield* state.requirement(project, id).pipe(
            // The row was just written in this daemon: it is there.
            Effect.catchTag("RequirementNotFound", (e) => Effect.die(e)),
          )
        }),

      list: state.requirements,

      get: (project, id) =>
        Effect.gen(function* () {
          const requirement = yield* state.requirement(project, id)
          const openDiscussions = (yield* state.openDiscussions(project)).filter(
            (d) => d.requirementId === id,
          )
          const tasks = (yield* state.tasks(project)).filter(
            (t) =>
              t.requirementId === id &&
              t.requirementVersion === requirement.version &&
              t.status !== "discarded",
          )
          const done = tasks.filter((t) => t.status === "done").length
          return { requirement, openDiscussions, tasks, progress: { done, total: tasks.length } }
        }),
    })
  }),
)
