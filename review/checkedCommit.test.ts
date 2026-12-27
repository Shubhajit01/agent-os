import { expect, test } from "bun:test"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

const script = join(import.meta.dir, "..", ".githooks", "checked-commit.sh")

const startChecks = async () => {
  const folder = await mkdtemp(join(tmpdir(), "checked-commit-"))
  const git = (...args: ReadonlyArray<string>) =>
    Bun.$`git -C ${folder} -c user.name=test -c user.email=test@example.com -c core.hooksPath=/dev/null ${args}`
      .quiet()
      .text()
  await git("init")
  await git("commit", "--allow-empty", "-m", "first")
  const commit = (await Bun.$`sh ${script} read`.cwd(folder).quiet().text()).trim()
  const finishChecks = async () => {
    await Bun.$`sh ${script} record ${commit}`.cwd(folder).quiet()
    const record = Bun.file(join(folder, ".git", "agent-os-checked-commits"))
    return (await record.exists()) ? (await record.text()).trim().split("\n") : []
  }
  return { folder, commit, git, finishChecks }
}

test.concurrent("records the commit that the checks ran on", async () => {
  const { commit, finishChecks } = await startChecks()
  expect(await finishChecks()).toEqual([commit])
})

test.concurrent("records nothing after a commit made during the checks", async () => {
  const { git, finishChecks } = await startChecks()
  await git("commit", "--allow-empty", "-m", "made during the checks")
  expect(await finishChecks()).toEqual([])
})

test.concurrent("records nothing with uncommitted files", async () => {
  const { folder, finishChecks } = await startChecks()
  await Bun.write(join(folder, "new.txt"), "new")
  expect(await finishChecks()).toEqual([])
})
