import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ProjectCommand } from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { Duration, Effect, Option } from "effect"
import { ChildProcessSpawner } from "effect/process"
import { runProjectCommand } from "./runProjectCommand.ts"

let folder: string
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "command-"))
})
afterEach(() => rm(folder, { recursive: true, force: true }))

const run = (command: string, timeLimit = Duration.seconds(10)) =>
  Effect.runPromise(
    Effect.flatMap(ChildProcessSpawner.ChildProcessSpawner, (spawner) =>
      runProjectCommand(spawner, { command: ProjectCommand.make(command), folder, timeLimit }),
    ).pipe(Effect.provide(BunServices.layer)),
  )

const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const pidWrittenByTheCommand = async () => Number(await readFile(join(folder, "pid"), "utf8"))

describe("runProjectCommand", () => {
  test("runs the line in the shell, in the folder; success gives no failure", async () => {
    expect(await run('echo "$CI" > ci && test "$(cat ci)" = true')).toEqual(Option.none())
    expect(await readFile(join(folder, "ci"), "utf8")).toBe("true\n")
  })

  test("a failure has the code and the last 80 lines of both outputs", async () => {
    const failure = Option.getOrThrow(await run("seq 1 200; echo broken >&2; exit 2"))
    expect(failure.problem).toEndWith("ended with code 2")
    expect(failure.lastLines.split("\n")).toHaveLength(80)
    expect(failure.lastLines).toContain("broken")
  })

  test("a command that does not exist is a failure, not an error", async () => {
    expect(Option.getOrThrow(await run("no-such-program-here")).problem).toContain("code 127")
  })

  test("the time limit stops the command and the processes that it started", async () => {
    const failure = await run("echo started; sleep 30 & echo $! > pid; wait", Duration.millis(300))
    expect(Option.getOrThrow(failure)).toMatchObject({
      problem: expect.stringContaining("did not end in 300ms"),
      lastLines: "started",
    })
    expect(isAlive(await pidWrittenByTheCommand())).toBe(false)
  })

  test("a server that a check left behind does not hold the attempt, and is stopped", async () => {
    const started = Date.now()
    expect(await run("sleep 30 & echo $! > pid")).toEqual(Option.none())
    expect(Date.now() - started).toBeLessThan(5000)
    expect(isAlive(await pidWrittenByTheCommand())).toBe(false)
  })
})
