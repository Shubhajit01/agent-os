import { describe, expect, test } from "bun:test"
import { ProjectCommand, type ProjectCommands } from "@agent-os/domain"
import { Schema } from "effect"
import { commandLinesOf, commandsOf } from "./project-commands-editing.ts"

const command = Schema.decodeUnknownSync(ProjectCommand)

describe("project commands editing", () => {
  test("empty lines and spaces at the ends are left out of the commands", () => {
    expect(commandsOf({ install: "  ", checks: [" bun run test ", "", "bun run lint"] })).toEqual({
      checks: [command("bun run test"), command("bun run lint")],
    })
  })

  test("a filled install line becomes the install command", () => {
    expect(commandsOf({ install: "bun install", checks: [] })).toEqual({
      install: command("bun install"),
      checks: [],
    })
  })

  test("commands without install show an empty install line", () => {
    const commands: ProjectCommands = { checks: [] }
    expect(commandLinesOf(commands)).toEqual({ install: "", checks: [] })
  })
})
