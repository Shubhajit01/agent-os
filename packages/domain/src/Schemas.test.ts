import { describe, expect, test } from "bun:test"
import { Schema } from "effect"
import fc from "fast-check"
import { EventBody, LedgerEvent, TaskId } from "./index.ts"

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
const ulid = fc
  .array(fc.constantFrom(...CROCKFORD), { minLength: 26, maxLength: 26 })
  .map((cs) => cs.join(""))

const isTaskId = Schema.is(TaskId)

describe("ids", () => {
  test("a prefixed ULID is a valid TaskId", () => {
    fc.assert(fc.property(ulid, (u) => isTaskId(`tsk_${u}`)))
  })

  test("a wrong prefix or length is refused", () => {
    fc.assert(fc.property(ulid, (u) => !isTaskId(`req_${u}`) && !isTaskId(`tsk_${u.slice(1)}`)))
  })
})

describe("events", () => {
  const sample = {
    v: 1,
    id: "01JDQ8X7K3M9ABCDEFGHJKMNPQ",
    project: "prj_01JDQ8X7K3M9ABCDEFGHJKMNPQ",
    occurredAt: "2026-11-30T12:40:05.000Z",
    actor: { kind: "daemon", id: "dmn_01JDQ8X7K3M9ABCDEFGHJKMNPQ" },
    subject: "tsk_01JDQ8X7K3M9ABCDEFGHJKMNPQ",
    correlationId: "req_01JDQ8X7K3M9ABCDEFGHJKMNPQ",
    idempotencyKey: "tsk_01JDQ8X7K3M9ABCDEFGHJKMNPQ:claim:3",
    body: {
      type: "task.claimed",
      payload: {
        task: "tsk_01JDQ8X7K3M9ABCDEFGHJKMNPQ",
        attempt: 3,
        attemptId: "att_01JDQ8X7K3M9ABCDEFGHJKMNPQ",
        holder: "dmn_01JDQ8X7K3M9ABCDEFGHJKMNPQ",
        branch: "agent-os/tsk_01JDQ8X7K3M9ABCDEFGHJKMNPQ/3",
        leaseUntil: "2026-11-30T13:10:05.000Z",
      },
    },
  }

  test("the envelope decodes and encodes back to the same JSON", () => {
    const decoded = Schema.decodeUnknownSync(LedgerEvent)(sample)
    expect(Schema.encodeSync(LedgerEvent)(decoded)).toEqual(sample as never)
  })

  test("removed event types are refused", () => {
    for (const type of ["attempt.started", "attempt.abandoned", "task.pr.opened"]) {
      expect(Schema.is(EventBody)({ type, payload: {} })).toBe(false)
    }
  })

  test("an unknown event type is refused (closed set)", () => {
    const bad = { type: "task.deleted", payload: { task: sample.subject } }
    expect(Schema.is(EventBody)(bad)).toBe(false)
  })
})
