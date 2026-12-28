import { describe, expect, test } from "bun:test"
import type { DaemonEvent, ProjectId } from "@agent-os/domain"
import { Effect } from "effect"
import type { DaemonClient } from "./daemon-client.ts"
import { createSharedReads } from "./shared-reads.ts"

const SHOP = "prj_shop" as ProjectId
const BLOG = "prj_blog" as ProjectId

const daemonThatCounts = () => {
  const asked: Array<string> = []
  const rpc = (name: string) => (payload?: { readonly project?: ProjectId }) =>
    Effect.sync(() => {
      asked.push(payload?.project === undefined ? name : `${name} ${payload.project}`)
      return asked.length
    })
  const daemon = {
    "project.list": rpc("project.list"),
    "task.list": rpc("task.list"),
    "agent.list": rpc("agent.list"),
    "spending.ofProject": rpc("spending.ofProject"),
  } as unknown as DaemonClient
  return { daemon, asked }
}

const changeOfBlog = { _tag: "ProjectListChanged", project: BLOG } as DaemonEvent

describe("createSharedReads", () => {
  const askAll = (daemon: DaemonClient) =>
    Effect.runPromise(
      Effect.all([
        daemon["project.list"](),
        daemon["task.list"]({ project: SHOP }),
        daemon["task.list"]({ project: BLOG }),
        daemon["agent.list"](),
      ]),
    )

  test("a second read is shared, but a read with no event is asked again", async () => {
    const { daemon, asked } = daemonThatCounts()
    const reads = createSharedReads(daemon)
    await askAll(reads.daemon)
    asked.length = 0
    await askAll(reads.daemon)
    expect(asked).toEqual(["agent.list"])
  })

  test("an event makes only the reads of its project and of all projects old", async () => {
    const { daemon, asked } = daemonThatCounts()
    const reads = createSharedReads(daemon)
    await askAll(reads.daemon)
    asked.length = 0
    reads.forgetWhatTheEventChanged(changeOfBlog)
    await askAll(reads.daemon)
    expect(asked).toEqual(["project.list", `task.list ${BLOG}`, "agent.list"])
  })

  test("new amounts make only the reads of amounts old", async () => {
    const { daemon, asked } = daemonThatCounts()
    const reads = createSharedReads(daemon)
    const askAmountsAndTasks = () =>
      Effect.runPromise(
        Effect.all([
          reads.daemon["spending.ofProject"]({ project: BLOG }),
          reads.daemon["task.list"]({ project: BLOG }),
        ]),
      )
    await askAmountsAndTasks()
    asked.length = 0
    reads.forgetWhatTheEventChanged({ _tag: "SpendingChanged", project: BLOG } as DaemonEvent)
    await askAmountsAndTasks()
    expect(asked).toEqual([`spending.ofProject ${BLOG}`])
  })

  test("an old answer and every answer after a change of the user are asked again", async () => {
    const { daemon, asked } = daemonThatCounts()
    let now = 0
    const reads = createSharedReads(daemon, () => now)
    await askAll(reads.daemon)
    for (const forget of [
      () => {
        now += 30_000
      },
      () => reads.forgetAll(),
    ]) {
      asked.length = 0
      forget()
      await askAll(reads.daemon)
      expect(asked).toHaveLength(4)
    }
  })
})
