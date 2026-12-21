import { describe, expect, test } from "bun:test"
import { Effect, Exit, Option } from "effect"
import { ForgeApi } from "../ForgeApi.ts"
import { FakeForge, forgeApiFake } from "./ForgeApiFake.ts"

const repo = { owner: "agent-os", name: "app" }
const text = { title: "feat: add it", body: "did it" }
const branch = "agent-os/tsk_1"

const run = <A, E>(forge: FakeForge, f: (api: ForgeApi["Service"]) => Effect.Effect<A, E>) =>
  Effect.runPromiseExit(Effect.flatMap(ForgeApi, f).pipe(Effect.provide(forgeApiFake(forge))))

describe("forgeApiFake", () => {
  test("open, find, read, and a squash merge that deletes the branch", async () => {
    const forge = new FakeForge()
    forge.pushBranch(branch, "h1")
    const exit = await run(forge, (api) =>
      Effect.gen(function* () {
        const none = yield* api.findPullRequestByBranch(repo, { base: "main", branch })
        const opened = yield* api.openPullRequest(repo, { base: "main", branch, text })
        const found = yield* api.findPullRequestByBranch(repo, { base: "main", branch })
        const open = yield* api.readPullRequestFacts(repo, { number: opened.number, branch })
        yield* api.squashMergePullRequest(repo, { number: 1, expectedHead: "h1", text })
        const merged = yield* api.readPullRequestFacts(repo, { number: 1, branch })
        return { none, opened, found, open, merged }
      }),
    )
    if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
    expect(exit.value.none).toEqual(Option.none())
    expect(exit.value.found).toEqual(Option.some(exit.value.opened))
    expect(exit.value.open).toMatchObject({
      state: "open",
      pullRequestHead: "h1",
      branchHead: "h1",
    })
    expect(exit.value.merged).toMatchObject({ state: "merged", mergeCommit: "squash-of-h1" })
    expect(forge.branchHeads.has(branch)).toBe(false)
  })

  test("the merge refuses a moved head and a conflict; a push resets the checks", async () => {
    const forge = new FakeForge()
    forge.pushBranch(branch, "h1")
    const exit = await run(forge, (api) =>
      Effect.gen(function* () {
        yield* api.openPullRequest(repo, { base: "main", branch, text })
        forge.setRequiredChecks(1, [{ name: "ci", state: "success" }])
        forge.pushBranch(branch, "h2")
        const afterPush = yield* api.readPullRequestFacts(repo, { number: 1, branch })
        const movedHead = yield* Effect.flip(
          api.squashMergePullRequest(repo, { number: 1, expectedHead: "h1", text }),
        )
        forge.changePullRequest(1, { mergesWithoutConflict: false })
        const conflict = yield* Effect.flip(
          api.squashMergePullRequest(repo, { number: 1, expectedHead: "h2", text }),
        )
        return { afterPush, movedHead, conflict }
      }),
    )
    if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
    expect(exit.value.afterPush).toMatchObject({ pullRequestHead: "h2", requiredChecks: [] })
    expect(exit.value.movedHead).toMatchObject({ reason: "the head moved", retryable: false })
    expect(exit.value.conflict).toMatchObject({ reason: "a merge conflict" })
  })

  test("a person closes or merges; failNextCall fails one call; calls are recorded", async () => {
    const forge = new FakeForge()
    forge.pushBranch(branch, "h1")
    forge.failNextCall("openPullRequest")
    const exit = await run(forge, (api) =>
      Effect.gen(function* () {
        const down = yield* Effect.flip(api.openPullRequest(repo, { base: "main", branch, text }))
        yield* api.openPullRequest(repo, { base: "main", branch, text })
        forge.closeAsPerson(1)
        return { down, closed: yield* api.readPullRequestFacts(repo, { number: 1, branch }) }
      }),
    )
    if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
    expect(exit.value.down).toMatchObject({ retryable: true })
    expect(exit.value.closed.state).toBe("closed")
    expect(forge.calls).toEqual([
      `openPullRequest ${branch}`,
      `openPullRequest ${branch}`,
      "readPullRequestFacts 1",
    ])
  })
})
