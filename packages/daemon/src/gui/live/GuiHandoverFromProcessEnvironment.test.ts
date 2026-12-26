import { afterEach, expect, test } from "bun:test"
import { Config, Effect, Redacted } from "effect"
import { GUI_HANDOVER_ENVIRONMENT } from "../GuiSignIn.ts"
import { GuiHandoverFromProcessEnvironment } from "./GuiHandoverFromProcessEnvironment.ts"

afterEach(() => {
  delete process.env[GUI_HANDOVER_ENVIRONMENT.guiPort]
  delete process.env[GUI_HANDOVER_ENVIRONMENT.signInCode]
})

test("the handover leaves the process environment, so agents never inherit the code, and the config still has it", async () => {
  process.env[GUI_HANDOVER_ENVIRONMENT.guiPort] = "53121"
  process.env[GUI_HANDOVER_ENVIRONMENT.signInCode] = "code-for-this-process"
  const config = await Effect.runPromise(
    Effect.all([
      Config.Port(GUI_HANDOVER_ENVIRONMENT.guiPort),
      Config.Redacted(GUI_HANDOVER_ENVIRONMENT.signInCode),
    ]).pipe(Effect.provide(GuiHandoverFromProcessEnvironment)),
  )
  expect(config[0]).toBe(53121)
  expect(Redacted.value(config[1])).toBe("code-for-this-process")
  expect(process.env[GUI_HANDOVER_ENVIRONMENT.guiPort]).toBeUndefined()
  expect(process.env[GUI_HANDOVER_ENVIRONMENT.signInCode]).toBeUndefined()
  const childEnvironment = Bun.spawnSync(["env"]).stdout.toString()
  expect(childEnvironment).not.toContain("code-for-this-process")
})
