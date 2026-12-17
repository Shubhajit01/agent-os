import { Database } from "bun:sqlite"
import { describe, expect } from "bun:test"
import { realpath } from "node:fs/promises"
import { join } from "node:path"
import { compiledCli, FAKE_ACP_AGENT } from "./fixtures/cliJourney.ts"

const { journey } = compiledCli()

describe("agent-os CLI: req refinement", () => {
  journey(
    "req refinement: add with the first turn, chat, log, lock, with a fake agent",
    async ({ dir, home, cli, cliAt }) => {
      expect((await cli("setup", "--yes", "--file-secrets")).code).toBe(0)
      expect((await cli("daemon", "start")).code).toBe(0)
      const repo = await realpath(dir)
      const db = new Database(join(home, "agent-os.sqlite"))
      db.run("INSERT INTO projects (id, repo, name, created_at, forge) VALUES (?, ?, ?, ?, ?)", [
        `prj_01JF${"0".repeat(21)}1`,
        repo,
        "app",
        new Date(0).toISOString(),
        JSON.stringify({
          provider: "gitea",
          url: "http://f",
          owner: "me",
          name: "app",
          branch: "main",
        }),
      ])
      db.close()
      const at = (...args: Array<string>) => cliAt(repo, undefined, ...args)
      const fake = FAKE_ACP_AGENT
      expect(
        (await cli("agent", "add", "fake", "--command", process.execPath, "--", fake, "refine"))
          .code,
      ).toBe(0)

      const added = await at("req", "add", "Add login with email")
      expect(added.code).toBe(0)
      const id = /Added (req_\w+) \(draft\)\./.exec(added.text)?.[1] ?? ""
      expect(added.text).toContain("agent> Password or magic link?")
      expect(added.text).toContain(`Reply: agent-os req chat ${id}`)

      const turn = await at("req", "chat", id, "Magic link, 30 days")
      expect(turn.code).toBe(0)
      expect(turn.text).toContain("agent> Clear. I wrote the requirement.")
      expect(turn.text).toContain(`lock it: agent-os req lock ${id}`)
      expect((await at("req", "log", id)).text).toContain(
        [
          "you> Add login with email",
          "agent> Password or magic link?",
          "you> Magic link, 30 days",
          "agent> Clear. I wrote the requirement.",
        ].join("\n"),
      )

      const locked = await at("req", "lock", id)
      expect(locked.code).toBe(0)
      expect(locked.text).toContain(`Locked ${id}.`)
      const shown = await at("req", "show", id)
      expect(shown.text).toContain(`${id} (locked, version 1)`)
      expect(shown.text).toContain("Goal: Users log in with an email magic link")
      expect(shown.text).toContain("Out of scope:\n  - Passwords")
      const again = await at("req", "chat", id, "One more thing")
      expect(again.code).toBe(1)
      expect(again.text).toContain("This requirement is locked")
    },
    60_000,
  )
})
