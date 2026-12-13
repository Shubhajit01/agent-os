import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

const MAIN = join(import.meta.dir, "..", "src", "main.ts")

let dir: string
let home: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "agent-os-cli-"))
  home = join(dir, "home")
})
afterEach(async () => {
  await cli("daemon", "stop")
  await rm(dir, { recursive: true, force: true })
})

/** Runs `agent-os <args>` as a real process, with no terminal on stdin. */
const cli = async (...args: Array<string>) => {
  const child = Bun.spawn([process.execPath, MAIN, ...args], {
    env: { ...process.env, AGENT_OS_HOME: home },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  })
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return { code, text: out + err }
}

describe("agent-os CLI", () => {
  test("first-time journey: doctor, setup, daemon start, status, stop", async () => {
    const doctor = await cli("doctor")
    expect(doctor.text).toContain("git")
    expect(doctor.text).toContain("missing: run agent-os setup")

    const early = await cli("daemon", "start")
    expect(early.code).toBe(1)
    expect(early.text).toContain("Run: agent-os setup")
    await expect(stat(home)).rejects.toThrow()

    const noTty = await cli("setup")
    expect(noTty.code).toBe(1)
    expect(noTty.text).toContain("agent-os setup --yes")
    await expect(stat(home)).rejects.toThrow()

    expect((await cli("setup", "--yes")).text).toContain("is set up")
    expect((await cli("daemon", "start")).text).toContain("The daemon started")
    expect((await cli("daemon", "start")).text).toContain("already running")

    const status = await cli("status")
    expect(status.code).toBe(0)
    expect(status.text).toContain(`home     ${home}`)
    expect(status.text).toMatch(/device {3}.+ \(dmn_/)

    expect((await cli("daemon", "stop")).text).toContain("The daemon stopped")
    const after = await cli("status")
    expect(after.code).toBe(1)
    expect(after.text).toContain("not running")
  }, 30_000)

  test("setup --yes does not take over a folder Agent OS did not make, unless --adopt", async () => {
    await mkdir(home)
    await writeFile(join(home, "notes.txt"), "mine")
    const refused = await cli("setup", "--yes")
    expect(refused.code).toBe(1)
    expect(refused.text).toContain("--adopt")
    expect((await cli("setup", "--yes", "--adopt")).code).toBe(0)
    expect((await cli("setup", "--yes")).text).toContain("already set up")
  }, 30_000)
})
