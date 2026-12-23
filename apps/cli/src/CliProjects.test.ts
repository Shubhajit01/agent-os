import { Database } from "bun:sqlite"
import { describe, expect } from "bun:test"
import { existsSync } from "node:fs"
import { mkdir, realpath, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { compiledCli } from "./fixtures/cliJourney.ts"

const { journey } = compiledCli()

describe("agent-os CLI: init, projects, req, discuss", () => {
  journey(
    "init and projects without a forge: each stop says what to do, nothing is written",
    async ({ dir, cli, cliAt }) => {
      expect((await cli("setup", "--yes", "--file-secrets")).code).toBe(0)
      expect((await cli("daemon", "start")).code).toBe(0)
      expect((await cli("projects")).text).toContain(
        "No projects. In a git repo, run: agent-os init",
      )

      const plain = join(dir, "plain")
      await mkdir(plain)
      const notRepo = await cliAt(plain, undefined, "init")
      expect(notRepo.code).toBe(1)
      expect(notRepo.text).toContain("not in a git repo")

      const repo = join(dir, "repo")
      await mkdir(join(repo, "sub"), { recursive: true })
      const git = (...args: Array<string>) =>
        Bun.spawnSync(["git", ...args], {
          cwd: repo,
          env: {
            ...process.env,
            GIT_AUTHOR_NAME: "t",
            GIT_AUTHOR_EMAIL: "t@t",
            GIT_COMMITTER_NAME: "t",
            GIT_COMMITTER_EMAIL: "t@t",
          },
        })
      git("init", "-q", "-b", "main")
      const empty = await cliAt(join(repo, "sub"), undefined, "init")
      expect(empty.code).toBe(1)
      expect(empty.text).toContain("no commit yet")

      await writeFile(join(repo, "a.txt"), "a")
      git("add", "a.txt")
      git("commit", "-q", "-m", "a")
      const noForge = await cliAt(repo, undefined, "init", "--yes")
      expect(noForge.code).toBe(1)
      expect(noForge.text).toContain("No forge is connected. Run: agent-os forge setup")
      expect(existsSync(join(repo, ".agent-os"))).toBe(false)

      const bad = await cli("projects", "forget", "nope")
      expect(bad.code).toBe(1)
      expect(bad.text).toContain("Not a project ID")
    },
    30_000,
  )

  journey(
    "req and discuss: add, list, show, questions, in the project of the folder",
    async ({ dir, home, cli, cliAt }) => {
      expect((await cli("setup", "--yes", "--file-secrets")).code).toBe(0)
      expect((await cli("daemon", "start")).code).toBe(0)
      const repo = await realpath(dir)
      await mkdir(join(repo, "sub"))
      // A project record as init writes it (init itself needs a forge).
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
      const at = (...args: Array<string>) => cliAt(join(repo, "sub"), undefined, ...args)

      expect((await at("req")).text).toContain(
        'No requirements. Add one: agent-os req add "<text>"',
      )
      const added = await at("req", "add", "Add login with email", "--no-chat")
      expect(added.code).toBe(0)
      expect(added.text).toContain("Refine it with the agent: agent-os req chat")
      const id = /Added (req_\w+) \(draft\)\./.exec(added.text)?.[1] ?? ""
      expect(id).not.toBe("")
      expect((await at("req", "list")).text).toContain(`${id}  draft  v1  Add login with email`)
      const shown = await at("req", "show", id)
      expect(shown.text).toContain(`${id} (draft, version 1)`)
      expect(shown.text).toContain("Progress: 0 of 0 tasks done")
      expect((await at("discuss")).text).toContain("No open questions.")

      const noQuestion = await at("discuss", "answer", `dsc_01JF${"0".repeat(21)}1`, "Yes")
      expect(noQuestion.code).toBe(1)
      expect(noQuestion.text).toContain("No open question with this ID in this project")
      const noReq = await at("req", "show", `req_01JF${"0".repeat(21)}9`)
      expect(noReq.text).toContain("No requirement with this ID in this project")
      expect((await at("req", "show", "nope")).text).toContain("Not a requirement ID")
      const noAgent = await at("req", "chat", id, "Magic link")
      expect(noAgent.code).toBe(1)
      expect(noAgent.text).toContain("To add one: agent-os agent add claude")
      expect((await at("req", "log", id)).text).toContain("No messages yet.")
      const notStructured = await at("req", "lock", id)
      expect(notStructured.code).toBe(1)
      expect(notStructured.text).toContain("has not written the structured form yet")
      const outside = await cliAt(tmpdir(), undefined, "req", "list")
      expect(outside.code).toBe(1)
      expect(outside.text).toContain("This folder is not in a project. Run: agent-os init")
    },
    30_000,
  )
})
