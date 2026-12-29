import {
  type AppRunStatus,
  FinalRequirementStatus,
  type PermissionOverview,
  type Requirement,
  requirementDisplayName,
  type SchedulerStatus,
  type Task,
} from "@agent-os/domain"

/** What the code knows about a project before each reply. */
export interface ProjectSituation {
  readonly requirements: ReadonlyArray<Requirement>
  readonly tasks: ReadonlyArray<Task>
  readonly scheduler: SchedulerStatus
  readonly permissions: PermissionOverview
  readonly appRun: AppRunStatus
}

/** Long names would fill the prompt, and a tool gives the whole text. */
const NAME_LENGTH = 80
const NAMES_PER_LINE = 10

export const shortName = (requirement: Requirement): string => {
  const name = requirementDisplayName(requirement).replaceAll("\n", " ")
  return name.length > NAME_LENGTH ? `${name.slice(0, NAME_LENGTH)}…` : name
}

const listed = (names: ReadonlyArray<string>): string =>
  names.length > NAMES_PER_LINE
    ? `${names.slice(0, NAMES_PER_LINE).join("; ")}; and ${names.length - NAMES_PER_LINE} more`
    : names.join("; ")

const lineWhenAny = (title: string, names: ReadonlyArray<string>): ReadonlyArray<string> =>
  names.length === 0 ? [] : [`${title}: ${listed(names)}`]

const requirementLines = ({ requirements }: ProjectSituation): ReadonlyArray<string> => {
  const open = requirements.filter(
    ({ status }) => !(FinalRequirementStatus.literals as ReadonlyArray<string>).includes(status),
  )
  if (open.length === 0) return ["Requirements: none yet"]
  const statuses = [...new Set(open.map(({ status }) => status))]
  return statuses.flatMap((status) =>
    lineWhenAny(
      `Requirements that are ${status}`,
      open
        .filter((requirement) => requirement.status === status)
        .map((requirement) => `REQ-${requirement.number} ${shortName(requirement)}`),
    ),
  )
}

const taskName = ({ number, spec }: Task) => `TASK-${number} ${spec.title}`

const workLines = ({ tasks, scheduler }: ProjectSituation): ReadonlyArray<string> => {
  const inFlight = new Set<string>(scheduler.inFlight.map(({ task }) => task))
  const { reason, usageLimitWait } = scheduler
  return [
    ...lineWhenAny(
      "Tasks that an agent works on now",
      tasks.filter((t) => inFlight.has(t.id)).map(taskName),
    ),
    ...lineWhenAny(
      "Tasks that failed",
      tasks.filter(({ status }) => status === "failed").map(taskName),
    ),
    ...(reason === undefined
      ? []
      : [
          reason._tag === "PausedByUser"
            ? "Work is paused: the user paused it"
            : `Work is paused by an error: ${reason.errorCode}: ${reason.message}`,
        ]),
    ...(usageLimitWait === undefined
      ? []
      : ["Work waits: the agent's usage limit is reached. It starts again by itself."]),
  ]
}

const waitingForUserLines = ({ permissions }: ProjectSituation): ReadonlyArray<string> =>
  permissions.waitingRequests.length === 0
    ? []
    : [`Tool calls that wait for the user's answer: ${permissions.waitingRequests.length}`]

const appLine = ({ appRun }: ProjectSituation): string =>
  appRun._tag === "NotRunning"
    ? "The project's app does not run"
    : `The project's app runs${appRun.address === undefined ? "" : ` at ${appRun.address}`}`

/** The facts of the project, so that "where are we at?" needs no tool call. */
export const projectFacts = (situation: ProjectSituation): string =>
  [
    ...requirementLines(situation),
    ...workLines(situation),
    ...waitingForUserLines(situation),
    appLine(situation),
  ].join("\n")
