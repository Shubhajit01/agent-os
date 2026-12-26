import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test"
import { PENDING_SHOW_DELAY_MS, PENDING_SHOW_MINIMUM_MS, pendingLookTiming } from "./spin-delay.ts"

const wait = (ms: number) => jest.advanceTimersByTime(ms)

beforeEach(() => jest.useFakeTimers())
afterEach(() => jest.useRealTimers())

const lookChanges = () => {
  const changes: Array<boolean> = []
  const timing = pendingLookTiming((shows) => changes.push(shows))
  return { changes, timing }
}

describe("pendingLookTiming", () => {
  test("quick work never shows as pending", () => {
    const { changes, timing } = lookChanges()
    timing.workStarted()
    wait(PENDING_SHOW_DELAY_MS / 3)
    timing.workEnded()
    wait(PENDING_SHOW_DELAY_MS)
    expect(changes).toEqual([])
  })

  test("slow work shows as pending after the delay, and stays for the minimum time", () => {
    const { changes, timing } = lookChanges()
    timing.workStarted()
    wait(PENDING_SHOW_DELAY_MS + 50)
    expect(changes).toEqual([true])
    timing.workEnded()
    wait(PENDING_SHOW_MINIMUM_MS / 2)
    expect(changes).toEqual([true])
    wait(PENDING_SHOW_MINIMUM_MS)
    expect(changes).toEqual([true, false])
  })

  test("work that starts again while the look shows keeps it", () => {
    const { changes, timing } = lookChanges()
    timing.workStarted()
    wait(PENDING_SHOW_DELAY_MS + 50)
    timing.workEnded()
    timing.workStarted()
    wait(PENDING_SHOW_MINIMUM_MS + 50)
    expect(changes).toEqual([true])
    timing.stop()
  })
})
