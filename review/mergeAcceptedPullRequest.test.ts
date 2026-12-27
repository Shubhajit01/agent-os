import { expect, test } from "bun:test"
import { chmod, mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

const commentThread = (resolved: boolean) => ({
  resolved,
  outdated: false,
  path: "review/findReasonsNotToMerge.ts",
  line: 25,
  comment_ids: [5038609547],
})

/** Runs the real command. A stand-in for `gh` answers for PR 7 and writes down each call. */
const mergePullRequestWithCommentThread = async (threadIsResolved: boolean) => {
  const folder = await mkdtemp(join(tmpdir(), "merge-accepted-pull-request-"))
  const answers = {
    pullRequest: {
      state: "open",
      draft: false,
      title: "fix(cli): show the error",
      mergeable: true,
      base: { ref: "main" },
      head: { sha: "accepted-commit" },
    },
    reviews: [
      { body: "Verdict: ACCEPT", commit_id: "accepted-commit", author_association: "OWNER" },
    ],
    threads: [commentThread(threadIsResolved)],
    files: [{ filename: "review/findReasonsNotToMerge.ts", changes: 1 }],
    comparison: { behind_by: 0 },
  }
  for (const [name, answer] of Object.entries(answers))
    await Bun.write(join(folder, `${name}.json`), JSON.stringify(answer))
  await Bun.write(
    join(folder, "gh"),
    `#!/bin/sh
echo "$*" >> "${folder}/calls"
case "$*" in
  *"/merge "*) echo '{"merged":true}' ;;
  */files*) cat "${folder}/files.json" ;;
  */reviews*) cat "${folder}/reviews.json" ;;
  */review_threads) cat "${folder}/threads.json" ;;
  */compare/*) cat "${folder}/comparison.json" ;;
  *) cat "${folder}/pullRequest.json" ;;
esac
`,
  )
  await chmod(join(folder, "gh"), 0o755)
  await Bun.$`git init --quiet ${folder}`
  await Bun.write(join(folder, ".git", "agent-os-checked-commits"), "accepted-commit\n")
  const command = await Bun.$`bun ${join(import.meta.dir, "mergeAcceptedPullRequest.ts")} 7`
    .cwd(folder)
    .env({ ...process.env, PATH: `${folder}:${process.env.PATH}` })
    .quiet()
    .nothrow()
  const calls = (await Bun.file(join(folder, "calls")).text()).split("\n")
  return {
    exitCode: command.exitCode,
    errorText: command.stderr.toString(),
    mergeCall: calls.find((call) => call.includes("/merge ")),
  }
}

test.concurrent("merges only the accepted commit, with the PR title", async () => {
  const { exitCode, mergeCall } = await mergePullRequestWithCommentThread(true)
  expect(exitCode).toBe(0)
  expect(mergeCall).toContain("sha=accepted-commit")
  expect(mergeCall).toContain("commit_title=fix(cli): show the error (#7)")
})

test.concurrent("does not merge while a comment thread is open", async () => {
  const { exitCode, errorText, mergeCall } = await mergePullRequestWithCommentThread(false)
  expect(exitCode).toBe(1)
  expect(errorText).toContain("1 comment threads are not resolved")
  expect(mergeCall).toBeUndefined()
})
