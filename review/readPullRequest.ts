import { Schema } from "effect"
import type { ChangedFile } from "./chooseReview.ts"
import { GitHubChangedFiles } from "./GitHubAnswers.ts"

export const repository = "shubhajit01/agent-os"

export const pullRequestPathOf = (pullRequestNumber: string): string =>
  `repos/${repository}/pulls/${pullRequestNumber}`

export const callGitHub = (...args: ReadonlyArray<string>): Promise<unknown> =>
  Bun.$`gh api ${args}`.quiet().json()

export const readAllPages = async <Item>(
  path: string,
  page: Schema.Codec<ReadonlyArray<Item>>,
): Promise<ReadonlyArray<Item>> => {
  const items: Array<Item> = []
  for (let pageNumber = 1; ; pageNumber++) {
    const itemsOnPage = Schema.decodeUnknownSync(page)(
      await callGitHub(`${path}?per_page=100&page=${pageNumber}`),
    )
    items.push(...itemsOnPage)
    if (itemsOnPage.length < 100) return items
  }
}

export const readChangedFiles = async (
  pullRequestPath: string,
): Promise<ReadonlyArray<ChangedFile>> =>
  (await readAllPages(`${pullRequestPath}/files`, GitHubChangedFiles)).map((file) => ({
    path: file.filename,
    pathBeforeRename: file.previous_filename,
    changedLines: file.changes,
  }))

export const readPullRequestNumberArgument = (command: string): string => {
  const pullRequestNumber = Bun.argv[2]
  if (pullRequestNumber === undefined || !/^\d+$/.test(pullRequestNumber)) {
    console.error(`Use: bun run ${command} <pull request number>`)
    process.exit(1)
  }
  return pullRequestNumber
}
