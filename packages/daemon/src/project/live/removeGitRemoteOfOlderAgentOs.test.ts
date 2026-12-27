import { expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdtemp, realpath, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ProjectId } from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Effect, Layer } from "effect"
import { GitCli } from "../../git/index.ts"
import { type ListedProject, ProjectRegistry } from "../ProjectRegistry.ts"
import { ProjectsOfOlderAgentOsHaveNoGitRemote } from "./removeGitRemoteOfOlderAgentOs.ts"

const FORGE_URL = "http://forge/agent-os/app.git"

const sh = (cwd: string, ...args: ReadonlyArray<string>) =>
  execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim()

const project = (repo: string): ListedProject => ({
  _tag: "Ok",
  record: {
    id: "prj_1" as ProjectId,
    repo,
    name: "app",
    createdAt: DateTime.makeUnsafe(0),
    forge: {
      provider: "gitea",
      url: "http://forge",
      owner: "agent-os",
      name: "app",
      branch: "main",
      cloneUrl: FORGE_URL,
    },
  },
})

const startDaemonWith = (projects: ReadonlyArray<ListedProject>) =>
  Effect.runPromise(
    Layer.build(
      ProjectsOfOlderAgentOsHaveNoGitRemote.pipe(
        Layer.provide([
          GitCli.pipe(Layer.provide(BunServices.layer)),
          Layer.succeed(ProjectRegistry, {
            save: () => Effect.die("unused"),
            forget: () => Effect.die("unused"),
            setAppearance: () => Effect.die("unused"),
            list: Effect.succeed(projects),
          }),
        ]),
      ),
    ).pipe(Effect.scoped),
  )

test("only our own agent-os remote goes, the repo gets its project ID, and a broken repo stops nothing", async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "agent-os-older-remote-")))
  try {
    const ofOlderVersion = join(dir, "older")
    const ofTheUser = join(dir, "user")
    for (const [repo, url] of [
      [ofOlderVersion, FORGE_URL],
      [ofTheUser, "https://elsewhere/x.git"],
    ] as const) {
      sh(dir, "init", "-q", repo)
      sh(repo, "remote", "add", "agent-os", url)
      sh(repo, "remote", "add", "origin", "https://github.com/me/app.git")
    }
    await startDaemonWith([join(dir, "gone"), ofOlderVersion, ofTheUser].map(project))
    expect(sh(ofOlderVersion, "remote")).toBe("origin")
    expect(sh(ofTheUser, "remote").split("\n")).toEqual(["agent-os", "origin"])
    expect(sh(ofOlderVersion, "for-each-ref", "--format=%(refname)")).toBe(
      "refs/agent-os/projects/prj_1",
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
