import {
  type DaemonEvent,
  type DesktopAlert,
  desktopAlertOfChange,
  desktopAlertOfPermissionRequest,
  type PermissionRequestId,
  type ProjectId,
} from "@agent-os/domain"
import { Effect, Layer, Ref, Stream } from "effect"
import { Permissions } from "../../permission/index.ts"
import { ProjectRegistry } from "../../project/index.ts"
import { Settings } from "../../settings/index.ts"
import { DaemonEvents } from "../../state/index.ts"
import { DesktopAlerts } from "../DesktopAlerts.ts"
import { DesktopNotifier } from "../DesktopNotifier.ts"

/** Needs DaemonEvents, Settings, ProjectRegistry, Permissions and DesktopNotifier. */
export const DesktopAlertsLive = Layer.effect(
  DesktopAlerts,
  Effect.gen(function* () {
    const events = yield* DaemonEvents
    const settings = yield* Settings
    const projects = yield* ProjectRegistry
    const permissions = yield* Permissions
    const notifier = yield* DesktopNotifier
    /**
     * For each project, the waiting tool calls that had their alert, so a later change of the
     * waiting list does not repeat it.
     */
    const permissionRequestsWithAlert = yield* Ref.make<
      ReadonlyMap<ProjectId, ReadonlySet<PermissionRequestId>>
    >(new Map())

    const projectName = (project: ProjectId) =>
      Effect.map(
        projects.list,
        (listed) => listed.find(({ record }) => record.id === project)?.record.name ?? "Agent OS",
      )

    const alertsOfNewPermissionRequests = (project: ProjectId, name: string) =>
      Effect.gen(function* () {
        const { waitingRequests } = yield* permissions.overview(project)
        const alreadyShown = (yield* Ref.get(permissionRequestsWithAlert)).get(project) ?? new Set()
        yield* Ref.update(permissionRequestsWithAlert, (shown) =>
          new Map(shown).set(project, new Set(waitingRequests.map(({ id }) => id))),
        )
        return waitingRequests
          .filter(({ id }) => !alreadyShown.has(id))
          .map((request) => desktopAlertOfPermissionRequest(name, request))
      })

    const alertsOfEvent = (event: DaemonEvent) =>
      Effect.gen(function* () {
        switch (event._tag) {
          case "ProjectChangeApplied": {
            const alert = desktopAlertOfChange(
              yield* projectName(event.project),
              event.entry.change,
            )
            return alert === undefined ? [] : ([alert] as ReadonlyArray<DesktopAlert>)
          }
          case "PermissionRequestsChanged":
            return yield* alertsOfNewPermissionRequests(
              event.project,
              yield* projectName(event.project),
            )
          default:
            return [] as ReadonlyArray<DesktopAlert>
        }
      })

    const desktopAlertsAreOn = Effect.map(settings.get, (s) => s["alerts.desktop"] === "on")

    const showAlertsOfEvent = (event: DaemonEvent) =>
      Effect.gen(function* () {
        const alerts = yield* alertsOfEvent(event)
        if (alerts.length === 0 || !(yield* desktopAlertsAreOn)) return
        for (const alert of alerts) yield* notifier.show(alert)
      }).pipe(
        Effect.catchCause((cause) => Effect.logWarning("A desktop alert was not shown", cause)),
      )

    return DesktopAlerts.of({
      showAlertsWhileTheDaemonRuns: events.subscribe.pipe(
        Stream.runForEach(showAlertsOfEvent),
        Effect.andThen(Effect.never),
      ),
    })
  }),
)
