import { DaemonClient } from "@agent-os/daemon"
import type { ProjectId, RunStatus } from "@agent-os/domain"
import { Console, DateTime, Effect } from "effect"
import { Command } from "effect/cli"
import { withExplain } from "../output/Explain.ts"
import { currentProject } from "./CurrentProject.ts"

/** What `agent-os run status` shows: paused or not, the limit, the attempts in flight. */
export const runStatusText = (status: RunStatus) =>
  [
    status.paused
      ? `Paused: ${status.reason ?? "no reason given"}. To go on: agent-os run resume`
      : "Running: ready tasks start on their own.",
    `Limit: ${status.parallel} ${status.parallel === 1 ? "attempt" : "attempts"} at a time on this device.`,
    ...(status.inFlight.length === 0
      ? ["No attempt runs now."]
      : status.inFlight.map(
          (attempt) =>
            `  ${attempt.task}  attempt ${attempt.attempt}  since ${DateTime.formatIso(attempt.since)}`,
        )),
  ].join("\n")

/** Shows the run status that a run call for the project of this folder gives. */
const showRunStatusAfter = (
  call: (
    client: DaemonClient["Service"],
    project: ProjectId,
  ) => ReturnType<DaemonClient["Service"]["runStatus"]>,
) =>
  withExplain(
    Effect.gen(function* () {
      const status = yield* call(yield* DaemonClient, yield* currentProject)
      yield* Console.log(runStatusText(status))
    }),
  )

const showRunStatus = showRunStatusAfter((client, project) => client.runStatus(project))

// agent-os run status
const statusCommand = Command.make("status", {}, () => showRunStatus).pipe(
  Command.withDescription("Show if tasks run, the limit, and the attempts in flight."),
)

// agent-os run pause
const pause = Command.make("pause", {}, () =>
  showRunStatusAfter((client, project) => client.runPause(project)),
).pipe(
  Command.withDescription(
    "A safety stop: no task starts, and the attempts in flight stop and go back to ready.",
  ),
)

// agent-os run resume
const resume = Command.make("resume", {}, () =>
  showRunStatusAfter((client, project) => client.runResume(project)),
).pipe(Command.withDescription("Start ready tasks again after a pause."))

// agent-os run: the status
export const run = Command.make("run", {}, () => showRunStatus).pipe(
  Command.withDescription(
    "Task runs of the project of this folder. Ready tasks start on their own; this shows and stops them.",
  ),
  Command.withSubcommands([statusCommand, pause, resume]),
)
