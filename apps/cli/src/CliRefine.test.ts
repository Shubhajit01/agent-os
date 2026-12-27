import { Database } from "bun:sqlite"
import { describe, expect } from "bun:test"
import { realpath } from "node:fs/promises"
import { join } from "node:path"
import { compiledCli, FAKE_ACP_AGENT } from "./fixtures/cliJourney.ts"

const { journey } = compiledCli()

describe("agent-os CLI: req refinement", () => {
  journey(
    "req refinement and plan: add, chat, log, lock, plan, tasks, with a fake agent",
    async ({ dir, home, cli, cliAt, cliWithInput }) => {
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
      const id = /Added (REQ-\d+) \(draft\)\./.exec(added.text)?.[1] ?? ""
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
      expect(shown.text).toContain(`${id} (locked)`)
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
      const api = /(TASK-\d+) {2}planned {2}Add the login API/.exec(planned.text)?.[1] ?? "none"
      expect(planned.text).toMatch(
        new RegExp(`TASK-\\d+  planned  Add the login form  \\(after ${api}\\)`),
      )
      const idOfTask = (number: string) => {
        const database = new Database(join(home, "agent-os.sqlite"), { readonly: true })
        const row = database
          .query("SELECT id FROM tasks WHERE number = ?")
          .get(Number(number.slice("TASK-".length))) as { id: string }
        database.close()
        return row.id
      }
      // The scheduler starts the first task at once. This repo has no forge, so the attempt
      // ends with a device error: the task is released and the project pauses. Wait for it.
      const released = async () => {
        for (let i = 0; i < 100; i++) {
          const d = new Database(join(home, "agent-os.sqlite"), { readonly: true })
          const row = d
            .query("SELECT note FROM tasks WHERE number = ?")
            .get(Number(api.slice("TASK-".length))) as {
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
      expect((await at("req", "show", id)).text).toContain(`${id} (planned)`)
      const twice = await at("req", "plan", id)
      expect(twice.code).toBe(1)
      expect(twice.text).toContain("This requirement has tasks already")

      // Slice 6b: the run commands. The attempt above ended with a device error (no forge is
      // connected), so the project is paused with the reason, and the task shows its attempt.
      expect(listed.text).toContain(`  ${api}  planned  Add the login API  [attempt 1: `)
      const paused = await at("scheduler")
      expect(paused.text).toContain("Paused: ")
      expect(paused.text).toContain("To go on: agent-os scheduler resume")
      expect(paused.text).toContain("Limit: 2 attempts at a time on this device.")
      expect((await at("scheduler", "pause")).text).toContain("Paused: paused by the user.")

      const notFailed = await at("tasks", "retry", api)
      expect(notFailed.code).toBe(1)
      expect(notFailed.text).toContain(`${api} did not fail: it is planned. See: agent-os tasks`)
      const database = new Database(join(home, "agent-os.sqlite"))
      database.run("PRAGMA busy_timeout = 5000")
      database.run("UPDATE tasks SET status = 'failed', note = 'gave up' WHERE id = ?", [
        idOfTask(api),
      ])
      database.close()
      expect((await at("tasks")).text).toContain(`agent-os tasks retry ${api}`)
      const retried = await at("tasks", "retry", api)
      expect(retried.text).toContain(`${api} is planned again.`)
      expect(retried.text).toContain("To start it: agent-os scheduler resume")
      expect((await at("tasks")).text).toContain(`  ${api}  planned  Add the login API`)

      // Nothing logged: the attempt ended before the agent started.
      const noLog = await at("logs", api)
      expect(noLog.code).toBe(0)
      expect(noLog.text).toContain("No run log for this task yet.")
      expect((await at("logs", "nope")).text).toContain("Not a task number such as TASK-12: nope")

      expect((await cli("settings")).text).toContain("execution.parallel = 2")
      expect((await cli("settings", "set", "execution.parallel", "1")).text).toContain(
        "Set execution.parallel = 1.",
      )
      const invalid = await cli("settings", "set", "execution.parallel", "0")
      expect(invalid.code).toBe(1)
      expect(invalid.text).toContain("Not a valid value: ")
      expect((await at("scheduler", "status")).text).toContain("Limit: 1 attempt at a time")

      // The git helper of a work tree: no claim, no forge access. Store and erase do nothing.
      const helper = [
        "git-credential",
        "--project",
        `prj_01JF${"0".repeat(21)}1`,
        "--task",
        idOfTask(api),
      ]
      const refused = await cliWithInput("protocol=http\nhost=f\n\n", ...helper, "get")
      expect(refused.code).toBe(1)
      expect(refused.text).toContain("This device does not run this task now")
      expect((await cliWithInput("host=f\n", ...helper, "store")).code).toBe(0)

      // Slice 8: change the planned requirement, lock the change, then cancel it.
      const changed = await at("req", "change", id, "Magic link, 7 days")
      expect(changed.code).toBe(0)
      const changeId = /Added (REQ-\d+) \(draft\)\./.exec(changed.text)?.[1] ?? ""
      expect(changed.text).toContain(`It replaces ${id} when you lock it`)
      expect(changed.text).toContain("agent> Clear. I wrote the requirement.")
      const lockedChange = await at("req", "lock", changeId)
      expect(lockedChange.text).toContain(`It replaces ${id}: its unfinished tasks are discarded.`)
      const all = await at("req", "list")
      expect(all.text).toContain(`${id}  replaced  Add login with email  (replaced by ${changeId})`)
      expect(all.text).toContain(`(replaces ${id})`)
      expect((await at("tasks")).text).toContain(`  ${api}  discarded  Add the login API`)
      const notAgain = await at("req", "change", id, "Other")
      expect(notAgain.code).toBe(1)
      expect(notAgain.text).toContain("replaced or cancelled already")
      const cancelled = await at("req", "cancel", changeId)
      expect(cancelled.text).toContain(`Cancelled ${changeId}. Discarded 0 unfinished tasks`)
    },
    60_000,
  )
})
