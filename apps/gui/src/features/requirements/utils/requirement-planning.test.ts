import { describe, expect, test } from "bun:test"
import type { PlanningProgress, Requirement } from "@agent-os/domain"
import { DateTime } from "effect"
import { planningFailureInWords, planningOfRequirement } from "./requirement-planning.ts"

const requirementNamed = (id: string, text: string) =>
  ({ id, text, version: 1, status: "locked" }) as Requirement

const csv = requirementNamed("req_csv", "Export as CSV")
const login = requirementNamed("req_login", "Log in by email")
const planRuns = (requirement: Requirement): PlanningProgress => ({
  _tag: "AgentPlans",
  requirement: requirement.id,
  since: DateTime.makeUnsafe(0),
})
const planFailed = (requirement: Requirement): PlanningProgress => ({
  _tag: "PlanningFailed",
  requirement: requirement.id,
  errorCode: "InvalidPlan",
  message: "a loop",
})
const planningOfCsv = (...plans: ReadonlyArray<PlanningProgress>) =>
  planningOfRequirement(csv, plans, [csv, login])

describe("planningOfRequirement", () => {
  test("no plan yet, a plan that runs, and one that failed", () => {
    expect(planningOfCsv()).toEqual({ _tag: "NotPlanned" })
    expect(planningOfCsv(planRuns(csv))).toEqual(planRuns(csv) as never)
    expect(planningOfCsv(planFailed(csv))).toEqual(planFailed(csv) as never)
    expect(planningOfCsv({ _tag: "PlanningStopped", requirement: csv.id })).toEqual({
      _tag: "NotPlanned",
    })
  })

  test("while another requirement is planned, this one waits, also after its own plan failed", () => {
    expect(planningOfCsv(planFailed(csv), planRuns(login))).toEqual({
      _tag: "AnotherRequirementIsPlanned",
      otherName: "Log in by email",
    })
    expect(planningOfCsv(planFailed(login))).toEqual({ _tag: "NotPlanned" })
  })
})

describe("planningFailureInWords", () => {
  test("the error's text shows only when it adds something", () => {
    expect(planningFailureInWords({ errorCode: "InvalidPlan", message: "a loop" })).toEqual({
      whatHappened: "The agent made a plan that cannot work.",
      details: "a loop",
    })
    expect(
      planningFailureInWords({ errorCode: "AgentNotFound", message: "agent default" }).details,
    ).toBeUndefined()
    expect(planningFailureInWords({ errorCode: "Defect", message: "" })).toEqual({
      whatHappened: "An error stopped the plan.",
      details: undefined,
    })
  })
})
