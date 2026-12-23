import { describe, expect } from "bun:test"
import { existsSync } from "node:fs"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { compiledCli } from "./fixtures/cliJourney.ts"

const { journey } = compiledCli()

describe("agent-os CLI: setup, daemon, forge", () => {
  journey(
    "first-time journey: doctor, setup, daemon start, status, stop",
    async ({ home, cli }) => {
      const doctor = await cli("doctor")
      expect(doctor.text).toContain("git")
      expect(doctor.text).toContain("missing: run agent-os setup")

      const early = await cli("daemon", "start")
      expect(early.code).toBe(1)
      expect(early.text).toContain("Run: agent-os setup")
      expect(existsSync(home)).toBe(false)

      const noTty = await cli("setup")
      expect(noTty.code).toBe(1)
      expect(noTty.text).toContain("agent-os setup --yes")
      expect(existsSync(home)).toBe(false)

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
})
