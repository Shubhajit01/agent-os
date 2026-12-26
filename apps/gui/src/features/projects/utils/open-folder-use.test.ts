import { describe, expect, test } from "bun:test"
import type { FolderListing } from "@agent-os/domain"
import { openFolderUse } from "./open-folder-use.ts"

const plainFolder: FolderListing = { path: "/home/ana/notes", isGitRepo: false, folders: [] }

describe("openFolderUse", () => {
  test("a plain folder with no repository around it becomes a repository", () => {
    expect(openFolderUse(plainFolder, new Set())._tag).toBe("MakingItARepository")
  })

  test("a repository is used as it is, unless it is already a project", () => {
    const repository = { ...plainFolder, isGitRepo: true }
    expect(openFolderUse(repository, new Set())._tag).toBe("UsingTheRepository")
    expect(openFolderUse(repository, new Set([plainFolder.path]))._tag).toBe("AlreadyAProject")
  })

  test("a folder inside a repository names that repository", () => {
    const inside = { ...plainFolder, insideRepository: "/home/ana" }
    expect(openFolderUse(inside, new Set())).toEqual({
      _tag: "InsideRepository",
      repository: "/home/ana",
    })
  })

  test("a folder with a repository in it cannot become one", () => {
    const holding = {
      ...plainFolder,
      folders: [{ name: "shop", path: "/home/ana/notes/shop", isGitRepo: true }],
    }
    expect(openFolderUse(holding, new Set())._tag).toBe("HoldsRepositories")
  })
})
