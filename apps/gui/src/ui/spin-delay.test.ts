import { describe, expect, test } from "bun:test"
import { PENDING_SHOW_DELAY_MS, PENDING_SHOW_MINIMUM_MS, pendingLookTiming } from "./spin-delay.ts"

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const lookChanges = () => {
  const changes: Array<boolean> = []
  const timing = pendingLookTiming((shows) => changes.push(shows))
  return { changes, timing }
}

describe("pendingLookTiming", () => {
  test("quick work never shows as pending", async () => {
    const { changes, timing } = lookChanges()
    timing.workStarted()
    await wait(PENDING_SHOW_DELAY_MS / 3)
    timing.workEnded()
    await wait(PENDING_SHOW_DELAY_MS)
    expect(changes).toEqual([])
  })

  test("slow work shows as pending after the delay, and stays for the minimum time", async () => {
    const { changes, timing } = lookChanges()
    timing.workStarted()
    await wait(PENDING_SHOW_DELAY_MS + 50)
    expect(changes).toEqual([true])
    timing.workEnded()
    await wait(PENDING_SHOW_MINIMUM_MS / 2)
    expect(changes).toEqual([true])
    await wait(PENDING_SHOW_MINIMUM_MS)
    expect(changes).toEqual([true, false])
  })

  test("work that starts again while the look shows keeps it", async () => {
    const { changes, timing } = lookChanges()
    timing.workStarted()
    await wait(PENDING_SHOW_DELAY_MS + 50)
    timing.workEnded()
    timing.workStarted()
    await wait(PENDING_SHOW_MINIMUM_MS + 50)
    expect(changes).toEqual([true])
    timing.stop()
  })
})
