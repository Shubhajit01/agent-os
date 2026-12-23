import { Database } from "bun:sqlite"
import { afterAll, beforeAll, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

/** For the CLI build and for each journey. Bun's default of 5 s is too short on a busy machine. */
const TIME_LIMIT_MS = 30_000

/**
 * Speed: Bun loads the CLI from source in about 0.5 s, and a journey runs the CLI many times.
 * So each test file compiles the CLI once, with bytecode (as `bun build --compile` does for a
 * release), in about 1 s; a run then starts in about 0.1 s. The journeys of a file run at the
 * same time, each in its own temp folder with its own home and daemon. The CLI journeys are in
 * several files, so that CI can run the files in parallel jobs.
 */
export const compiledCli = () => {
  let build = ""
  /** The compiled `agent-os` program. */
  let main = ""
  beforeAll(async () => {
    build = await mkdtemp(join(tmpdir(), "agent-os-cli-build-"))
    const out = await Bun.build({
      entrypoints: [join(import.meta.dir, "..", "main.ts")],
      target: "bun",
      format: "esm",
      bytecode: true,
      compile: { outfile: join(build, "agent-os") },
    })
    if (!out.success) throw new AggregateError(out.logs, "Cannot build the CLI")
    main = join(build, "agent-os")
  }, TIME_LIMIT_MS)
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

  /** A CLI journey that runs at the same time as the others. It stops its daemon at the end. */
  const journey = (
    name: string,
    body: (s: Awaited<ReturnType<typeof sandbox>>) => Promise<void>,
    timeout = TIME_LIMIT_MS,
  ) =>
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

  return { journey }
}

/** The fake ACP adapter of the daemon tests. */
export const FAKE_ACP_AGENT = join(
  import.meta.dir,
  "../../../../packages/daemon/src/agent/live/fixtures/fake-acp-agent.ts",
)
