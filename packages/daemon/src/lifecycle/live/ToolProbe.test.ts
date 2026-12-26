import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunServices } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import fc from "fast-check"
import { AgentAdapters } from "../../agent/index.ts"
import { ToolProbe } from "../ToolProbe.ts"
import { makeToolProbe, parseVersion, ToolProbeLive } from "./ToolProbeLive.ts"

let dir: string

const script = async (name: string, body: string) => {
  const file = join(dir, name)
  await writeFile(file, `#!/bin/sh\n${body}\n`)
  await chmod(file, 0o755)
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "toolprobe-"))
  await script("fake-git", 'echo "git version 2.43.0"')
  await script("to-stderr", 'echo "tool 1.2.3-beta.1" >&2')
  await script("no-number", 'echo "  "; echo "custom build"')
  await script("fails", 'echo "9.9.9"; exit 3')
  await script("silent", "exit 0")
  // `exec`: the time limit stops the tool itself, not only the shell around it.
  await script("slow", "exec sleep 5")
  await writeFile(join(dir, "not-exec"), "#!/bin/sh\necho 1.0.0\n")
})

afterAll(() => rm(dir, { recursive: true, force: true }))

const find = (name: string) =>
  Effect.runPromise(
    makeToolProbe({ path: dir, versionTimeout: "300 millis" }).pipe(
      Effect.flatMap((probe) => probe.find(name)),
      Effect.provide(BunServices.layer),
    ),
  )

describe("ToolProbeLive", () => {
  test("finds a tool and reads its version", async () => {
    expect(await find("fake-git")).toEqual({
      name: "fake-git",
      path: join(dir, "fake-git"),
      version: "2.43.0",
    })
  })

  test("Apple's git counts only when the command line tools are installed, and never runs without them", async () => {
    await script("tools-are-installed", "exit 0")
    await script("tools-are-missing", "exit 2")
    const findAppleGit = (xcodeSelect: string) =>
      Effect.runPromise(
        makeToolProbe({
          path: dir,
          appleGit: { path: join(dir, "fake-git"), xcodeSelect: join(dir, xcodeSelect) },
        }).pipe(
          Effect.flatMap((probe) => probe.find("fake-git")),
          Effect.provide(BunServices.layer),
        ),
      )
    expect((await findAppleGit("tools-are-installed")).version).toBe("2.43.0")
    expect((await findAppleGit("tools-are-missing")).path).toBeUndefined()
  })

  test("reads the version from stderr", async () => {
    expect((await find("to-stderr")).version).toBe("1.2.3-beta.1")
  })

  test("uses the first non-empty line when it has no version number", async () => {
    expect((await find("no-number")).version).toBe("custom build")
  })

  test("a missing tool has no path and no version", async () => {
    expect(await find("no-such-tool")).toEqual({
      name: "no-such-tool",
      path: undefined,
      version: undefined,
    })
    expect((await find("not-exec")).path).toBeUndefined()
    expect((await find("")).path).toBeUndefined()
  })

  test("a failed, silent or slow --version gives no version but keeps the path", async () => {
    for (const name of ["fails", "silent", "slow"]) {
      const info = await find(name)
      expect(info.path).toBe(join(dir, name))
      expect(info.version).toBeUndefined()
    }
  })

  test("a slow tool is stopped at the time limit", async () => {
    const start = performance.now()
    await find("slow")
    expect(performance.now() - start).toBeLessThan(2000)
  })

  test("the Layer looks in the adapters folder of Agent OS, then the process PATH", async () => {
    const adapters = Layer.succeed(AgentAdapters, {
      commandSearchPath: `${dir}:${process.env.PATH ?? ""}`,
      needsInstall: () => Effect.succeed(false),
      install: () => Effect.void,
    })
    const [installed, onPath] = await Effect.runPromise(
      ToolProbe.use((probe) => Effect.all([probe.find("fake-git"), probe.find("sh")])).pipe(
        Effect.provide(ToolProbeLive.pipe(Layer.provide([BunServices.layer, adapters]))),
      ),
    )
    expect(installed.path).toBe(join(dir, "fake-git"))
    expect(onPath.path).toBeString()
  })
})

describe("parseVersion", () => {
  test("finds a semver in any text", () => {
    fc.assert(
      fc.property(
        fc.nat(999),
        fc.nat(999),
        fc.nat(999),
        fc.stringMatching(/^[a-z ]{0,10}$/),
        (a, b, c, prefix) => parseVersion(`${prefix} ${a}.${b}.${c}\nmore`) === `${a}.${b}.${c}`,
      ),
    )
  })

  test("empty output has no version", () => {
    expect(parseVersion("")).toBeUndefined()
    expect(parseVersion(" \n\t\n")).toBeUndefined()
  })
})
