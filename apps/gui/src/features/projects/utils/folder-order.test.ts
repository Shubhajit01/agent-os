import { expect, test } from "bun:test"
import { foldersWithRepositoriesFirst } from "./folder-order.ts"

test("foldersWithRepositoriesFirst puts the repositories on top, each group in its order", () => {
  const folders = [
    { name: "notes", isGitRepo: false },
    { name: "shop", isGitRepo: true },
    { name: "web", isGitRepo: false },
    { name: "api", isGitRepo: true },
  ]
  expect(foldersWithRepositoriesFirst(folders).map((folder) => folder.name)).toEqual([
    "shop",
    "api",
    "notes",
    "web",
  ])
})
