import { describe, expect, test } from "bun:test"
import { type ChangedFile, chooseReview, type ReviewChoice } from "./chooseReview.ts"

const gui = "apps/gui/src/features/tasks/components/task-board.tsx"

describe("chooseReview", () => {
  const pullRequests: ReadonlyArray<[string, ReadonlyArray<ChangedFile>, ReviewChoice]> = [
    ["a small GUI change", [{ path: gui, changedLines: 99 }], "no reviewer"],
    ["a GUI change of 100 lines", [{ path: gui, changedLines: 100 }], "sonnet"],
    [
      "one line of the scheduler",
      [{ path: "packages/daemon/src/execution/live/SchedulerLive.ts", changedLines: 1 }],
      "opus",
    ],
    [
      "one line of a SQLite Layer",
      [{ path: "packages/daemon/src/settings/live/SettingsSqlite.ts", changedLines: 1 }],
      "opus",
    ],
    ["a change of the review rules", [{ path: "review/chooseReview.ts", changedLines: 1 }], "opus"],
    [
      "a file moved out of a risky folder",
      [{ path: gui, pathBeforeRename: "packages/daemon/src/git/Git.ts", changedLines: 0 }],
      "opus",
    ],
  ]
  test.each(pullRequests)("%s gets the right review", (_change, files, choice) => {
    expect(chooseReview(files)).toBe(choice)
  })
})
