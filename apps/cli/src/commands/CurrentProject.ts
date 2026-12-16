import { DaemonClient } from "@agent-os/daemon"
import { Effect, FileSystem, Path } from "effect"
import { userError } from "../output/Explain.ts"

/**
 * The project of the working folder: from `project.list`, the one whose repo holds this
 * folder (docs/slice5-requirements.md, decision 4). None: a user error with the next step.
 */
export const currentProject = Effect.gen(function* () {
  const path = yield* Path.Path
  const here = yield* (yield* FileSystem.FileSystem).realPath(path.resolve("."))
  const holds = (repo: string) => here === repo || here.startsWith(`${repo}${path.sep}`)
  const found = (yield* (yield* DaemonClient).projectList).find((p) => holds(p.path))
  if (found === undefined) {
    return yield* userError("This folder is not in a project. Run: agent-os init")
  }
  return found.id
})
