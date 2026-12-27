import { describe, expect, test } from "bun:test"
import {
  RequirementNumber,
  requirementNumberFromText,
  requirementNumberText,
  splitTextAtWorkNumbers,
  TaskNumber,
  taskNumberFromText,
  taskNumberText,
} from "./WorkNumbers.ts"

describe("WorkNumbers", () => {
  test("a number reads back from its text, in capitals or not", () => {
    expect(requirementNumberText({ number: RequirementNumber.make(3) })).toBe("REQ-3")
    expect(taskNumberText({ number: TaskNumber.make(12) })).toBe("TASK-12")
    expect(requirementNumberFromText("req-3")).toBe(RequirementNumber.make(3))
    expect(taskNumberFromText("TASK-12")).toBe(TaskNumber.make(12))
  })

  test("a text that is no number of its kind gives nothing", () => {
    for (const text of ["REQ-0", "REQ-", "REQ-3a", "TASK-3", "3", "req_01JDQ8X7K3M9"]) {
      expect(requirementNumberFromText(text)).toBeUndefined()
    }
    expect(taskNumberFromText("REQ-3")).toBeUndefined()
  })
})

test("a text splits at its numbers", () => {
  expect(splitTextAtWorkNumbers("TASK-12 of REQ-3 failed, not TASK-0.")).toEqual([
    "TASK-12",
    " of ",
    "REQ-3",
    " failed, not TASK-0.",
  ])
})
