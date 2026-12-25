import {
  type ApiError,
  ForgeRepoNameTaken,
  ProjectRpcs,
  type TaggedFailure,
  toApiError,
} from "@agent-os/protocol"
import { Effect } from "effect"
import { ForgeRepoNameTaken as NameTaken } from "./Errors.ts"
import { type Project, Projects } from "./Projects.ts"

/** Project errors name each field, such as "remote agent-os, url ...". */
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
 * Handlers for `project.init`, `project.list`, `project.forget` and `project.setAppearance`. Transport-free: every
 * server Layer shares them.
 */
export const ProjectHandlersLive = ProjectRpcs.toLayer(
  Effect.gen(function* () {
    const projects = yield* Projects
    return {
      "project.init": ({ path, name, forgeRepo }) =>
        projects.init({ path, name, forgeRepo }).pipe(
          Effect.map(toSummary),
          Effect.mapError((e) => toRpcError(e)),
        ),
      "project.list": () =>
        projects.list.pipe(
          Effect.map((all) => all.map(toSummary)),
          Effect.mapError(toProjectApiError),
        ),
      "project.forget": ({ id }) => projects.forget(id).pipe(Effect.mapError(toProjectApiError)),
      "project.setAppearance": ({ project, appearance }) =>
        projects.setAppearance(project, appearance).pipe(Effect.mapError(toProjectApiError)),
    }
  }),
)
