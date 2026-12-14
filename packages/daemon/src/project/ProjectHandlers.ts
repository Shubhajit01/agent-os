import { ApiError, ForgeRepoNameTaken, ProjectRpcs } from "@agent-os/protocol"
import { Effect } from "effect"
import { ForgeRepoNameTaken as NameTaken } from "./Errors.ts"
import { type Project, Projects } from "./Projects.ts"

/** A daemon error with a tag and a message for the user. */
type DaemonError = { readonly _tag: string; readonly message: string }

/** The fields of an error in words, when it has no message of its own. Never a secret. */
const describe = (e: DaemonError): string => {
  if (e.message) return e.message
  const fields = e as unknown as Record<string, unknown>
  if (typeof fields.reason === "string") return fields.reason
  if (typeof fields.stderr === "string" && fields.stderr !== "") return fields.stderr
  const values = Object.entries(fields)
    .filter(([k, v]) => k !== "_tag" && typeof v === "string")
    .map(([k, v]) => `${k} ${v}`)
  return values.length > 0 ? values.join(", ") : e._tag
}

/** Every init error is `ApiError` with `code` = the tag, except a taken name: the CLI needs its fields. */
const toRpcError = (e: DaemonError): ApiError | ForgeRepoNameTaken =>
  e instanceof NameTaken
    ? new ForgeRepoNameTaken({ repo: e.repo, webUrl: e.webUrl, suggested: e.suggested })
    : new ApiError({ code: e._tag, message: describe(e) })

const toApiError = (e: DaemonError) => new ApiError({ code: e._tag, message: describe(e) })

/** `Project` as the API shows it. */
export const toSummary = (p: Project) => ({
  id: p.id,
  name: p.name,
  path: p.path,
  status: p.status,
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
 * Handlers for `project.init`, `project.list` and `project.forget`. Transport-free: every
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
          Effect.mapError(toApiError),
        ),
      "project.forget": ({ id }) => projects.forget(id).pipe(Effect.mapError(toApiError)),
    }
  }),
)
