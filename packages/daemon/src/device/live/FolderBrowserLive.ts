import type { FolderListing } from "@agent-os/domain"
import { Effect, FileSystem, Layer, Path } from "effect"
import { FolderBrowser, FolderNotReadable } from "../FolderBrowser.ts"
import { Home } from "../Home.ts"

/**
 * `FolderBrowser` on the Effect `FileSystem`. It only reads folder names and checks for a `.git`
 * entry (in the folders and in the folders above); it never opens a file. A folder it cannot read (no permission, gone) is left out.
 */
export const FolderBrowserLive = Layer.effect(
  FolderBrowser,
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const { userHome } = yield* Home

    const absolutePathOf = (requested: string) =>
      Effect.gen(function* () {
        if (path.isAbsolute(requested)) return path.resolve(requested)
        if (userHome === undefined) return yield* new FolderNotReadable({ path: requested })
        const fromHome = requested.replace(/^~(?:\/|$)/, "")
        return path.resolve(userHome, fromHome)
      })

    const isFolder = (folder: string) =>
      fileSystem.stat(folder).pipe(
        Effect.map((info) => info.type === "Directory"),
        Effect.orElseSucceed(() => false),
      )

    const isGitRepo = (folder: string) =>
      fileSystem.exists(path.join(folder, ".git")).pipe(Effect.orElseSucceed(() => false))

    const nearestRepositoryAbove = (folder: string): Effect.Effect<string | undefined> =>
      Effect.gen(function* () {
        const parent = path.dirname(folder)
        if (parent === folder) return undefined
        if (yield* isGitRepo(parent)) return parent
        return yield* nearestRepositoryAbove(parent)
      })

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
          const insideRepository = yield* nearestRepositoryAbove(folder)
          const listing: FolderListing = {
            path: folder,
            isGitRepo: yield* isGitRepo(folder),
            ...(insideRepository === undefined ? {} : { insideRepository }),
            ...(parent === folder ? {} : { parent }),
            folders,
          }
          return listing
        }).pipe(Effect.mapError(() => new FolderNotReadable({ path: requested }))),
    })
  }),
)
