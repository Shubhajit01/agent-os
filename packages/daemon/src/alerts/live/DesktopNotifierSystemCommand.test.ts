import { describe, expect, test } from "bun:test"
import { BunServices } from "@effect/platform-bun"
import { Cause, Effect, Exit, Layer, Option } from "effect"
import { DesktopNotifier } from "../DesktopNotifier.ts"
import {
  makeDesktopNotifierSystemCommand,
  notificationCommandOfThisSystem,
} from "./DesktopNotifierSystemCommand.ts"

const showWith = (file: string, args: ReadonlyArray<string> = []) =>
  Effect.runPromiseExit(
    Effect.flatMap(DesktopNotifier, (notifier) => notifier.show({ title: "t", body: "b" })).pipe(
      Effect.provide(
        makeDesktopNotifierSystemCommand({
          commandFor: () => ({ file, args }),
          timeLimit: "200 millis",
        }).pipe(Layer.provide(BunServices.layer)),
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

  test("a command that hangs gives DesktopAlertNotShown after the time limit", async () => {
    const exit = await showWith("sleep", ["5"])
    if (Exit.isSuccess(exit)) throw new Error("the alert showed")
    const error = Option.getOrThrow(Cause.findErrorOption(exit.cause))
    expect(error.reason).toBe("sleep did not end in time")
  })

  test("the texts are arguments of their own, never part of a script", () => {
    const { args } = notificationCommandOfThisSystem({ title: 'say "hi"', body: "a\\nb" })
    expect(args.slice(-2)).toEqual(['say "hi"', "a\\nb"])
  })
})
