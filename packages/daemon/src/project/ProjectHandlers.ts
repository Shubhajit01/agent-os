import type { ProjectId } from "@agent-os/domain"
import {
  type ApiError,
  ForgeRepoNameTaken,
  ProjectRpcs,
  type TaggedFailure,
  toApiError,
} from "@agent-os/protocol"
import { Effect } from "effect"
import { DaemonEvents } from "../state/index.ts"
import { CommandsOfProjects } from "./CommandsOfProjects.ts"
import { ForgeRepoNameTaken as NameTaken } from "./Errors.ts"
import { type Project, Projects } from "./Projects.ts"

/** Project errors name each field, such as "url http://..., ref main". */
const toProjectApiError = (e: TaggedFailure) => toApiError(e, "named")

/** Every init error is `ApiError` with `code` = the tag, except a taken name: the CLI needs its fields. */
const toRpcError = (e: TaggedFailure): ApiError | ForgeRepoNameTaken =>
  e instanceof NameTaken
    ? new ForgeRepoNameTaken({ repo: e.repo, webUrl: e.webUrl, suggested: e.suggested })
    : toProjectApiError(e)

/** `Project` as the API shows it. */
export const toSummary = (p: Project) => ({
  id: p.id,
  name: p.name,
  path: p.path,
  status: p.status,
  ...(p.appearance === undefined ? {} : { appearance: p.appearance }),
  ...(p.forge === undefined
    ? {}
    : {
        forge: {
          provider: p.forge.provider,
          repo: `${p.forge.owner}/${p.forge.name}`,
          branch: p.forge.branch,
          pushed: p.forge.pushedAt !== undefined,
          ...(p.forge.webUrl === undefined ? {} : { webUrl: p.forge.webUrl }),
        },
      }),
})

/**
 * Handlers for `project.init`, `project.folderUse`, `project.list`, `project.forget`, `project.setAppearance`,
 * `project.getMergedCode`, `project.commands` and `project.confirmCommands`. Transport-free: every
 * server Layer shares them. Each change of the list publishes `ProjectListChanged` on `daemon.watch`.
 */
export const ProjectHandlersLive = ProjectRpcs.toLayer(
  Effect.gen(function* () {
    const projects = yield* Projects
    const commandsOfProjects = yield* CommandsOfProjects
    const daemonEvents = yield* DaemonEvents
    const announceProjectListChanged = (project: ProjectId) =>
      daemonEvents.publish({ _tag: "ProjectListChanged", project })
    return {
      "project.init": ({
        path,
        name,
        forgeRepo,
        appearance,
        makeRepositoryAndFirstCommitIfMissing,
      }) =>
        projects
          .init({ path, name, forgeRepo, appearance, makeRepositoryAndFirstCommitIfMissing })
          .pipe(
            Effect.tap((made) => announceProjectListChanged(made.id)),
            Effect.map(toSummary),
            Effect.mapError((e) => toRpcError(e)),
          ),
      "project.folderUse": ({ path }) =>
        projects.folderUse(path).pipe(Effect.mapError(toProjectApiError)),
      "project.list": () =>
        projects.list.pipe(
          Effect.map((all) => all.map(toSummary)),
          Effect.mapError(toProjectApiError),
        ),
      "project.forget": ({ id }) =>
        projects.forget(id).pipe(
          Effect.tap(() => announceProjectListChanged(id)),
          Effect.mapError(toProjectApiError),
        ),
      "project.setAppearance": ({ project, appearance }) =>
        projects.setAppearance(project, appearance).pipe(
          Effect.tap(() => announceProjectListChanged(project)),
          Effect.mapError(toProjectApiError),
        ),
      "project.getMergedCode": ({ project }) =>
        projects.getMergedCode(project).pipe(Effect.mapError(toProjectApiError)),
      "project.commands": ({ project }) =>
        commandsOfProjects.stateOf(project).pipe(Effect.mapError(toProjectApiError)),
      "project.confirmCommands": ({ project, commands }) =>
        commandsOfProjects.confirm(project, commands).pipe(Effect.mapError(toProjectApiError)),
    }
  }),
)
