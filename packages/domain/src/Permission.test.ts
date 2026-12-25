import { describe, expect, test } from "bun:test"
import { DateTime } from "effect"
import fc from "fast-check"
import {
  type AutonomyLevel,
  decideToolCall,
  type PermissionRule,
  PermissionRuleId,
  ProjectId,
  type RequestedToolCall,
  TaskId,
} from "./index.ts"

const project = ProjectId.make("prj_01JZ0000000000000000000000")
const task = TaskId.make("tsk_01JZ0000000000000000000000")
const otherTask = TaskId.make("tsk_01JZ0000000000000000000001")

const call = (toolKind: string, subject: string): RequestedToolCall => ({
  toolKind,
  title: subject,
  subject,
})

const rule = (
  verdict: "allow" | "deny",
  toolKind: string,
  subjectPattern: string,
  scope: PermissionRule["scope"] = { _tag: "WholeProject" },
): PermissionRule => ({
  id: PermissionRuleId.make("prm_01JZ0000000000000000000000"),
  project,
  verdict,
  toolKind,
  subjectPattern,
  scope,
  givenAt: DateTime.makeUnsafe(0),
})

const decideInTask = (
  toolCall: RequestedToolCall,
  rules: ReadonlyArray<PermissionRule> = [],
  autonomy: AutonomyLevel = "Balanced",
) => decideToolCall({ access: "workspace-write", autonomy, rules, task, toolCall })._tag

describe("decideToolCall", () => {
  test("chat and planning only read, whatever the rules and the level", () => {
    const verdict = decideToolCall({
      access: "read-only",
      autonomy: "HandsOff",
      rules: [rule("allow", "edit", "*")],
      task: undefined,
      toolCall: call("edit", "src/a.ts"),
    })
    expect(verdict._tag).toBe("Denied")
  })

  test("a task attempt works in its worktree with no question", () => {
    expect(decideInTask(call("edit", "src/a.ts"))).toBe("Allowed")
    expect(decideInTask(call("execute", "bun test"))).toBe("Allowed")
  })

  test("network access waits for the user, except at Hands-off", () => {
    expect(decideInTask(call("fetch", "https://registry.npmjs.org/x"))).toBe("AskTheUser")
    expect(decideInTask(call("fetch", "https://registry.npmjs.org/x"), [], "HandsOff")).toBe(
      "Allowed",
    )
  })

  test("a deny rule stops a command that is allowed by default", () => {
    expect(decideInTask(call("execute", "rm -rf build"), [rule("deny", "execute", "rm *")])).toBe(
      "Denied",
    )
  })

  test("an allow rule for a URL pattern allows the call with no question", () => {
    const rules = [rule("allow", "fetch", "https://registry.npmjs.org/*")]
    expect(decideInTask(call("fetch", "https://registry.npmjs.org/effect"), rules)).toBe("Allowed")
    expect(decideInTask(call("fetch", "https://example.com/effect"), rules)).toBe("AskTheUser")
  })

  test("a rule for one task does not apply to another task", () => {
    const rules = [rule("allow", "fetch", "*", { _tag: "OneTask", task: otherTask })]
    expect(decideInTask(call("fetch", "https://a.dev"), rules)).toBe("AskTheUser")
  })

  test("a dot or a bracket in a pattern is plain text, not a regular expression", () => {
    expect(
      decideInTask(call("fetch", "https://aXdev"), [rule("allow", "fetch", "https://a.dev")]),
    ).toBe("AskTheUser")
  })

  test("a deny rule always wins over an allow rule for the same call", () => {
    fc.assert(
      fc.property(fc.string(), fc.constantFrom("fetch", "execute", "other"), (subject, kind) => {
        const rules = [rule("allow", kind, "*"), rule("deny", kind, "*")]
        expect(decideInTask(call(kind, subject), rules)).toBe("Denied")
      }),
    )
  })
})
