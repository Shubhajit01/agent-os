import { describe, expect, test } from "bun:test"
import { ApiError } from "@agent-os/protocol"
import { explainApiError } from "./Explain.ts"

describe("explainApiError", () => {
  test.each(["StateError", "ProjectRegistryError"])(
    "%s: the database, the reason, the next step",
    (code) => {
      const text = explainApiError(
        new ApiError({ code, message: "database is locked" }),
        "/home/me/.agent-os",
      )
      expect(text).toBe(
        "Cannot read or write the Agent OS database (/home/me/.agent-os/agent-os.sqlite): database is locked\n" +
          "Nothing was changed. If another agent-os command is running, wait and run this command again. If not, check the free disk space and that you own the file.",
      )
    },
  )

  test("an unknown code falls back to code and message", () => {
    expect(explainApiError(new ApiError({ code: "Other", message: "m" }), "/h")).toBe("Other: m")
  })
})
