import { describe, expect, test } from "bun:test"
import type { PermissionRule } from "@agent-os/domain"
import { DateTime } from "effect"
import { groupPermissionRules, toolKindInWords } from "./permission-rule-rows.ts"

const ruleWith = (
  verdict: PermissionRule["verdict"],
  scope: PermissionRule["scope"],
  subjectPattern = "registry.npmjs.org",
): PermissionRule =>
  ({
    id: `prm_${verdict}${scope._tag}`,
    project: "prj_1",
    verdict,
    toolKind: "fetch",
    subjectPattern,
    scope,
    givenAt: DateTime.makeUnsafe("2026-12-21T12:00:00Z"),
  }) as PermissionRule

describe("groupPermissionRules", () => {
  test("allowed rules come first; a task rule names its task; an empty group is left out", () => {
    const groups = groupPermissionRules(
      [
        ruleWith("allow", { _tag: "OneTask", task: "tsk_1" as never }),
        ruleWith("allow", { _tag: "WholeProject" }),
      ],
      "shop-api",
      (task) => (task === "tsk_1" ? "Password hashing" : String(task)),
    )
    expect(groups.map((group) => [group.name, group.rows.map((row) => row.scope)])).toEqual([
      ["ALLOWED", ["Task: Password hashing", "Always in shop-api"]],
    ])
    expect(groups[0]?.rows[0]?.whatItCovers).toBe("Network access")
    expect(groups[0]?.rows[0]?.givenOn).toBe("Dec 21")
  })

  test("denied rules are their own group", () => {
    const groups = groupPermissionRules(
      [ruleWith("deny", { _tag: "WholeProject" }), ruleWith("allow", { _tag: "WholeProject" })],
      "shop-api",
      (task) => task,
    )
    expect(groups.map((group) => group.name)).toEqual(["ALLOWED", "DENIED"])
  })

  test("a tool kind with no words keeps its own name", () => {
    expect(toolKindInWords("switch_mode")).toBe("switch_mode")
  })
})
