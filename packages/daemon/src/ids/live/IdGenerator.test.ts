import { describe, expect, test } from "bun:test"
import { AgentId, IdPrefix, ProjectId, TaskId } from "@agent-os/domain"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import fc from "fast-check"
import { IdGenerator } from "../IdGenerator.ts"
import { IdGeneratorLive, IdGeneratorSeeded } from "./IdGeneratorLive.ts"

const isUlid = (s: string) => /^[0-9A-HJKMNP-TV-Z]{26}$/.test(s)

/** The ULID part of a new ID (without its type prefix). */
const ulid = (ids: IdGenerator["Service"]) => Effect.map(ids.make("task"), (id) => id.slice(4))

/** Makes `n` ULIDs. Moves the TestClock by `steps[i]` ms before ID i. */
const ulids = (n: number, steps: ReadonlyArray<number> = []) =>
  Effect.gen(function* () {
    const ids = yield* IdGenerator
    const out: Array<string> = []
    for (let i = 0; i < n; i++) {
      const step = steps[i] ?? 0
      if (step > 0) yield* TestClock.adjust(step)
      out.push(yield* ulid(ids))
    }
    return out
  })

const run = <A>(
  program: Effect.Effect<A, never, IdGenerator | TestClock.TestClock>,
  layer: Layer.Layer<IdGenerator>,
) => Effect.runPromise(program.pipe(Effect.provide(Layer.merge(layer, TestClock.layer()))))

describe("IdGeneratorLive", () => {
  test("IDs are valid ULIDs", async () => {
    const ids = await Effect.runPromise(ulids(100).pipe(Effect.provide(IdGeneratorLive)))
    expect(ids.every(isUlid)).toBe(true)
  })

  test("make(kind) gives the IdPrefix of the kind and a valid ID", async () => {
    const program = Effect.gen(function* () {
      const ids = yield* IdGenerator
      return {
        task: yield* ids.make("task"),
        project: yield* ids.make("project"),
        agent: yield* ids.make("agent"),
      }
    })
    const out = await Effect.runPromise(program.pipe(Effect.provide(IdGeneratorLive)))
    expect(Schema.is(TaskId)(out.task)).toBe(true)
    expect(Schema.is(ProjectId)(out.project)).toBe(true)
    expect(Schema.is(AgentId)(out.agent)).toBe(true)
    expect(out.task.startsWith(`${IdPrefix.task}_`)).toBe(true)
  })

  test("the time part is the Clock time", async () => {
    const program = Effect.gen(function* () {
      yield* TestClock.setTime(1_700_000_000_000)
      return yield* ulid(yield* IdGenerator)
    })
    const id = await run(program, IdGeneratorLive)
    // 1_700_000_000_000 in Crockford base32, 10 characters.
    expect(id.slice(0, 10)).toBe("01HF7YAT00")
  })

  test("IDs are unique and sort in order, also in one millisecond", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.nat({ max: 3 }), { minLength: 1, maxLength: 200 }),
        async (steps) => {
          const ids = await run(ulids(steps.length, steps), IdGeneratorLive)
          expect(new Set(ids).size).toBe(ids.length)
          expect([...ids].sort()).toEqual(ids)
          expect(ids.every(isUlid)).toBe(true)
        },
      ),
      { numRuns: 50 },
    )
  })

  test("at Clock time 0, the time part comes from Clock, not from Date.now()", async () => {
    const id = await run(Effect.flatMap(Effect.service(IdGenerator), ulid), IdGeneratorLive)
    expect(id.slice(0, 10)).toBe("0000000001")
  })

  test("IDs stay in order when the clock goes back", async () => {
    const program = Effect.gen(function* () {
      const ids = yield* IdGenerator
      yield* TestClock.setTime(10_000)
      const a = yield* ulid(ids)
      yield* TestClock.setTime(5_000)
      const b = yield* ulid(ids)
      return [a, b] as const
    })
    const [a, b] = await run(program, IdGeneratorLive)
    expect(a < b).toBe(true)
    expect(b.slice(0, 10)).toBe(a.slice(0, 10))
  })
})

describe("IdGeneratorSeeded", () => {
  test("the same seed and clock give the same IDs (deterministic replay)", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string(),
        fc.array(fc.nat({ max: 5 }), { minLength: 1, maxLength: 50 }),
        async (seed, steps) => {
          const a = await run(ulids(steps.length, steps), IdGeneratorSeeded(seed))
          const b = await run(ulids(steps.length, steps), IdGeneratorSeeded(seed))
          expect(a).toEqual(b)
          expect(a.every(isUlid)).toBe(true)
        },
      ),
      { numRuns: 50 },
    )
  })

  test("different seeds give different IDs", async () => {
    const a = await run(ulids(5), IdGeneratorSeeded("a"))
    const b = await run(ulids(5), IdGeneratorSeeded("b"))
    expect(a).not.toEqual(b)
  })
})
