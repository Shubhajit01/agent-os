import { expect, test } from "bun:test"
import { computerSystemOfUserAgent } from "./computer-system.ts"

test("the user agent names macOS, Windows, and Linux for anything else", () => {
  expect(
    computerSystemOfUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit"),
  ).toBe("macOS")
  expect(computerSystemOfUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("Windows")
  expect(computerSystemOfUserAgent("Mozilla/5.0 (X11; Linux x86_64)")).toBe("Linux")
})
