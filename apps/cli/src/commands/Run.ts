import { DaemonClient } from "@agent-os/daemon"
import type { ProjectId, RunStatus } from "@agent-os/domain"
import { Console, DateTime, Effect } from "effect"
import { Command } from "effect/cli"
import { withExplain } from "../output/Explain.ts"
import { currentProject } from "./CurrentProject.ts"

/** What `agent-os run status` shows: paused or not, the limit, the attempts in flight. */
export const runStatusText = (s: RunStatus) =>
  [
    s.paused
      ? `Paused: ${s.reason ?? "no reason given"}. To go on: agent-os run resume`
      : "Running: ready tasks start on their own.",
    `Limit: ${s.parallel} ${s.parallel === 1 ? "attempt" : "attempts"} at a time on this device.`,
    ...(s.inFlight.length === 0
      ? ["No attempt runs now."]
      : s.inFlight.map(
          (a) => `  ${a.task}  attempt ${a.attempt}  since ${DateTime.formatIso(a.since)}`,
        )),
  ].join("\n")

/** One run call for the project of this folder, then its status. */
const runCall = (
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

const status = runCall((c, p) => c.runStatus(p))

// agent-os run status
const statusCommand = Command.make("status", {}, () => status).pipe(
  Command.withDescription("Show if tasks run, the limit, and the attempts in flight."),
)

// agent-os run pause
const pause = Command.make("pause", {}, () => runCall((c, p) => c.runPause(p))).pipe(
  Command.withDescription(
    "A safety stop: no task starts, and the attempts in flight stop and go back to ready.",
  ),
)

// agent-os run resume
const resume = Command.make("resume", {}, () => runCall((c, p) => c.runResume(p))).pipe(
  Command.withDescription("Start ready tasks again after a pause."),
)

// agent-os run: the status
export const run = Command.make("run", {}, () => status).pipe(
  Command.withDescription(
    "Task runs of the project of this folder. Ready tasks start on their own; this shows and stops them.",
  ),
  Command.withSubcommands([statusCommand, pause, resume]),
)
