import { describe, expect, test } from "bun:test"
import {
  type DaemonEvent,
  DEFAULT_SETTINGS,
  type DesktopAlert,
  type DesktopAlertsChoice,
  DeviceId,
  DiscussionId,
  type PermissionRequest,
  PermissionRequestId,
  ProjectId,
  RequirementId,
  TaskId,
} from "@agent-os/domain"
import { DateTime, Effect, Fiber, Layer } from "effect"
import { Permissions } from "../../permission/index.ts"
import { ProjectRegistry } from "../../project/index.ts"
import { Settings } from "../../settings/index.ts"
import { DaemonEvents, DaemonEventsPubSub } from "../../state/index.ts"
import { DesktopAlerts } from "../DesktopAlerts.ts"
import { DesktopNotifier } from "../DesktopNotifier.ts"
import { DesktopAlertsLive } from "./DesktopAlertsLive.ts"

const project = ProjectId.make("prj_01JZ0000000000000000000000")
const task = TaskId.make("tsk_01JZ0000000000000000000000")
const requirement = RequirementId.make("req_01JZ0000000000000000000000")

const waitingRequest = (id: string): PermissionRequest => ({
  id: PermissionRequestId.make(id),
  project,
  task,
  attempt: 1,
  toolCall: { toolKind: "execute", title: `Run ${id}`, subject: "bun test" },
  askedAt: DateTime.nowUnsafe(),
})

const questionAsked: DaemonEvent = {
  _tag: "ProjectChangeApplied",
  project,
  entry: {
    subject: requirement,
    at: DateTime.nowUnsafe(),
    actor: { kind: "daemon", id: DeviceId.make("dmn_01JZ0000000000000000000000") },
    change: {
      type: "discussion.opened",
      payload: {
        discussion: DiscussionId.make("dsc_01JZ0000000000000000000000"),
        requirement,
        question: "Keep the partial file?",
        blocks: [task],
      },
    },
  },
}

/** Runs the alerts, publishes `publishEvents`, and gives the alerts that showed. */
const alertsShownFor = (
  choice: DesktopAlertsChoice,
  publishEvents: (
    events: DaemonEvents["Service"],
    waiting: Array<PermissionRequest>,
  ) => Effect.Effect<void>,
) => {
  const shown: Array<DesktopAlert> = []
  const waiting: Array<PermissionRequest> = []
  const layer = DesktopAlertsLive.pipe(
    Layer.provideMerge(DaemonEventsPubSub),
    Layer.provide(
      Layer.mergeAll(
        Layer.succeed(DesktopNotifier, {
          show: (alert) => Effect.sync(() => void shown.push(alert)),
        }),
        Layer.mock(Settings)({
          get: Effect.succeed({ ...DEFAULT_SETTINGS, "alerts.desktop": choice }),
        }),
        Layer.mock(ProjectRegistry)({
          list: Effect.succeed([{ _tag: "Ok", record: { id: project, name: "shop" } as never }]),
        }),
        Layer.mock(Permissions)({
          overview: () =>
            Effect.sync(() => ({
              project,
              autonomy: "Balanced",
              waitingRequests: [...waiting],
              rules: [],
            })),
        }),
      ),
    ),
  )
  return Effect.runPromise(
    Effect.gen(function* () {
      const alerts = yield* DesktopAlerts
      const fiber = yield* Effect.forkChild(alerts.showAlertsWhileTheDaemonRuns)
      yield* Effect.sleep("100 millis")
      yield* publishEvents(yield* DaemonEvents, waiting)
      yield* Effect.sleep("100 millis")
      yield* Fiber.interrupt(fiber)
      return shown
    }).pipe(Effect.provide(layer)),
  )
}

describe("DesktopAlertsLive", () => {
  test("with alerts on, a question from an agent shows an alert", async () => {
    const shown = await alertsShownFor("on", (events) => events.publish(questionAsked))
    expect(shown).toEqual([{ title: "shop: an agent asks you", body: "Keep the partial file?" }])
  })

  test("before the user chooses, and with alerts off, nothing shows", async () => {
    for (const choice of ["notChosen", "off"] as const) {
      expect(await alertsShownFor(choice, (events) => events.publish(questionAsked))).toEqual([])
    }
  })

  test("a waiting tool call shows once, also when the waiting list changes again", async () => {
    const shown = await alertsShownFor("on", (events, waiting) =>
      Effect.gen(function* () {
        waiting.push(waitingRequest("ask_01JZ0000000000000000000001"))
        yield* events.publish({ _tag: "PermissionRequestsChanged", project })
        waiting.push(waitingRequest("ask_01JZ0000000000000000000002"))
        yield* events.publish({ _tag: "PermissionRequestsChanged", project })
        waiting.splice(0, 2)
        yield* events.publish({ _tag: "PermissionRequestsChanged", project })
      }),
    )
    expect(shown.map(({ body }) => body)).toEqual([
      "Run ask_01JZ0000000000000000000001",
      "Run ask_01JZ0000000000000000000002",
    ])
  })

  test("an event that does not block work shows nothing", async () => {
    const shown = await alertsShownFor("on", (events) =>
      events.publish({ _tag: "ProjectListChanged", project }),
    )
    expect(shown).toEqual([])
  })
})
