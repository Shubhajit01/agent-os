// `agent-os daemon run [--setup]` for tests: the real daemon, home from AGENT_OS_HOME.
import { BunRuntime } from "@effect/platform-bun"
import { runDaemon } from "../../../main/index.ts"

BunRuntime.runMain(runDaemon({ setup: process.argv.includes("--setup") }))
