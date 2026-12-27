import { describe, expect, test } from "bun:test"
import type { ProjectId, Requirement, Task } from "@agent-os/domain"
import { cutTextAtNumbers, workNumberLinksOf } from "./work-number-links.ts"

const links = workNumberLinksOf("prj_1" as ProjectId, {
  requirements: [{ id: "req_1", number: 3, text: "Export tasks as CSV" } as Requirement],
  tasks: [
    { id: "tsk_1", number: 12, requirementId: "req_1", spec: { title: "CSV writer" } } as Task,
  ],
})

describe("cutTextAtNumbers", () => {
  test("a known number leads to its requirement or task; the words around it stay", () => {
    expect(cutTextAtNumbers("TASK-12 of REQ-3 failed.", links)).toEqual([
      { text: "TASK-12", link: { href: "/projects/prj_1/tasks/req_1/tsk_1", name: "CSV writer" } },
      { text: " of " },
      {
        text: "REQ-3",
        link: { href: "/projects/prj_1/requirements/req_1", name: "Export tasks as CSV" },
      },
      { text: " failed." },
    ])
  })

  test("a number that is not in the project has no link", () => {
    expect(
      cutTextAtNumbers("It waits for TASK-1, not TASK-123.", links).some((piece) => piece.link),
    ).toBe(false)
  })
})
