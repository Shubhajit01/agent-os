import { describe, expect, test } from "bun:test"
import {
  type Contract,
  onlyTaskOfSmallWork,
  type Requirement,
  type RequirementId,
  type RequirementNumber,
  type RequirementText,
  type RequirementVersion,
  type StructuredRequirement,
  type TaskSpec,
} from "./index.ts"

const form: StructuredRequirement = {
  goal: "The login page says Welcome",
  acceptanceCriteria: ["The page shows Welcome"],
  constraints: ["Keep the font"],
  outOfScope: ["Other pages"],
  smallWork: { taskTitle: "Change the login text", files: ["src/login.ts", "src/login.test.ts"] },
}

const requirementWith = (
  changesOfForm: Partial<StructuredRequirement> = {},
  changes: Partial<Requirement> = {},
): Requirement => ({
  id: "req_1" as RequirementId,
  number: 1 as RequirementNumber,
  version: 1 as RequirementVersion,
  text: "Say hello at login" as RequirementText,
  status: "locked",
  structured: { ...form, ...changesOfForm },
  ...changes,
})

const withFiles = (files: ReadonlyArray<string>) =>
  requirementWith({ smallWork: { taskTitle: "t", files } })

const unfinishedTask = (facts: Partial<TaskSpec>) => ({
  spec: {
    title: "Other",
    instructions: "",
    acceptanceCriteria: [],
    provides: [],
    needs: [],
    uses: [],
    alters: [],
    writes: [],
    ...facts,
  },
})

describe("onlyTaskOfSmallWork", () => {
  test("the task has the files, the criteria and the whole form", () => {
    expect(onlyTaskOfSmallWork(requirementWith(), [unfinishedTask({})])).toEqual({
      key: "t1",
      title: "Change the login text",
      instructions: [
        "Goal: The login page says Welcome",
        "Constraint: Keep the font",
        "Out of scope: Other pages",
        "The user's first text (the lines above win where they differ): Say hello at login",
      ].join("\n"),
      acceptanceCriteria: ["The page shows Welcome"],
      provides: [],
      needs: [],
      uses: [],
      alters: [],
      writes: ["src/login.ts", "src/login.test.ts"],
    } as never)
  })

  test.each([
    ["no files", withFiles([])],
    ["too many files", withFiles(["a.ts", "b.ts", "c.ts", "d.ts"])],
    ["a folder", withFiles(["src/"])],
    ["a path outside the repository", withFiles(["../a.ts"])],
    ["no title", requirementWith({ smallWork: { taskTitle: " ", files: ["a.ts"] } })],
    ["no acceptance criteria", requirementWith({ acceptanceCriteria: [] })],
    ["a replacement", requirementWith({}, { replaces: "req_0" as RequirementId })],
  ])("the planning agent plans it: %s", (_reason, requirement) => {
    expect(onlyTaskOfSmallWork(requirement, [])).toBeUndefined()
  })

  test("the planning agent plans it: the agent did not say that the work is small", () => {
    const { smallWork: _, ...usualForm } = form
    expect(onlyTaskOfSmallWork({ ...requirementWith(), structured: usualForm }, [])).toBeUndefined()
  })

  test("the planning agent plans it while an unfinished task makes or changes a contract", () => {
    const contracts = ["service:Login" as Contract]
    for (const facts of [{ provides: contracts }, { alters: contracts }]) {
      expect(onlyTaskOfSmallWork(requirementWith(), [unfinishedTask(facts)])).toBeUndefined()
    }
  })
})
