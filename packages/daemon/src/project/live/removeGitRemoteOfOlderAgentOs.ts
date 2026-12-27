import { Effect, Layer, Option } from "effect"
import { Git } from "../../git/index.ts"
import { type ProjectRecord, ProjectRegistry } from "../ProjectRegistry.ts"

/** Before 2026-12-28, `agent-os init` added this git remote to the user's repo. */
const REMOTE_OF_OLDER_AGENT_OS = "agent-os"

/** A remote with the same name that the user made, with another URL, stays. */
export const removeGitRemoteOfOlderAgentOs = (
  git: Git["Service"],
  { repo, forge }: ProjectRecord,
) =>
  Effect.gen(function* () {
    const url = yield* git.remoteUrl(repo, REMOTE_OF_OLDER_AGENT_OS)
    if (Option.isSome(url) && url.value === forge.cloneUrl) {
      yield* git.removeRemote(repo, REMOTE_OF_OLDER_AGENT_OS)
    }
  })

/**
 * At each daemon start, for the projects of an older Agent OS: the repo gets its project ID, then
 * the remote goes. It ends before the scheduler starts, so no task fetches at the same time.
 * A repo where git fails gets a line in the log, and the next start tries again.
 */
export const ProjectsOfOlderAgentOsHaveNoGitRemote = Layer.effectDiscard(
  Effect.gen(function* () {
    const git = yield* Git
    const projects = yield* (yield* ProjectRegistry).list
    for (const { _tag, record } of projects) {
      if (_tag === "Missing") continue
      yield* git.saveProjectId(record.repo, record.id).pipe(
        Effect.andThen(removeGitRemoteOfOlderAgentOs(git, record)),
        Effect.catch((error) =>
          Effect.logWarning(`Could not remove the git remote agent-os in ${record.repo}`, error),
        ),
      )
    }
  }).pipe(
    Effect.catch((error) => Effect.logWarning("Could not read the projects to clean", error)),
  ),
)
