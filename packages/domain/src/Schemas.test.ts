import { describe, expect, test } from "bun:test"
import { Schema } from "effect"
import fc from "fast-check"
import { Change, DEFAULT_SETTINGS, DeviceSettings, HistoryEntry, TaskId } from "./index.ts"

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

describe("changes", () => {
  const sample = {
    type: "task.claimed",
    payload: {
      task: "tsk_01JDQ8X7K3M9ABCDEFGHJKMNPQ",
      holder: "dmn_01JDQ8X7K3M9ABCDEFGHJKMNPQ",
      leaseUntil: "2026-11-30T13:10:05.000Z",
    },
  }

  test("a change decodes and encodes back to the same JSON", () => {
    const decoded = Schema.decodeUnknownSync(Change)(sample)
    expect(Schema.encodeSync(Change)(decoded)).toEqual(sample as never)
  })

  test("a history entry decodes and encodes back to the same JSON", () => {
    const entry = {
      subject: "tsk_01JDQ8X7K3M9ABCDEFGHJKMNPQ",
      at: "2026-11-30T12:40:05.000Z",
      actor: { kind: "daemon", id: "dmn_01JDQ8X7K3M9ABCDEFGHJKMNPQ" },
      change: sample,
    }
    const decoded = Schema.decodeUnknownSync(HistoryEntry)(entry)
    expect(Schema.encodeSync(HistoryEntry)(decoded)).toEqual(entry as never)
  })

  test("removed change types are refused", () => {
    for (const type of ["attempt.started", "task.pr.opened", "subtree.discarded"]) {
      expect(Schema.is(Change)({ type, payload: {} })).toBe(false)
    }
  })

  test("an unknown change type is refused (closed set)", () => {
    const bad = { type: "task.deleted", payload: { task: sample.payload.task } }
    expect(Schema.is(Change)(bad)).toBe(false)
  })
})

describe("settings", () => {
  const isSettings = Schema.is(DeviceSettings)
  test("the defaults are valid; a parallel limit below 1 is refused", () => {
    expect(isSettings(DEFAULT_SETTINGS)).toBe(true)
    expect(isSettings({ ...DEFAULT_SETTINGS, "execution.parallel": 0 })).toBe(false)
    expect(isSettings({ ...DEFAULT_SETTINGS, "execution.parallel": 1.5 })).toBe(false)
  })
})
