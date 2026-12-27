import { afterAll, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunServices } from "@effect/platform-bun"
import { Effect, Layer, Option } from "effect"
import { DeviceGuard, GuardError, Home } from "../../device/index.ts"
import {
  ForgeConnectionStore,
  LocalForge,
  LocalForgeError,
  type SavedConnection,
} from "../../forge/index.ts"
import { Git, GitError } from "../../git/index.ts"
import { type ListedProject, ProjectRegistry } from "../../project/index.ts"
import { Uninstaller } from "../Uninstaller.ts"
import { UninstallerLive } from "./UninstallerLive.ts"

const FORGE_URL = "http://forge/app.git"
const ROOT = mkdtempSync(join(tmpdir(), "agent-os-uninstall-"))
mkdirSync(join(ROOT, "forge"))
afterAll(() => rmSync(ROOT, { recursive: true, force: true }))

/** Runs one uninstall on fakes; gives the report and every call, in order. */
const uninstallOnFakes = async (options: {
  readonly removeForgeData: boolean
  readonly forgeMode?: "managed" | "external"
  readonly brokenRepo?: string
  readonly forgeRemoveFails?: boolean
  readonly homeNotRemovable?: boolean
}) => {
  const calls: Array<string> = []
  const projects = ["/work/app", "/work/lib"].map(
    (repo) => ({ record: { repo, forge: { cloneUrl: FORGE_URL } } }) as unknown as ListedProject,
  )
  const saved =
    options.forgeMode === undefined
      ? Option.none()
      : Option.some({ connection: { mode: options.forgeMode } } as unknown as SavedConnection)
  const layer = UninstallerLive.pipe(
    Layer.provide([
      Layer.succeed(ProjectRegistry, {
        save: () => Effect.die("unused"),
        forget: () => Effect.die("unused"),
        setAppearance: () => Effect.die("unused"),
        list: Effect.succeed(projects),
      }),
      Layer.succeed(Git, {
        remoteUrl: (repo: string) =>
          Effect.succeedSome(
            repo === "/work/app" ? FORGE_URL : "https://elsewhere/of-the-user.git",
          ),
        removeRemote: (repo: string, name: string) =>
          Effect.sync(() => void calls.push(`removeRemote ${repo} ${name}`)),
        deleteRefsOfAgentOs: (repo: string) =>
          repo === options.brokenRepo
            ? Effect.fail(new GitError({ command: "git update-ref", exitCode: 1, stderr: "x" }))
            : Effect.sync(() => void calls.push(`deleteRefsOfAgentOs ${repo}`)),
        pruneWorktrees: (repo: string) =>
          Effect.sync(() => void calls.push(`pruneWorktrees ${repo}`)),
      } as unknown as Git["Service"]),
      Layer.succeed(ForgeConnectionStore, {
        get: Effect.succeed(saved),
        save: () => Effect.die("unused"),
        remove: Effect.sync(() => void calls.push("remove forge token")),
      }),
      Layer.succeed(LocalForge, {
        state: Effect.die("unused"),
        start: Effect.die("unused"),
        issueToken: Effect.die("unused"),
        stop: Effect.die("unused"),
        remove: options.forgeRemoveFails
          ? Effect.fail(new LocalForgeError({ step: "remove", reason: "still running" }))
          : Effect.sync(() => void calls.push("remove local forge")),
      }),
      Layer.succeed(DeviceGuard, {
        state: Effect.succeed("ready" as const),
        setup: () => Effect.die("unused"),
        ensureReady: Effect.void,
        removeHome: (keep) =>
          options.homeNotRemovable
            ? Effect.fail(new GuardError({ reason: "EACCES: permission denied" }))
            : Effect.sync(() => void calls.push(`removeHome [${keep.join(",")}]`)),
        allowWrite: () => Effect.void,
      }),
      Layer.succeed(Home, {
        root: ROOT,
        socketPath: `${ROOT}/daemon.sock`,
        pidPath: `${ROOT}/daemon.pid`,
        logPath: `${ROOT}/daemon.log`,
      }),
      BunServices.layer,
    ]),
  )
  const report = await Effect.runPromise(
    Effect.flatMap(Uninstaller, (u) =>
      u.uninstall({ removeForgeData: options.removeForgeData }),
    ).pipe(Effect.provide(layer)),
  )
  return { report, calls }
}

describe("UninstallerLive", () => {
  test("managed forge: git refs, the remote of an older version (not one of the user), token, local forge, then home without the forge data", async () => {
    const { report, calls } = await uninstallOnFakes({
      removeForgeData: false,
      forgeMode: "managed",
    })
    expect(calls).toEqual([
      "removeRemote /work/app agent-os",
      "deleteRefsOfAgentOs /work/app",
      "deleteRefsOfAgentOs /work/lib",
      "remove forge token",
      "remove local forge",
      "removeHome [forge]",
      "pruneWorktrees /work/app",
      "pruneWorktrees /work/lib",
    ])
    expect(report).toEqual({
      cleanedRepos: ["/work/app", "/work/lib"],
      problems: [],
      forgeDataKeptIn: `${ROOT}/forge`,
    })
  })

  test("removeForgeData: home goes whole", async () => {
    const { calls } = await uninstallOnFakes({ removeForgeData: true, forgeMode: "managed" })
    expect(calls).toContain("removeHome []")
  })

  test("no saved forge: no token and no local forge to remove", async () => {
    const { report, calls } = await uninstallOnFakes({ removeForgeData: false })
    expect(calls).not.toContain("remove forge token")
    expect(calls).not.toContain("remove local forge")
    expect(report.problems).toEqual([])
  })

  test("an external forge has no local forge to remove", async () => {
    const { calls } = await uninstallOnFakes({ removeForgeData: false, forgeMode: "external" })
    expect(calls).not.toContain("remove local forge")
  })

  test("a failed step is a problem in words, and the next steps still run", async () => {
    const { report, calls } = await uninstallOnFakes({
      removeForgeData: false,
      forgeMode: "managed",
      brokenRepo: "/work/app",
      forgeRemoveFails: true,
    })
    expect(report.cleanedRepos).toEqual(["/work/lib"])
    expect(report.problems).toHaveLength(2)
    expect(report.problems[0]).toContain(
      "/work/app: delete the git refs under refs/agent-os/ by hand",
    )
    expect(report.problems[1]).toContain("stop and remove the local Gitea binary by hand")
    expect(calls).toContain("removeHome [forge]")
  })

  test("a home folder that cannot be removed in full is a problem, and the prune still runs", async () => {
    const { report, calls } = await uninstallOnFakes({
      removeForgeData: true,
      forgeMode: "managed",
      homeNotRemovable: true,
    })
    expect(report.problems).toHaveLength(1)
    expect(report.problems[0]).toContain("delete what is left of")
    expect(report.problems[0]).toContain("EACCES")
    expect(calls.at(-1)).toBe("pruneWorktrees /work/lib")
  })
})
