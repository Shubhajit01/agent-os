import { describe, expect } from "bun:test"
import { compiledCli, FAKE_ACP_AGENT } from "./fixtures/cliJourney.ts"

const { journey } = compiledCli()

describe("agent-os CLI: agents", () => {
  journey(
    "agent add, list, remove with a fake ACP adapter",
    async ({ cli, rowsOf }) => {
      await cli("setup", "--yes")
      await cli("daemon", "start")
      const fake = FAKE_ACP_AGENT
      const via = (mode: string) => ["--command", process.execPath, "--", fake, mode]

      expect((await cli("agent")).text).toContain("No agents. Add one: agent-os agent add claude")
      const added = await cli("agent", "add", "fake", ...via("ok"))
      expect(added.code).toBe(0)
      expect(added.text).toContain("Added fake (fake-acp 1.2.3, ACP 1), the default agent.")
      expect((await cli("agent", "list")).text).toContain("fake (default)")
      const rows = rowsOf("agents") as Array<{ name: string; launch: string; is_default: number }>
      expect(rows).toMatchObject([{ name: "fake", is_default: 1 }])
      expect(JSON.parse(rows[0]?.launch ?? "")).toMatchObject({
        _tag: "Acp",
        command: process.execPath,
      })

      const again = await cli("agent", "add", "fake", ...via("ok"))
      expect(again.text).toContain("An agent with this name is already added")
      const crash = await cli("agent", "add", "broken", ...via("crash"))
      expect(crash.code).toBe(1)
      expect(crash.text).toContain("fake-acp: not logged in")
      expect(crash.text).toContain("Nothing was saved.")
      const v2 = await cli("agent", "add", "old", ...via("v2"))
      expect(v2.text).toContain("Agent OS speaks ACP 1")
      expect((await cli("agent", "add", "Bad")).text).toContain("Not an agent name")
      expect((await cli("agent", "add", "x", "--", "arg")).text).toContain(
        "Adapter arguments need --command",
      )

      expect((await cli("agent", "remove", "nope")).text).toContain("No such agent")
      expect((await cli("agent", "remove", "fake")).text).toContain("Removed fake.")
      expect(rowsOf("agents")).toEqual([])
    },
    60_000,
  )
})
