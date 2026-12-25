import { describe, expect, test } from "bun:test"
import type {
  Discussion,
  Requirement,
  RequirementDetail,
  RequirementStatus,
  StructuredRequirement,
} from "@agent-os/domain"
import { canLock, canPlan, lockReadinessChecks } from "./lock-readiness.ts"

const fullForm: StructuredRequirement = {
  goal: "Users log in with an email magic link",
  acceptanceCriteria: ["A link in the email logs the user in"],
  constraints: [],
  outOfScope: ["Passwords"],
}

const detailWith = (
  status: RequirementStatus,
  structured: StructuredRequirement | undefined,
  openDiscussions: ReadonlyArray<Discussion> = [],
): RequirementDetail =>
  ({
    requirement: { id: "req_1", text: "Log in by email", status, structured } as Requirement,
    openDiscussions,
    tasks: [],
    progress: { done: 0, total: 0 },
  }) as RequirementDetail

describe("lockReadinessChecks", () => {
  test("a full form with no open points passes every check", () => {
    expect(lockReadinessChecks(detailWith("draft", fullForm))).toEqual([
      { label: "Goal is clear", holds: true },
      { label: "1 acceptance criterion", holds: true },
      { label: "Out of scope is set", holds: true },
      { label: "No open points", holds: true },
    ])
  })

  test("one open point is one point", () => {
    const open = [{ id: "dsc_1" }] as unknown as ReadonlyArray<Discussion>
    expect(lockReadinessChecks(detailWith("draft", fullForm, open))[3]?.label).toBe("1 open point")
  })

  test("a draft with no form yet and open points fails every check", () => {
    const open = [{ id: "dsc_1" }, { id: "dsc_2" }] as unknown as ReadonlyArray<Discussion>
    expect(lockReadinessChecks(detailWith("draft", undefined, open))).toEqual([
      { label: "No goal yet", holds: false },
      { label: "0 acceptance criteria", holds: false },
      { label: "Nothing out of scope yet", holds: false },
      { label: "2 open points", holds: false },
    ])
  })
})

describe("canLock", () => {
  test("only a draft with a structured form can be locked", () => {
    expect(canLock(detailWith("draft", fullForm))).toBe(true)
    expect(canLock(detailWith("draft", undefined))).toBe(false)
    expect(canLock(detailWith("locked", fullForm))).toBe(false)
  })
})

describe("canPlan", () => {
  test("only a locked requirement can be planned on its own", () => {
    expect(canPlan(detailWith("locked", fullForm))).toBe(true)
    expect(canPlan(detailWith("draft", fullForm))).toBe(false)
    expect(canPlan(detailWith("planned", fullForm))).toBe(false)
  })
})
