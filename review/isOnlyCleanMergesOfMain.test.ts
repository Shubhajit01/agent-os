import { expect, test } from "bun:test"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { isOnlyCleanMergesOfMain } from "./isOnlyCleanMergesOfMain.ts"

/** A branch with one reviewed commit, while main moved on. */
const makeReviewedBranch = async () => {
  const folder = await mkdtemp(join(tmpdir(), "clean-merges-of-main-"))
  const git = async (...args: ReadonlyArray<string>) =>
    (
      await Bun.$`git -C ${folder} -c user.name=test -c user.email=test@example.com -c core.hooksPath=/dev/null ${args}`
        .quiet()
        .text()
    ).trim()
  const commitFile = async (name: string, text: string) => {
    await Bun.write(join(folder, name), text)
    await git("add", name)
    await git("commit", "-m", name)
  }
  await git("init", "-b", "main")
  await commitFile("shared.txt", "start\n")
  await git("checkout", "-b", "feature")
  await commitFile("feature.txt", "feature\n")
  const reviewedCommit = await git("rev-parse", "HEAD")
  await git("checkout", "main")
  await commitFile("main.txt", "main\n")
  await git("update-ref", "refs/remotes/origin/main", "main")
  await git("checkout", "feature")
  const isStillReviewed = async () =>
    isOnlyCleanMergesOfMain(folder, reviewedCommit, await git("rev-parse", "HEAD"))
  return { git, commitFile, isStillReviewed }
}

test.concurrent("a clean merge of main needs no new review", async () => {
  const { git, isStillReviewed } = await makeReviewedBranch()
  await git("merge", "--no-edit", "main")
  expect(await isStillReviewed()).toBe(true)
})

test.concurrent("an own commit needs a new review", async () => {
  const { commitFile, isStillReviewed } = await makeReviewedBranch()
  await commitFile("more.txt", "more\n")
  expect(await isStillReviewed()).toBe(false)
})

test.concurrent("a change hidden in a merge of main needs a new review", async () => {
  const { git, commitFile, isStillReviewed } = await makeReviewedBranch()
  await git("merge", "--no-commit", "main")
  await commitFile("hidden.txt", "hidden\n")
  expect(await isStillReviewed()).toBe(false)
})

test.concurrent("a merge of another branch needs a new review", async () => {
  const { git, commitFile, isStillReviewed } = await makeReviewedBranch()
  await git("checkout", "-b", "other", "main")
  await commitFile("other.txt", "other\n")
  await git("checkout", "feature")
  await git("merge", "--no-edit", "other")
  expect(await isStillReviewed()).toBe(false)
})
