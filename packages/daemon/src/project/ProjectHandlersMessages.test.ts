import { describe, expect, test } from "bun:test"
import { type ProjectId, ProjectNotFound } from "@agent-os/domain"
import { ProjectRpcs } from "@agent-os/protocol"
import { Effect, Layer } from "effect"
import { RpcTest } from "effect/rpc"
import { ForgeApiError, ForgeConnectionStoreError, ForgeNotConnected } from "../forge/index.ts"
import { GitError, PushRejected } from "../git/index.ts"
import { DaemonEventsPubSub } from "../state/index.ts"
import { AppRunCommands } from "./AppRunCommands.ts"
import { AppRuns } from "./AppRuns.ts"
import { CommandsOfProjects } from "./CommandsOfProjects.ts"
import { DetachedHead, NoCommits, NotAGitRepo, ProjectAlreadyInitialized } from "./Errors.ts"
import { ProjectHandlersLive } from "./ProjectHandlers.ts"
import { type InitError, Projects } from "./Projects.ts"

const id = `prj_01JF${"0".repeat(22)}` as ProjectId

/** The ApiError that `project.init` gives for an init error. */
const apiErrorOf = (error: InitError | ProjectNotFound) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const client = yield* RpcTest.makeClient(ProjectRpcs)
      return yield* Effect.flip(client["project.init"]({ path: "/work/app" }))
    }).pipe(
      Effect.scoped,
      Effect.provide(
        ProjectHandlersLive.pipe(
          Layer.provide(
            Layer.mergeAll(
              DaemonEventsPubSub,
              Layer.mock(CommandsOfProjects)({}),
              Layer.mock(AppRunCommands)({}),
              Layer.mock(AppRuns)({}),
              Layer.succeed(Projects, {
                init: () => Effect.fail(error as InitError),
                get: () => Effect.fail(new ProjectNotFound({ project: id })),
                list: Effect.succeed([]),
                forget: () => Effect.void,
                folderUse: () => Effect.die("unused"),
                getMergedCode: () => Effect.die("unused"),
                setAppearance: () => Effect.void,
              }),
            ),
          ),
        ),
      ),
    ),
  )

// Every error a project handler can give (but ForgeRepoNameTaken, which keeps its fields), and
// the exact text the CLI gets. A git failure shows its stderr; fields with no reason show
// "name value".
describe("project handlers: the message of each error", () => {
  test.each([
    [new NotAGitRepo({ path: "/tmp" }), "path /tmp"],
    [new NoCommits({ path: "/w" }), "path /w"],
    [new DetachedHead({ path: "/w" }), "path /w"],
    [
      new ProjectAlreadyInitialized({ project: "prj_1", projectName: "app", forgeRepo: "o/app" }),
      "project prj_1, projectName app, forgeRepo o/app",
    ],
    [new GitError({ command: "git push", exitCode: 1, stderr: "denied" }), "denied"],
    [new GitError({ command: "git push", exitCode: 1, stderr: "" }), "command git push, stderr "],
    [new PushRejected({ url: "http://x", ref: "main" }), "url http://x, ref main"],
    [new ForgeNotConnected(), "ForgeNotConnected"],
    [new ForgeConnectionStoreError({ reason: "token missing" }), "token missing"],
    [new ForgeApiError({ operation: "getRepo", reason: "HTTP 500", retryable: true }), "HTTP 500"],
    [new ProjectNotFound({ project: id }), `project ${id}`],
  ] as const)("%o", async (error, message) => {
    expect(await apiErrorOf(error)).toMatchObject({ _tag: "ApiError", code: error._tag, message })
  })
})
