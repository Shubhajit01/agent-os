import { describe, expect, test } from "bun:test"
import { createRoot } from "solid-js"
import { createForgeChoice } from "./forge-choice.ts"

describe("createForgeChoice", () => {
  test("their own Gitea needs an address the forge step accepts and a token", () => {
    createRoot((dispose) => {
      const choice = createForgeChoice()
      expect(choice.target()).toEqual({ _tag: "Managed" })
      choice.pickKind("External")
      choice.setToken("secret")
      choice.setAddress("https://gitea.example.com/")
      expect(choice.addressIsInvalid()).toBe(true)
      expect(choice.target()).toBeUndefined()
      choice.setAddress("https://gitea.example.com")
      expect(choice.addressIsInvalid()).toBe(false)
      expect(choice.target()?._tag).toBe("External")
      dispose()
    })
  })
})
