import { describe, expect, test } from "bun:test"
import { Schema } from "effect"
import fc from "fast-check"
import { ForgeConnection, ForgeUrl } from "../src/index.ts"

const isUrl = Schema.is(ForgeUrl)

describe("ForgeUrl", () => {
  test("http and https URLs without a trailing slash pass", () => {
    for (const url of ["http://127.0.0.1:3330", "https://git.example.com", "https://x.dev/gitea"]) {
      expect(isUrl(url)).toBe(true)
    }
  })

  test("a trailing slash, another scheme or a space is refused", () => {
    for (const url of ["http://127.0.0.1:3330/", "ssh://git@x", "file:///tmp", "http://a b"]) {
      expect(isUrl(url)).toBe(false)
    }
  })

  test("any web URL passes once its trailing slashes are removed", () => {
    fc.assert(
      fc.property(fc.webUrl({ withQueryParameters: false, withFragments: false }), (url) => {
        const trimmed = url.replace(/\/+$/, "")
        return !/\s/.test(trimmed) && trimmed.includes("://") ? isUrl(trimmed) : true
      }),
    )
  })
})

describe("ForgeConnection", () => {
  test("has no token field, so forge.json can never hold one", () => {
    expect(Object.keys(ForgeConnection.fields)).not.toContain("token")
  })
})
