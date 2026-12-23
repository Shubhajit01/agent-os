import { describe, expect, test } from "bun:test"
import type { ProjectId, RequirementId, Task, TaskId } from "./domain.ts"
import {
  type FakeAgentBehaviour,
  instantClock,
  makeFakeAgentRuntime,
  makeFakeRunLog,
  makeFakeWorkspaces,
  makeInMemoryStateStore,
} from "./fakes.ts"
import { makeTaskAttemptRunner } from "./taskAttempt.ts"

const project = "project-1" as ProjectId
const task: Task = {
  id: "task-1" as TaskId,
  requirementId: "requirement-1" as RequirementId,
  status: "claimed",
  attempts: 1,
  title: "add a button",
}

const setUp = (behaviour: FakeAgentBehaviour) => {
  const fakeState = makeInMemoryStateStore({ requirements: [], tasks: [task] })
  const agent = makeFakeAgentRuntime(behaviour)
  const workspaces = makeFakeWorkspaces()
  const runLog = makeFakeRunLog()
  const warnings: Array<string> = []
  const runner = makeTaskAttemptRunner({
    workspaces: workspaces.workspaces,
    runtime: agent.runtime,
    runLog: runLog.runLog,
    state: fakeState.store,
    clock: instantClock,
    logger: { warning: (message) => warnings.push(message) },
  })
  return { runner, fakeState, agent, workspaces, runLog }
}

/** After every end: the agent is stopped, the run log finished, the work tree removed. */
const expectEverythingCleanedUp = (setup: ReturnType<typeof setUp>) => {
  expect(setup.agent.sessions).toEqual({ opened: 1, closed: 1 })
  expect(setup.runLog.finished).toEqual([task.id])
  expect(setup.workspaces.removed).toEqual([`/tmp/work/${task.id}`])
}

describe("one agent run in plain TypeScript", () => {
  test("gives the agent's answer and cleans up", async () => {
    const setup = setUp({ kind: "Answers", result: '{"outcome":"changed","summary":"done"}' })
    const answer = await setup.runner.run(project, task, new AbortController().signal)
    expect(answer).toEqual({ ok: true, value: { outcome: "changed", summary: "done" } })
    expect(setup.runLog.lines.length).toBe(2)
    expectEverythingCleanedUp(setup)
  })

  test("a discard during the turn stops the agent with ClaimLost and cleans up", async () => {
    const setup = setUp({ kind: "WorksUntilStopped" })
    const running = setup.runner.run(project, task, new AbortController().signal)
    await new Promise((resolve) => setTimeout(resolve, 20))
    setup.fakeState.discardTask(task.id)
    expect(await running).toEqual({ ok: false, error: { kind: "ClaimLost", task: task.id } })
    expectEverythingCleanedUp(setup)
  })

  test("a pause (the stop signal) stops the agent and cleans up", async () => {
    const setup = setUp({ kind: "WorksUntilStopped" })
    const stop = new AbortController()
    const running = setup.runner.run(project, task, stop.signal)
    await new Promise((resolve) => setTimeout(resolve, 20))
    stop.abort()
    expect(await running).toEqual({ ok: false, error: { kind: "AttemptStopped" } })
    expectEverythingCleanedUp(setup)
  })

  test("a broken agent stream is an AgentProtocolError and cleans up", async () => {
    const setup = setUp({ kind: "Breaks" })
    const answer = await setup.runner.run(project, task, new AbortController().signal)
    expect(!answer.ok && answer.error.kind).toBe("AgentProtocolError")
    expectEverythingCleanedUp(setup)
  })
})
