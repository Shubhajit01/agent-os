import { describe, expect, test } from "bun:test"
import { RequirementName, RequirementText, requirementDisplayName } from "./index.ts"

describe("requirementDisplayName", () => {
  test("is the first line of the text until the user renames the requirement", () => {
    expect(
      requirementDisplayName({
        text: RequirementText.make("Add a dark mode\n\nIt follows the system."),
      }),
    ).toBe("Add a dark mode")
  })

  test("is the name that the user gave", () => {
    expect(
      requirementDisplayName({
        name: RequirementName.make("Dark mode"),
        text: RequirementText.make("Add a dark mode"),
      }),
    ).toBe("Dark mode")
  })
})
