import { Database } from "bun:sqlite"
import { describe, expect } from "bun:test"
import { realpath } from "node:fs/promises"
import { join } from "node:path"
import { compiledCli, FAKE_ACP_AGENT } from "./fixtures/cliJourney.ts"

const { journey } = compiledCli()

describe("agent-os CLI: req refinement", () => {
  journey(
    "req refinement and plan: add, chat, log, lock, plan, tasks, with a fake agent",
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

      // Slice 6a: plan the locked requirement, then list the tasks.
      expect((await at("tasks")).text).toContain("No tasks. Plan a locked requirement")
      const planned = await at("req", "plan", id)
      expect(planned.code).toBe(0)
      expect(planned.text).toContain(`Planned ${id}: 2 tasks.`)
      const api = /(tsk_\w+) {2}planned {2}Add the login API/.exec(planned.text)?.[1] ?? "none"
      expect(planned.text).toMatch(
        new RegExp(`tsk_\\w+  planned  Add the login form  \\(after ${api}\\)`),
      )
      // The scheduler starts the first task at once. This repo has no forge, so the attempt
      // ends with a device error: the task is released and the project pauses. Wait for it.
      const released = async () => {
        for (let i = 0; i < 100; i++) {
          const d = new Database(join(home, "agent-os.sqlite"), { readonly: true })
          const row = d.query("SELECT note FROM tasks WHERE id = ?").get(api) as {
            note: string | null
          } | null
          d.close()
          if (row?.note) return row.note
          await Bun.sleep(20)
        }
        return "not released"
      }
      expect(await released()).not.toBe("not released")
      const listed = await at("tasks")
      expect(listed.text).toContain(`${id}:`)
      expect(listed.text).toContain(`  ${api}  planned  Add the login API`)
      expect((await at("req", "show", id)).text).toContain(`${id} (planned, version 1)`)
      const twice = await at("req", "plan", id)
      expect(twice.code).toBe(1)
      expect(twice.text).toContain("This requirement has tasks already")
    },
    60_000,
  )
})
