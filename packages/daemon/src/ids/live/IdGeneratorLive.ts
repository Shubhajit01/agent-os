import { type EventId, type IdKind, IdPrefix } from "@agent-os/domain"
import { Clock, Effect, Layer, Random } from "effect"
import { monotonicFactory, type PRNG } from "ulid"
import { IdGenerator } from "../IdGenerator.ts"

/**
 * Makes an IdGenerator from the `ulid` library. The time comes from `Clock`, so
 * `TestClock` controls it in tests. Without a PRNG, `ulid` uses crypto random values.
 *
 * The IDs are monotonic (ULID spec): in the same millisecond, or when the clock goes
 * back, the library keeps the last time and adds 1 to the random part. Thus each ID
 * sorts after the one before it, and two IDs from one generator are never equal.
 */
export const makeIdGenerator = (prng?: PRNG) =>
  Effect.sync(() => {
    const factory = monotonicFactory(prng)
    // `ulid` reads time 0 as "no time" and then uses Date.now(). TestClock starts at 0,
    // so use 1 ms at the minimum to keep the time under the control of Clock.
    const next = Effect.map(Clock.currentTimeMillis, (now) => factory(Math.max(1, Math.floor(now))))

    return IdGenerator.of({
      eventId: next as Effect.Effect<EventId>,
      make: <K extends IdKind>(kind: K) =>
        Effect.map(next, (ulid) => `${IdPrefix[kind]}_${ulid}` as const),
    })
  })

/** The live IdGenerator: crypto random values, time from `Clock`. */
export const IdGeneratorLive = Layer.effect(IdGenerator, makeIdGenerator())

/**
 * A deterministic IdGenerator for tests and the simulation suite. The same seed and
 * the same clock (use `TestClock`) give the same IDs, so replay is deterministic.
 */
export const IdGeneratorSeeded = (seed: string | number) =>
  Layer.effect(
    IdGenerator,
    Effect.flatMap(Effect.service(Random.Random).pipe(Random.withSeed(seed)), (random) =>
      makeIdGenerator(() => random.nextDoubleUnsafe()),
    ),
  )
