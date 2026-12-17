import { Database } from "bun:sqlite"
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

/**
 * Speed: Bun loads the CLI from source in about 0.5 s, and the tests run the CLI about 80
 * times. So the tests compile the CLI once, with bytecode (as `bun build --compile` does for
 * a release), in about 1 s; a run then starts in about 0.1 s. The journeys run at the same
 * time, each in its own temp folder with its own home and daemon.
 */
let build: string
/** The compiled `agent-os` program. */
let main: string
beforeAll(async () => {
  build = await mkdtemp(join(tmpdir(), "agent-os-cli-build-"))
  const out = await Bun.build({
    entrypoints: [join(import.meta.dir, "main.ts")],
    target: "bun",
    format: "esm",
    bytecode: true,
    compile: { outfile: join(build, "agent-os") },
  })
  if (!out.success) throw new AggregateError(out.logs, "Cannot build the CLI")
  main = join(build, "agent-os")
})
afterAll(async () => {
  await rm(build, { recursive: true, force: true })
})

/** A temp folder with a home in it, and the CLI run against that home. */
const sandbox = async () => {
  const dir = await mkdtemp(join(tmpdir(), "agent-os-cli-"))
  const home = join(dir, "home")

  /** Runs `agent-os <args>` as a real process in the folder `cwd`, with `input` on stdin. */
  const cliAt = async (
    cwd: string | undefined,
    input: string | undefined,
    ...args: Array<string>
  ) => {
    const child = Bun.spawn([main, ...args], {
      ...(cwd === undefined ? {} : { cwd }),
      env: { ...process.env, AGENT_OS_HOME: home },
      stdin: input === undefined ? "ignore" : new Blob([input]),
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

  /** Same, with `input` on stdin. */
  const cliWithInput = (input: string | undefined, ...args: Array<string>) =>
    cliAt(undefined, input, ...args)

  /** Same, with no terminal on stdin. */
  const cli = (...args: Array<string>) => cliWithInput(undefined, ...args)

  /** The rows of one table of the state database in the test home. */
  const rowsOf = (table: string) => {
    const db = new Database(join(home, "agent-os.sqlite"), { readonly: true })
    const rows = db.query(`SELECT * FROM ${table}`).all()
    db.close()
    return rows
  }

  return { dir, home, cli, cliWithInput, cliAt, rowsOf }
}

type Sandbox = Awaited<ReturnType<typeof sandbox>>

/** A CLI journey that runs at the same time as the others. It stops its daemon at the end. */
const journey = (name: string, body: (s: Sandbox) => Promise<void>, timeout = 30_000) =>
  test.concurrent(
    name,
    async () => {
      const s = await sandbox()
      try {
        await body(s)
      } finally {
        await s.cli("daemon", "stop")
        await rm(s.dir, { recursive: true, force: true })
      }
    },
    timeout,
  )

describe("agent-os CLI", () => {
  journey(
    "first-time journey: doctor, setup, daemon start, status, stop",
    async ({ home, cli }) => {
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
    },
    30_000,
  )

  journey(
    "setup --yes does not take over a folder Agent OS did not make, unless --adopt",
    async ({ home, cli }) => {
      await mkdir(home)
      await writeFile(join(home, "notes.txt"), "mine")
      const refused = await cli("setup", "--yes")
      expect(refused.code).toBe(1)
      expect(refused.text).toContain("--adopt")
      expect((await cli("setup", "--yes", "--adopt")).code).toBe(0)
      expect((await cli("setup", "--yes")).text).toContain("already set up")
    },
    30_000,
  )

  journey(
    "forge journey without a forge: file-secrets consent, status, setup errors, no token leak",
    async ({ home, cli, cliWithInput, rowsOf }) => {
      const TOKEN = "f00dfeedf00dfeedf00dfeedf00dfeedf00dfeed"
      const setup = await cli("setup", "--yes", "--file-secrets")
      expect(setup.code).toBe(0)
      expect(setup.text).toContain("Secrets: in ")
      if (setup.text.includes("files only you can read")) {
        // No OS secret manager here: the consent is a row of the state database.
        expect(rowsOf("file_secrets_consent")).toMatchObject([{ via: "flag" }])
      }

      expect((await cli("daemon", "start")).text).toContain("The daemon started")
      expect((await cli("status")).text).toContain(
        "forge    not connected: run agent-os forge setup",
      )

      const status = await cli("forge", "status")
      expect(status.code).toBe(1)
      expect(status.text).toContain("No forge is connected. Run: agent-os forge setup")

      const noUrl = await cliWithInput(TOKEN, "forge", "setup", "--token-stdin")
      expect(noUrl.code).toBe(1)
      expect(noUrl.text).toContain("--token-stdin needs --url")

      const badUrl = await cliWithInput(
        TOKEN,
        "forge",
        "setup",
        "--url",
        "ftp://x",
        "--token-stdin",
      )
      expect(badUrl.code).toBe(1)
      expect(badUrl.text).toContain("Not an http(s) URL")

      const noTty = await cli("forge", "setup", "--url", "http://127.0.0.1:1")
      expect(noTty.code).toBe(1)
      expect(noTty.text).toContain("--token-stdin")

      const nobody = await cliWithInput(
        `${TOKEN}\n`,
        "forge",
        "setup",
        "--url",
        "http://127.0.0.1:1/",
        "--token-stdin",
      )
      expect(nobody.code).toBe(1)
      expect(nobody.text).toContain("No forge answered")
      expect(nobody.text).not.toContain(TOKEN)
      expect(await readFile(join(home, "daemon.log"), "utf8")).not.toContain(TOKEN)
      expect(rowsOf("forge")).toEqual([])
    },
    30_000,
  )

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
      await expect(stat(join(repo, ".agent-os"))).rejects.toThrow()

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
      const fake = join(
        import.meta.dir,
        "../../../packages/daemon/src/agent/live/fixtures/fake-acp-agent.ts",
      )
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

  journey(
    "agent add, list, remove with a fake ACP adapter",
    async ({ cli, rowsOf }) => {
      await cli("setup", "--yes")
      await cli("daemon", "start")
      const fake = join(
        import.meta.dir,
        "../../../packages/daemon/src/agent/live/fixtures/fake-acp-agent.ts",
      )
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
