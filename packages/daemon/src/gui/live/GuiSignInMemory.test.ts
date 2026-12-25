import { describe, expect, test } from "bun:test"
import { Duration, Effect, Layer, Redacted } from "effect"
import { TestClock } from "effect/testing"
import { GuiSignIn, SIGN_IN_CODE_LIFETIME } from "../GuiSignIn.ts"
import { GuiSignInMemory } from "./GuiSignInMemory.ts"

const runWithSignIn = <A, E>(use: (signIn: GuiSignIn["Service"]) => Effect.Effect<A, E>) =>
  Effect.runPromise(
    Effect.flatMap(GuiSignIn, use).pipe(
      Effect.provide(Layer.merge(GuiSignInMemory, TestClock.layer())),
    ),
  )

describe("GuiSignInMemory", () => {
  test("a code gives a session token that is valid", async () => {
    const tokenIsValid = await runWithSignIn((signIn) =>
      Effect.gen(function* () {
        const code = yield* signIn.createSignInCode
        const token = yield* signIn.exchangeCodeForSessionToken(code)
        return yield* signIn.isSessionTokenValid(token)
      }),
    )
    expect(tokenIsValid).toBe(true)
  })

  test("a code works only once", async () => {
    const secondTry = await runWithSignIn((signIn) =>
      Effect.gen(function* () {
        const code = yield* signIn.createSignInCode
        yield* signIn.exchangeCodeForSessionToken(code)
        return yield* Effect.flip(signIn.exchangeCodeForSessionToken(code))
      }),
    )
    expect(secondTry._tag).toBe("SignInCodeNotValid")
  })

  test("a code stops working after SIGN_IN_CODE_LIFETIME", async () => {
    const lateTry = await runWithSignIn((signIn) =>
      Effect.gen(function* () {
        const code = yield* signIn.createSignInCode
        yield* TestClock.adjust(Duration.sum(SIGN_IN_CODE_LIFETIME, Duration.seconds(1)))
        return yield* Effect.flip(signIn.exchangeCodeForSessionToken(code))
      }),
    )
    expect(lateTry._tag).toBe("SignInCodeNotValid")
  })

  test("an unknown token and an unknown code are refused", async () => {
    const result = await runWithSignIn((signIn) =>
      Effect.gen(function* () {
        yield* signIn.exchangeCodeForSessionToken(yield* signIn.createSignInCode)
        const unknownToken = yield* signIn.isSessionTokenValid(Redacted.make("0".repeat(64)))
        const unknownCode = yield* Effect.flip(
          signIn.exchangeCodeForSessionToken(Redacted.make("x")),
        )
        return { unknownToken, unknownCode: unknownCode._tag }
      }),
    )
    expect(result).toEqual({ unknownToken: false, unknownCode: "SignInCodeNotValid" })
  })

  test("codes and tokens print as redacted", async () => {
    const printed = await runWithSignIn((signIn) =>
      Effect.map(signIn.createSignInCode, (code) => String(code)),
    )
    expect(printed).toBe("<redacted>")
  })
})
