import { FOLDER_PAGE_SIZE, type FolderListing } from "@agent-os/domain"
import { Effect, FileSystem, Layer, Path } from "effect"
import { FolderBrowser, FolderNotReadable } from "../FolderBrowser.ts"
import { Home } from "../Home.ts"

const NAMES_LOOKED_AT_ONCE = 32
const byName = new Intl.Collator().compare

/**
 * `FolderBrowser` on the Effect `FileSystem`. It only reads folder names and checks for a `.git`
 * entry; it never opens a file. A folder it cannot read (no permission, gone) is left out.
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

    const visibleNamesAfter = (folder: string, after: string | undefined) =>
      Effect.map(fileSystem.readDirectory(folder), (names) =>
        names
          .filter((name) => !name.startsWith("."))
          .filter((name) => after === undefined || byName(name, after) > 0)
          .sort(byName),
      )

    const entryOf = (folder: string, name: string) =>
      Effect.map(isGitRepo(path.join(folder, name)), (gitRepo) => ({
        name,
        path: path.join(folder, name),
        isGitRepo: gitRepo,
      }))

    /** One page of folders among `names`, looked at in chunks, so it stops soon after the page is full. */
    const pageOfFoldersAmong = (folder: string, names: ReadonlyArray<string>) =>
      Effect.gen(function* () {
        const folderNames: Array<string> = []
        let looked = 0
        while (folderNames.length < FOLDER_PAGE_SIZE && looked < names.length) {
          const chunk = names.slice(looked, looked + NAMES_LOOKED_AT_ONCE)
          looked += chunk.length
          const chunkFolders = yield* Effect.filter(
            chunk,
            (name) => isFolder(path.join(folder, name)),
            { concurrency: NAMES_LOOKED_AT_ONCE },
          )
          folderNames.push(...chunkFolders)
        }
        const pageNames = folderNames.slice(0, FOLDER_PAGE_SIZE)
        const moreFollow = folderNames.length > FOLDER_PAGE_SIZE || looked < names.length
        const lastName = pageNames.at(-1)
        return {
          pageNames,
          nextPageAfter: moreFollow && lastName !== undefined ? lastName : undefined,
        }
      })

    return FolderBrowser.of({
      listFolders: (requested, after) =>
        Effect.gen(function* () {
          const folder = yield* absolutePathOf(requested)
          const names = yield* visibleNamesAfter(folder, after)
          const { pageNames, nextPageAfter } = yield* pageOfFoldersAmong(folder, names)
          const folders = yield* Effect.forEach(pageNames, (name) => entryOf(folder, name), {
            concurrency: NAMES_LOOKED_AT_ONCE,
          })
          const parent = path.dirname(folder)
          const listing: FolderListing = {
            path: folder,
            ...(parent === folder ? {} : { parent }),
            folders,
            ...(nextPageAfter === undefined ? {} : { nextPageAfter }),
          }
          return listing
        }).pipe(Effect.mapError(() => new FolderNotReadable({ path: requested }))),
    })
  }),
)
