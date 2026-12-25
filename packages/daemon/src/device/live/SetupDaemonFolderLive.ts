// biome-ignore-all lint/plugin/fs-write-via-guard: the setup daemon's private temp folder comes before the home folder and its guard (D7); it is outside the user's home
import { Config, Effect, FileSystem, Layer, Option, Path } from "effect"
import { SetupDaemonFolder, SetupDaemonFolderNotPrivate } from "../SetupDaemonFolder.ts"

const PRIVATE_FOLDER_MODE = 0o700

/** This OS user's id. Effect has no API for it. */
const thisUserId = (): number | undefined => {
  // biome-ignore lint/style/noRestrictedGlobals: Effect has no API for the user id; the setup folder's name and owner check need it
  const getUserId = process.getuid
  return typeof getUserId === "function" ? getUserId() : undefined
}

/**
 * `SetupDaemonFolder` at `<TMPDIR or /tmp>/agent-os-setup-<uid>`. `prepare` makes it with mode
 * 0700, or checks that the folder there is a real folder of this user with mode 0700.
 */
export const SetupDaemonFolderLive = Layer.effect(
  SetupDaemonFolder,
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const tempFolder = yield* Config.String("TMPDIR").pipe(Config.withDefault("/tmp"))
    const userId = thisUserId()
    const folder = path.join(path.resolve(tempFolder), `agent-os-setup-${userId ?? "user"}`)
    const notPrivate = () => new SetupDaemonFolderNotPrivate({ path: folder })

    const isLink = fileSystem.readLink(folder).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    )

    const checkFolderIsPrivate = Effect.gen(function* () {
      if (yield* isLink) return yield* notPrivate()
      const info = yield* fileSystem.stat(folder).pipe(Effect.mapError(notPrivate))
      const ownerIsThisUser = userId === undefined || Option.getOrUndefined(info.uid) === userId
      const modeIsPrivate = (info.mode & 0o777) === PRIVATE_FOLDER_MODE
      if (info.type !== "Directory" || !ownerIsThisUser || !modeIsPrivate) {
        return yield* notPrivate()
      }
    })

    const makeFolderWhenMissing = Effect.gen(function* () {
      if (yield* fileSystem.exists(folder)) return
      yield* fileSystem.makeDirectory(folder, { mode: PRIVATE_FOLDER_MODE })
      yield* fileSystem.chmod(folder, PRIVATE_FOLDER_MODE)
    }).pipe(Effect.mapError(notPrivate))

    return SetupDaemonFolder.of({
      path: folder,
      prepare: Effect.andThen(makeFolderWhenMissing, checkFolderIsPrivate),
    })
  }),
)
