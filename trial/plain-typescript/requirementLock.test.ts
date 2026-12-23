import { describe, expect, test } from "bun:test"
import { makeChangeManager } from "./changeManager.ts"
import type { ProjectId, Requirement, RequirementId, Task, TaskId } from "./domain.ts"
import { makeInMemoryStateStore } from "./fakes.ts"
import { makeRequirementLock } from "./requirementLock.ts"

const project = "project-1" as ProjectId
const oldId = "requirement-old" as RequirementId
const newId = "requirement-new" as RequirementId

const oldRequirement: Requirement = { id: oldId, status: "planned", text: "old" }
const changeOfOld: Requirement = {
  id: newId,
  status: "draft",
  text: "new",
  structured: { goal: "new goal" },
  replaces: oldId,
}
const taskOfOld = (id: string, status: Task["status"]): Task => ({
  id: id as TaskId,
  requirementId: oldId,
  status,
  attempts: 1,
  title: id,
})

const setUp = (requirements: ReadonlyArray<Requirement>, tasks: ReadonlyArray<Task> = []) => {
  const fake = makeInMemoryStateStore({ requirements, tasks })
  const { lock } = makeRequirementLock({ state: fake.store, changes: makeChangeManager() })
  return { lock, fake }
}

describe("req lock in plain TypeScript", () => {
  test("locks a structured draft", async () => {
    const draft: Requirement = { id: newId, status: "draft", text: "t", structured: { goal: "g" } }
    const { lock } = setUp([draft])
    const locked = await lock(project, newId)
    expect(locked).toEqual({ ok: true, value: { ...draft, status: "locked" } })
  })

  test("a draft with no structured form is NotStructured", async () => {
    const { lock } = setUp([{ id: newId, status: "draft", text: "t" }])
    expect(await lock(project, newId)).toEqual({
      ok: false,
      error: { kind: "NotStructured", requirement: newId },
    })
  })

  test("a locked requirement is RequirementLocked", async () => {
    const { lock } = setUp([{ ...changeOfOld, status: "locked" }, oldRequirement])
    const answer = await lock(project, newId)
    expect(!answer.ok && answer.error.kind).toBe("RequirementLocked")
  })

  test("locking a change discards the unfinished work of the old requirement", async () => {
    const { lock, fake } = setUp(
      [changeOfOld, oldRequirement],
      [taskOfOld("task-running", "running"), taskOfOld("task-done", "done")],
    )
    expect((await lock(project, newId)).ok).toBe(true)
    expect(fake.rows().requirements.get(oldId)?.status).toBe("replaced")
    expect(fake.rows().tasks.get("task-running" as TaskId)?.status).toBe("discarded")
    expect(fake.rows().tasks.get("task-done" as TaskId)?.status).toBe("done")
  })

  test("when the old requirement cannot be replaced, nothing is locked", async () => {
    const { lock, fake } = setUp([changeOfOld, { ...oldRequirement, status: "done" }])
    const answer = await lock(project, newId)
    expect(!answer.ok && answer.error.kind).toBe("RequirementCannotBeReplaced")
    expect(fake.rows().requirements.get(newId)?.status).toBe("draft")
    expect(fake.appliedChanges).toEqual([])
  })
})
