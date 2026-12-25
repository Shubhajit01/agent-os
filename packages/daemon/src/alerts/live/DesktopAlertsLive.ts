import {
  changeBlocksWork,
  type DaemonEvent,
  type DesktopAlert,
  desktopAlertOfChange,
  desktopAlertOfPermissionRequest,
  type PermissionRequestId,
  type ProjectId,
  type ProjectNotFound,
} from "@agent-os/domain"
import { Effect, Layer, Ref, Stream } from "effect"
import { Permissions } from "../../permission/index.ts"
import { ProjectRegistry } from "../../project/index.ts"
import { Settings } from "../../settings/index.ts"
import { DaemonEvents, type StateError } from "../../state/index.ts"
import { DesktopAlerts } from "../DesktopAlerts.ts"
import { DesktopNotifier } from "../DesktopNotifier.ts"

/** One alert, once the project's name is known. */
type AlertForProject = (projectName: string) => DesktopAlert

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

    /** The new waiting tool calls of the project; each one is new only once. */
    const newWaitingPermissionRequests = (project: ProjectId) =>
      Effect.gen(function* () {
        const { waitingRequests } = yield* permissions.overview(project)
        const alreadyShown = (yield* Ref.get(permissionRequestsWithAlert)).get(project) ?? new Set()
        yield* Ref.update(permissionRequestsWithAlert, (shown) =>
          new Map(shown).set(project, new Set(waitingRequests.map(({ id }) => id))),
        )
        return waitingRequests.filter(({ id }) => !alreadyShown.has(id))
      })

    /** The alerts of the event, each still to get the project's name. */
    const alertsOfEvent = (
      event: DaemonEvent,
    ): Effect.Effect<ReadonlyArray<AlertForProject>, ProjectNotFound | StateError> => {
      switch (event._tag) {
        case "ProjectChangeApplied": {
          const { change } = event.entry
          return Effect.succeed(
            changeBlocksWork(change) ? [(name) => desktopAlertOfChange(name, change)] : [],
          )
        }
        case "PermissionRequestsChanged":
          return Effect.map(newWaitingPermissionRequests(event.project), (requests) =>
            requests.map(
              (request) => (name: string) => desktopAlertOfPermissionRequest(name, request),
            ),
          )
        default:
          return Effect.succeed([])
      }
    }

    const desktopAlertsAreOn = Effect.map(settings.get, (s) => s["alerts.desktop"] === "on")

    const showAlertsOfEvent = (event: DaemonEvent) =>
      Effect.gen(function* () {
        const alerts = yield* alertsOfEvent(event)
        if (alerts.length === 0 || !(yield* desktopAlertsAreOn)) return
        const name = yield* projectName(event.project)
        for (const alertFor of alerts) yield* notifier.show(alertFor(name))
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
