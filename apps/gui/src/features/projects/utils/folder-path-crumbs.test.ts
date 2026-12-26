import { describe, expect, test } from "bun:test"
import { folderPathCrumbs } from "./folder-path-crumbs.ts"

describe("folderPathCrumbs", () => {
  test("a short path names each folder from the top", () => {
    expect(folderPathCrumbs("/home/ana")).toEqual([
      { name: "/", path: "/" },
      { name: "home", path: "/home" },
      { name: "ana", path: "/home/ana" },
    ])
  })

  test("a long path keeps its last three folders after one … that opens the folder above them", () => {
    expect(folderPathCrumbs("/Users/ana/work/code/shop")).toEqual([
      { name: "…", path: "/Users/ana" },
      { name: "work", path: "/Users/ana/work" },
      { name: "code", path: "/Users/ana/work/code" },
      { name: "shop", path: "/Users/ana/work/code/shop" },
    ])
  })

  test("the top of the file system is one crumb", () => {
    expect(folderPathCrumbs("/")).toEqual([{ name: "/", path: "/" }])
  })
})
