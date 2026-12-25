import { describe, expect, test } from "bun:test"
import { BunServices } from "@effect/platform-bun"
import { Effect, Exit, Layer } from "effect"
import { DesktopNotifier } from "../DesktopNotifier.ts"
import {
  makeDesktopNotifierSystemCommand,
  notificationCommandOfThisSystem,
} from "./DesktopNotifierSystemCommand.ts"

const showWith = (file: string) =>
  Effect.runPromiseExit(
    Effect.flatMap(DesktopNotifier, (notifier) => notifier.show({ title: "t", body: "b" })).pipe(
      Effect.provide(
        makeDesktopNotifierSystemCommand({ commandFor: () => ({ file, args: [] }) }).pipe(
          Layer.provide(BunServices.layer),
        ),
      ),
    ),
  )

describe("DesktopNotifierSystemCommand", () => {
  test("a command that ends well shows the alert", async () => {
    expect(Exit.isSuccess(await showWith("true"))).toBe(true)
  })

  test("a failed or missing command gives DesktopAlertNotShown", async () => {
    expect(String(await showWith("false"))).toContain("DesktopAlertNotShown")
    expect(String(await showWith("agent-os-no-such-notifier"))).toContain("DesktopAlertNotShown")
  })

  test("the texts are arguments of their own, never part of a script", () => {
    const { args } = notificationCommandOfThisSystem({ title: 'say "hi"', body: "a\\nb" })
    expect(args.slice(-2)).toEqual(['say "hi"', "a\\nb"])
  })
})
