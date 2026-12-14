import { ProjectId } from "@agent-os/domain"
import { Effect, FileSystem, Layer, Option, Path, Random, Schema } from "effect"
import { DeviceGuard, Home, PROJECT_DIR } from "../../device/index.ts"
import { ProjectStoreError } from "../Errors.ts"
import { type ListedProject, PROJECT_FILE, ProjectRecord, ProjectStore } from "../ProjectStore.ts"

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
 * `ProjectStore` on `<repo>/.agent-os/project.json` and the links in `~/.agent-os/projects/`.
 * - `readFromRepo`: reads the file in the repo. A missing file is `None`.
 * - `save`: writes through the link `~/.agent-os/projects/<id>/project.json`, after
 *   `DeviceGuard.allowWrite` (the guard follows the link into the repo's `.agent-os/`).
 *   Temp file 0600, then rename: a crash never leaves half a file.
 * - `list`: one readdir of `projects/`; per link, the record through the link. A link whose
 *   target is gone is `Missing`. Entries that are not a project ID are skipped.
 */
export const ProjectStoreLive = Layer.effect(
  ProjectStore,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const guard = yield* DeviceGuard
    const home = yield* Home

    const readRecord = (
      file: string,
    ): Effect.Effect<Option.Option<ProjectRecord>, ProjectStoreError> =>
      Effect.gen(function* () {
        const text = yield* fs.readFileString(file).pipe(
          Effect.map(Option.some),
          Effect.catchTag("PlatformError", (e) =>
            notFound(e) ? Effect.succeed(Option.none<string>()) : Effect.fail(e),
          ),
        )
        if (Option.isNone(text)) return Option.none()
        return Option.some(yield* decode(text.value))
      }).pipe(Effect.mapError((e) => new ProjectStoreError({ path: file, reason: reasonOf(e) })))

    return ProjectStore.of({
      readFromRepo: (repo) => readRecord(path.join(repo, PROJECT_DIR, PROJECT_FILE)),

      save: (record) => {
        const file = path.join(home.projectDir(record.id), PROJECT_FILE)
        return Effect.gen(function* () {
          const text = yield* encode(record)
          yield* guard.allowWrite(file)
          const temp = `${file}.tmp-${(yield* Random.nextInt).toString(36)}`
          // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
          yield* fs.writeFileString(temp, `${text}\n`, { flag: "wx", mode: 0o600 })
          // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
          const renamed = fs.rename(temp, file)
          // biome-ignore lint/plugin/fs-write-via-guard: removes our own temp file after a failed rename
          yield* renamed.pipe(Effect.tapError(() => Effect.ignore(fs.remove(temp))))
        }).pipe(Effect.mapError((e) => new ProjectStoreError({ path: file, reason: reasonOf(e) })))
      },

      list: Effect.gen(function* () {
        const names = yield* fs.readDirectory(home.projectsDir).pipe(
          Effect.catchTag("PlatformError", (e) =>
            notFound(e) ? Effect.succeed([] as Array<string>) : Effect.fail(e),
          ),
          Effect.mapError(
            (e) => new ProjectStoreError({ path: home.projectsDir, reason: reasonOf(e) }),
          ),
        )
        const ids = names.filter(isProjectId).sort()
        return yield* Effect.forEach(ids, (id) =>
          Effect.gen(function* () {
            const link = home.projectDir(id)
            const target = yield* fs
              .readLink(link)
              .pipe(
                Effect.mapError((e) => new ProjectStoreError({ path: link, reason: reasonOf(e) })),
              )
            const dir = path.resolve(home.projectsDir, target)
            const record = yield* readRecord(path.join(link, PROJECT_FILE))
            const listed: ListedProject = Option.isSome(record)
              ? { _tag: "Ok", repo: path.dirname(dir), record: record.value }
              : { _tag: "Missing", id, target: dir }
            return listed
          }),
        )
      }),
    })
  }),
)
