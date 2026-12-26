import { describe, expect, test } from "bun:test"
import { type ComputerSetup, computerIsReady, setupIsInProgress } from "./ComputerSetup.ts"

const gitReadyAndDocker = (
  dockerState: ComputerSetup["parts"][number]["state"],
): ComputerSetup => ({
  parts: [
    { name: "git", state: { _tag: "Ready" } },
    { name: "docker", state: dockerState },
  ],
})

describe("ComputerSetup", () => {
  test("a computer is ready only when every part is ready", () => {
    expect(computerIsReady(gitReadyAndDocker({ _tag: "Ready" }))).toBe(true)
    expect(computerIsReady(gitReadyAndDocker({ _tag: "Stopped" }))).toBe(false)
    expect(computerIsReady(gitReadyAndDocker({ _tag: "Failed", reason: "no network" }))).toBe(false)
  })

  test("setup is in progress while one part installs", () => {
    const installing = { _tag: "InProgress", work: { _tag: "Installing" } } as const
    expect(setupIsInProgress(gitReadyAndDocker(installing))).toBe(true)
    expect(setupIsInProgress(gitReadyAndDocker({ _tag: "Ready" }))).toBe(false)
  })
})
