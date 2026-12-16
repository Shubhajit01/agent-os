import { DiscussionNotFound } from "@agent-os/domain"
import { Effect, Layer } from "effect"
import { DeviceIdentity } from "../../device/index.ts"
import { ProjectStateStore } from "../../state/index.ts"
import { Discussions } from "../Discussions.ts"

/**
 * `Discussions` on the Core state. Flow 5c in docs/slice5-requirements.md.
 * Needs `ProjectStateStore` and `DeviceIdentity`.
 */
export const DiscussionsLive = Layer.effect(
  Discussions,
  Effect.gen(function* () {
    const state = yield* ProjectStateStore
    const device = yield* DeviceIdentity
    const actor = { kind: "daemon", id: device.deviceId } as const

    return Discussions.of({
      listOpen: state.openDiscussions,

      answer: (project, id, answer) =>
        Effect.gen(function* () {
          const open = (yield* state.openDiscussions(project)).find((d) => d.id === id)
          if (open === undefined) return yield* new DiscussionNotFound({ discussion: id })
          yield* state.apply(
            project,
            { type: "discussion.resolved", payload: { discussion: id, answer } },
            actor,
          )
          return { ...open, status: "resolved" as const, answer }
        }),
    })
  }),
)
