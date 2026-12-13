import { type EventId, type IdKind, IdPrefix } from "@agent-os/domain"
import { Clock, Effect, Layer, Random } from "effect"
import { IdGenerator } from "./IdGenerator.ts"

/** Crockford base32, as the ULID spec says. */
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
const TIME_LEN = 10
const RANDOM_BYTES = 10
/** The largest time a ULID can hold (48 bits). */
const MAX_TIME = 2 ** 48 - 1

/** Writes a 48-bit time as 10 base32 characters. */
const encodeTime = (time: number): string => {
  let out = ""
  let t = time
  for (let i = 0; i < TIME_LEN; i++) {
    out = CROCKFORD.charAt(t % 32) + out
    t = Math.floor(t / 32)
  }
  return out
}

/** Writes 80 random bits as 16 base32 characters. */
const encodeRandom = (bytes: Uint8Array): string => {
  let value = 0n
  for (const b of bytes) value = (value << 8n) | BigInt(b)
  let out = ""
  for (let i = 0; i < 16; i++) {
    out = CROCKFORD.charAt(Number(value & 31n)) + out
    value >>= 5n
  }
  return out
}

/** Adds 1 to the 80-bit random part. Returns false when it overflows. */
const increment = (bytes: Uint8Array): boolean => {
  for (let i = bytes.length - 1; i >= 0; i--) {
    if (bytes[i] === 255) {
      bytes[i] = 0
    } else {
      bytes[i] = (bytes[i] ?? 0) + 1
      return true
    }
  }
  return false
}

/**
 * Makes an IdGenerator from a source of random bytes. The time comes from `Clock`,
 * so `TestClock` controls it in tests.
 *
 * The IDs are monotonic (ULID spec): in the same millisecond, or when the clock goes
 * back, the generator keeps the last time and adds 1 to the random part. Thus each ID
 * sorts after the one before it, and two IDs from one generator are never equal.
 */
export const makeIdGenerator = (fill: (bytes: Uint8Array) => void) =>
  Effect.sync(() => {
    let lastTime = -1
    const last = new Uint8Array(RANDOM_BYTES)

    const next = Effect.map(Clock.currentTimeMillis, (now): string => {
      const time = Math.min(Math.max(0, Math.floor(now)), MAX_TIME)
      if (time > lastTime) {
        lastTime = time
        fill(last)
      } else if (!increment(last)) {
        // Random part overflowed in one millisecond: move to the next millisecond.
        lastTime = Math.min(lastTime + 1, MAX_TIME)
        fill(last)
      }
      return encodeTime(lastTime) + encodeRandom(last)
    })

    return IdGenerator.of({
      eventId: next as Effect.Effect<EventId>,
      make: <K extends IdKind>(kind: K) =>
        Effect.map(next, (ulid) => `${IdPrefix[kind]}_${ulid}` as const),
    })
  })

/** The live IdGenerator: random bytes from `crypto.getRandomValues`, time from `Clock`. */
export const IdGeneratorLive = Layer.effect(
  IdGenerator,
  makeIdGenerator((bytes) => {
    crypto.getRandomValues(bytes)
  }),
)

/**
 * A deterministic IdGenerator for tests and the simulation suite. The same seed and
 * the same clock (use `TestClock`) give the same IDs, so replay is deterministic.
 */
export const IdGeneratorSeeded = (seed: string | number) =>
  Layer.effect(
    IdGenerator,
    Effect.flatMap(Effect.service(Random.Random).pipe(Random.withSeed(seed)), (random) =>
      makeIdGenerator((bytes) => {
        for (let i = 0; i < bytes.length; i++) {
          bytes[i] = Math.floor(random.nextDoubleUnsafe() * 256)
        }
      }),
    ),
  )
