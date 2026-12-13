// `agent-os daemon run` for tests: the real daemon, home from AGENT_OS_HOME.
import { BunRuntime } from "@effect/platform-bun"
import { runDaemon } from "../../../src/api/DaemonMain.ts"

BunRuntime.runMain(runDaemon)
