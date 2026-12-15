import { ProjectId } from "@agent-os/domain"
import { Effect, FileSystem, Layer, Path, Random, Schema } from "effect"
import { DeviceGuard, Home } from "../../device/index.ts"
import { ProjectStoreError } from "../Errors.ts"
import { type ListedProject, ProjectRecord, ProjectStore } from "../ProjectStore.ts"

const RecordJson = Schema.fromJsonString(ProjectRecord, { space: 2 })
const decode = Schema.decodeUnknownEffect(RecordJson)
const encode = Schema.encodeEffect(RecordJson)
const isProjectId = Schema.is(ProjectId)

const reasonOf = (e: unknown): string =>
  typeof e === "object" && e !== null && "message" in e && typeof e.message === "string"
    ? e.message
    : String(e)

const notFound = (e: { readonly reason: { readonly _tag: string } }) => e.reason._tag === "NotFound"

/**
 * `ProjectStore` on `~/.agent-os/projects/<id>.json`. Nothing in the repo clone.
 * - `save`: `DeviceGuard.allowWrite`, then temp file 0600 and rename: a crash never leaves
 *   half a file.
 * - `delete`: deletes the record file; a missing file is fine.
 * - `list`: one readdir of `projects/`; one read per `<id>.json`. A record whose repo folder is
 *   gone is `Missing`. Other entries are skipped.
 */
export const ProjectStoreLive = Layer.effect(
  ProjectStore,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const guard = yield* DeviceGuard
    const home = yield* Home

    const storeError = (file: string) => (e: unknown) =>
      new ProjectStoreError({ path: file, reason: reasonOf(e) })

    const readRecord = (file: string): Effect.Effect<ProjectRecord, ProjectStoreError> =>
      fs.readFileString(file).pipe(Effect.flatMap(decode), Effect.mapError(storeError(file)))

    return ProjectStore.of({
      save: (record) => {
        const file = home.projectFile(record.id)
        return Effect.gen(function* () {
          const text = yield* encode(record)
          yield* guard.allowWrite(file)
          // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
          yield* fs.makeDirectory(path.dirname(file), { recursive: true, mode: 0o700 })
          const temp = `${file}.tmp-${(yield* Random.nextInt).toString(36)}`
          // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
          yield* fs.writeFileString(temp, `${text}\n`, { flag: "wx", mode: 0o600 })
          // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
          const renamed = fs.rename(temp, file)
          // biome-ignore lint/plugin/fs-write-via-guard: removes our own temp file after a failed rename
          yield* renamed.pipe(Effect.tapError(() => Effect.ignore(fs.remove(temp))))
        }).pipe(Effect.mapError(storeError(file)))
      },

      delete: (id) => {
        const file = home.projectFile(id)
        return Effect.gen(function* () {
          yield* guard.allowWrite(file)
          // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
          const removed = fs.remove(file)
          yield* removed.pipe(
            Effect.catchTag("PlatformError", (e) => (notFound(e) ? Effect.void : Effect.fail(e))),
          )
        }).pipe(Effect.mapError(storeError(file)))
      },

      list: Effect.gen(function* () {
        const names = yield* fs.readDirectory(home.projectsDir).pipe(
          Effect.catchTag("PlatformError", (e) =>
            notFound(e) ? Effect.succeed([] as Array<string>) : Effect.fail(e),
          ),
          Effect.mapError(storeError(home.projectsDir)),
        )
        const ids = names
          .filter((n) => n.endsWith(".json"))
          .map((n) => n.slice(0, -".json".length))
          .filter(isProjectId)
          .sort()
        return yield* Effect.forEach(ids, (id) =>
          Effect.gen(function* () {
            const record = yield* readRecord(home.projectFile(id))
            const there = yield* fs.exists(record.repo).pipe(Effect.orElseSucceed(() => false))
            const listed: ListedProject = { _tag: there ? "Ok" : "Missing", record }
            return listed
          }),
        )
      }),
    })
  }),
)
