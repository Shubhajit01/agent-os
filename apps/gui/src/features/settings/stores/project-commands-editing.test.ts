import { describe, expect, test } from "bun:test"
import { ProjectCommand, type ProjectCommands, type ProjectCommandsState } from "@agent-os/domain"
import { Option, Schema } from "effect"
import { createRoot, createSignal } from "solid-js"
import {
  commandLinesOf,
  commandsOf,
  createProjectCommandsEditing,
} from "./project-commands-editing.ts"

const command = Schema.decodeUnknownSync(ProjectCommand)
const waiting: ProjectCommandsState = {
  _tag: "WaitingForUserToConfirm",
  found: { install: command("bun install"), checks: [] },
}

describe("project commands editing", () => {
  test("empty lines and spaces at the ends are left out of the commands", () => {
    expect(commandsOf({ install: "  ", checks: [" bun run test ", "", "bun run lint"] })).toEqual(
      Option.some({ checks: [command("bun run test"), command("bun run lint")] }),
    )
  })

  test("a command of more than 1000 characters is not valid", () => {
    expect(Option.isNone(commandsOf({ install: "", checks: ["x".repeat(1001)] }))).toBe(true)
  })

  test("commands without install show an empty install line", () => {
    const commands: ProjectCommands = { checks: [] }
    expect(commandLinesOf(commands)).toEqual({ install: "", checks: [] })
  })

  test("a failed save keeps the lines the user typed", async () => {
    await createRoot(async (dispose) => {
      const [state] = createSignal(waiting)
      const editing = createProjectCommandsEditing(state)
      editing.writeInstall("npm ci")
      await editing.confirm(() => Promise.resolve(false))
      expect(editing.shownLines().install).toBe("npm ci")
      dispose()
    })
  })

  test("a saved change drops the edits, so the lines show the daemon's answer", async () => {
    await createRoot(async (dispose) => {
      const [state] = createSignal(waiting)
      const editing = createProjectCommandsEditing(state)
      editing.writeInstall("npm ci")
      await editing.confirm(() => Promise.resolve(true))
      expect(editing.shownLines().install).toBe("bun install")
      dispose()
    })
  })
})
