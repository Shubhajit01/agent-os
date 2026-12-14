import { DaemonClient, DeviceGuard, DOCTOR_TOOLS, ToolProbe } from "@agent-os/daemon"
import { Console, Effect } from "effect"
import { Command } from "effect/cli"
import { userError } from "../output/Explain.ts"

// agent-os doctor: works before setup and without the daemon (journey step 1).
export const doctor = Command.make("doctor", {}, () =>
  Effect.gen(function* () {
    const probe = yield* ToolProbe
    const tools = yield* Effect.forEach(
      DOCTOR_TOOLS,
      (tool) => Effect.map(probe.find(tool.name), (info) => ({ ...tool, ...info })),
      { concurrency: "unbounded" },
    )
    for (const t of tools) {
      const mark = t.path ? "ok  " : t.required ? "FAIL" : "--  "
      const where = t.path ? `${t.path}${t.version ? ` (${t.version})` : ""}` : "not found"
      yield* Console.log(`${mark} ${t.name.padEnd(18)} ${where}${t.required ? "" : "  optional"}`)
    }
    const guard = yield* (yield* DeviceGuard).state.pipe(Effect.orElseSucceed(() => "unknown"))
    const running = yield* (yield* DaemonClient).isRunning
    yield* Console.log(`home     ${guard === "ready" ? "set up" : `${guard}: run agent-os setup`}`)
    yield* Console.log(`daemon   ${running ? "running" : "not running"}`)
    if (tools.some((t) => t.required && !t.path)) {
      return yield* userError("A required tool is missing.")
    }
  }),
).pipe(Command.withDescription("Check the tools Agent OS needs on this device."))
