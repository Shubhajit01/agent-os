import { describe, expect, test } from "bun:test"
import {
  RequirementCannotBeReplaced,
  type RequirementId,
  RequirementLocked,
  RequirementNotLocked,
} from "@agent-os/domain"
import { ApiError, toApiError } from "@agent-os/protocol"
import { explainApiError } from "./Explain.ts"

describe("explainApiError", () => {
  test.each(["StateError"])("%s: the database, the reason, the next step", (code) => {
    const text = explainApiError(
      new ApiError({ code, message: "database is locked" }),
      "/home/me/.agent-os",
    )
    expect(text).toBe(
      "Cannot read or write the Agent OS database (/home/me/.agent-os/agent-os.sqlite): database is locked\n" +
        "Nothing was changed. If another agent-os command is running, wait and run this command again. If not, check the free disk space and that you own the file.",
    )
  })

  test.each([RequirementLocked, RequirementNotLocked, RequirementCannotBeReplaced])(
    "%p: a discarded draft does not come back, so add a new one",
    (RequirementError) => {
      const requirement = `req_01JF${"0".repeat(21)}1` as RequirementId
      const error = new RequirementError({ requirement, status: "discarded" })
      expect(explainApiError(toApiError(error, "named"), "/h")).toBe(
        'This draft was discarded, and it does not come back. Add a new one: agent-os req add "<text>"',
      )
    },
  )

  test("an unknown code falls back to code and message", () => {
    expect(explainApiError(new ApiError({ code: "Other", message: "m" }), "/h")).toBe("Other: m")
  })
})
