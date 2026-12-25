import type { FolderListing } from "@agent-os/domain"
import { Config, Effect, FileSystem, Layer, Option, Path } from "effect"
import { FolderBrowser, FolderNotReadable } from "../FolderBrowser.ts"

/**
 * `FolderBrowser` on the Effect `FileSystem`. It only reads folder names and checks for a `.git`
 * entry; it never opens a file. A folder it cannot read (no permission, gone) is left out.
 */
export const FolderBrowserLive = Layer.effect(
  FolderBrowser,
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    // biome-ignore lint/plugin/no-real-home: the repo picker starts at the user's home folder; read-only
    const userHome = yield* Config.String("HOME").pipe(Config.option)

    const absolutePathOf = (requested: string) =>
      Effect.gen(function* () {
        if (path.isAbsolute(requested)) return path.resolve(requested)
        if (Option.isNone(userHome)) return yield* new FolderNotReadable({ path: requested })
        const fromHome = requested.replace(/^~(?:\/|$)/, "")
        return path.resolve(userHome.value, fromHome)
      })

    const isFolder = (folder: string) =>
      fileSystem.stat(folder).pipe(
        Effect.map((info) => info.type === "Directory"),
        Effect.orElseSucceed(() => false),
      )

    const isGitRepo = (folder: string) =>
      fileSystem.exists(path.join(folder, ".git")).pipe(Effect.orElseSucceed(() => false))

    const visibleFolderNamesIn = (folder: string) =>
      Effect.gen(function* () {
        const names = yield* fileSystem.readDirectory(folder)
        const visibleNames = names.filter((name) => !name.startsWith("."))
        const folderNames = yield* Effect.filter(visibleNames, (name) =>
          isFolder(path.join(folder, name)),
        )
        return folderNames.sort((a, b) => a.localeCompare(b))
      })

    return FolderBrowser.of({
      listFolders: (requested) =>
        Effect.gen(function* () {
          const folder = yield* absolutePathOf(requested)
          const names = yield* visibleFolderNamesIn(folder)
          const folders = yield* Effect.forEach(names, (name) =>
            Effect.map(isGitRepo(path.join(folder, name)), (gitRepo) => ({
              name,
              path: path.join(folder, name),
              isGitRepo: gitRepo,
            })),
          )
          const parent = path.dirname(folder)
          const listing: FolderListing =
            parent === folder ? { path: folder, folders } : { path: folder, parent, folders }
          return listing
        }).pipe(Effect.mapError(() => new FolderNotReadable({ path: requested }))),
    })
  }),
)
