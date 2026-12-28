import { describe, expect, test } from "bun:test"
import { type DaemonEvent, ProjectCommand, type ProjectId, ProjectNotFound } from "@agent-os/domain"
import { ProjectRpcs } from "@agent-os/protocol"
import { DateTime, Effect, Layer, Stream } from "effect"
import { type RpcClient, RpcTest } from "effect/rpc"
import { DaemonEvents, StateError } from "../state/index.ts"
import { AppRunCommands } from "./AppRunCommands.ts"
import { AppRuns } from "./AppRuns.ts"
import { CommandsOfProjects } from "./CommandsOfProjects.ts"
import { ForgeRepoNameTaken, NotAGitRepo } from "./Errors.ts"
import { ProjectHandlersLive } from "./ProjectHandlers.ts"
import { type Project, Projects } from "./Projects.ts"

const id = `prj_01JF${"0".repeat(22)}` as ProjectId

const project: Project = {
  id,
  name: "app",
  path: "/work/app",
  status: "ok",
  forge: {
    provider: "gitea",
    url: "http://forge",
    owner: "agent-os",
    name: "app",
    branch: "main",
    webUrl: "http://forge/agent-os/app",
    pushedAt: DateTime.makeUnsafe("2026-12-14T00:00:00Z"),
  },
}

const fake = (
  init: Projects["Service"]["init"],
  forget: Projects["Service"]["forget"] = () => Effect.void,
) =>
  Layer.succeed(Projects, {
    init,
    get: () => Effect.succeed(project),
    list: Effect.succeed([project, { ...project, status: "missing" as const, forge: undefined }]),
    forget,
    folderUse: () => Effect.die("unused"),
    getMergedCode: () => Effect.die("unused"),
    setAppearance: () => Effect.void,
  })

const commandsOfProjects = Layer.succeed(CommandsOfProjects, {
  stateOf: () => Effect.succeed({ _tag: "WaitingForUserToConfirm", found: { checks: [] } }),
  confirm: (unknown) => Effect.fail(new ProjectNotFound({ project: unknown })),
  confirmedCommandsOf: () => Effect.die("unused"),
})

const appRunServices = Layer.mergeAll(Layer.mock(AppRunCommands, {}), Layer.mock(AppRuns, {}))

const eventsPublishedInto = (published: Array<DaemonEvent>) =>
  Layer.succeed(DaemonEvents, {
    publish: (event) => Effect.sync(() => published.push(event)),
    subscribe: Stream.empty,
  })

const withClient = <A, E>(
  layer: Layer.Layer<Projects>,
  f: (client: RpcClient.FromGroup<typeof ProjectRpcs>) => Effect.Effect<A, E>,
  published: Array<DaemonEvent> = [],
  appRuns: Layer.Layer<AppRunCommands | AppRuns> = appRunServices,
) =>
  Effect.runPromise(
    Effect.gen(function* () {
      return yield* f(yield* RpcTest.makeClient(ProjectRpcs))
    }).pipe(
      Effect.scoped,
      Effect.provide(
        ProjectHandlersLive.pipe(
          Layer.provide(
            Layer.mergeAll(layer, commandsOfProjects, appRuns, eventsPublishedInto(published)),
          ),
        ),
      ),
    ),
  )

describe("ProjectHandlersLive", () => {
  test("init, forget and setAppearance each publish ProjectListChanged; list publishes nothing", async () => {
    const published: Array<DaemonEvent> = []
    await withClient(
      fake(() => Effect.succeed(project)),
      (c) =>
        Effect.all([
          c["project.init"]({ path: "/work/app" }),
          c["project.list"](),
          c["project.setAppearance"]({ project: id, appearance: { icon: "shop", color: "blue" } }),
          c["project.forget"]({ id }),
        ]),
      published,
    )
    expect(published).toEqual([
      { _tag: "ProjectListChanged", project: id },
      { _tag: "ProjectListChanged", project: id },
      { _tag: "ProjectListChanged", project: id },
    ])
  })

  test("commands gives the state; confirmCommands of an unknown project is ApiError ProjectNotFound", async () => {
    const [state, error] = await withClient(
      fake(() => Effect.succeed(project)),
      (c) =>
        Effect.all([
          c["project.commands"]({ project: id }),
          Effect.flip(c["project.confirmCommands"]({ project: id, commands: { checks: [] } })),
        ]),
    )
    expect(state).toEqual({ _tag: "WaitingForUserToConfirm", found: { checks: [] } })
    expect(error).toMatchObject({ _tag: "ApiError", code: "ProjectNotFound" })
  })

  test("init and list give ProjectSummary", async () => {
    const [made, list] = await withClient(
      fake(() => Effect.succeed(project)),
      (c) => Effect.all([c["project.init"]({ path: "/work/app" }), c["project.list"]()]),
    )
    expect(made).toEqual({
      id,
      name: "app",
      path: "/work/app",
      status: "ok",
      forge: {
        provider: "gitea",
        repo: "agent-os/app",
        branch: "main",
        pushed: true,
        webUrl: "http://forge/agent-os/app",
      },
    })
    expect(list[1]).toEqual({ id, name: "app", path: "/work/app", status: "missing" })
  })

  test("a taken name keeps its fields; other errors are ApiError with code = tag", async () => {
    const taken = await withClient(
      fake(() =>
        Effect.fail(
          new ForgeRepoNameTaken({ repo: "agent-os/app", webUrl: "http://w", suggested: "app-2" }),
        ),
      ),
      (c) => Effect.flip(c["project.init"]({ path: "/work/app" })),
    )
    expect(taken).toMatchObject({ _tag: "ForgeRepoNameTaken", suggested: "app-2" })
    const other = await withClient(
      fake(() => Effect.fail(new NotAGitRepo({ path: "/tmp" }))),
      (c) => Effect.flip(c["project.init"]({ path: "/tmp" })),
    )
    expect(other).toMatchObject({ _tag: "ApiError", code: "NotAGitRepo", message: "path /tmp" })
  })

  test("forget: a database failure is ApiError StateError with the reason", async () => {
    const error = await withClient(
      fake(
        () => Effect.succeed(project),
        () => Effect.fail(new StateError({ reason: "database is locked" })),
      ),
      (c) => Effect.flip(c["project.forget"]({ id })),
    )
    expect(error).toMatchObject({
      _tag: "ApiError",
      code: "StateError",
      message: "database is locked",
    })
  })

  test("saving and clearing the run command each tell the open tabs", async () => {
    const published: Array<DaemonEvent> = []
    const appRuns = Layer.mergeAll(
      Layer.mock(AppRunCommands, {
        confirm: () => Effect.void,
        forgetConfirmed: () => Effect.void,
      }),
      Layer.mock(AppRuns, { statusOf: () => Effect.succeed({ _tag: "NotRunning" }) }),
    )
    await withClient(
      fake(() => Effect.succeed(project)),
      (c) =>
        Effect.all([
          c["project.confirmAppRunCommand"]({
            project: id,
            command: ProjectCommand.make("make dev"),
          }),
          c["project.forgetAppRunCommand"]({ project: id }),
        ]),
      published,
      appRuns,
    )
    expect(published.map((event) => event._tag)).toEqual(["AppRunChanged", "AppRunChanged"])
  })
})
