import { describe, expect, test } from "bun:test"
import {
  isSafeLinkAddress,
  markdownPartsOf,
  markdownPartsOfOneLine,
  plainWordsOfMarkdown,
  withCharactersForEntities,
} from "./markdown.ts"

const rawOf = (text: string, stillBeingWritten: boolean) =>
  markdownPartsOf(text, stillBeingWritten)
    .map((part) => part.raw)
    .join("")

describe("markdown of an agent's message", () => {
  test("closes marks that are open while the agent still writes", () => {
    expect(rawOf("This is **bold", true)).toBe("This is **bold**")
    expect(rawOf("See [the plan](https://exa", true)).toBe("See the plan")
  })

  test("keeps a finished message as the agent wrote it", () => {
    expect(rawOf("2 ** 3 is **not closed", false)).toBe("2 ** 3 is **not closed")
  })

  test("gives one line of plain words", () => {
    expect(
      plainWordsOfMarkdown(
        "## Found\n\nI read **the** [guide](https://a.com).\n\n- `a.ts`\n- b\n\n```sh\nbun test\n```",
      ),
    ).toBe("Found I read the guide. a.ts b bun test")
  })

  test("keeps the words of nested blocks apart, and a lone star", () => {
    expect(plainWordsOfMarkdown("- Parser\n  - tests\n- Docs")).toBe("Parser tests Docs")
    expect(plainWordsOfMarkdown("> ## Found\n> a bug")).toBe("Found a bug")
    expect(plainWordsOfMarkdown("I changed all *.ts files")).toBe("I changed all *.ts files")
  })

  test("shows no blocks in a line", () => {
    const types = markdownPartsOfOneLine("## A\n\n- **b**").map((part) => part.type)
    expect(types).not.toContain("heading")
    expect(types).not.toContain("list")
    expect(types).toContain("strong")
  })

  test("shows the character of an entity", () => {
    expect(withCharactersForEntities("a &amp; b &#39; &#x41; &unknown;")).toBe(
      "a & b ' A &unknown;",
    )
  })

  test("links only web and mail addresses", () => {
    expect(isSafeLinkAddress("https://example.com")).toBe(true)
    expect(isSafeLinkAddress("mailto:a@example.com")).toBe(true)
    expect(isSafeLinkAddress("javascript:alert(1)")).toBe(false)
    expect(isSafeLinkAddress("data:text/html,x")).toBe(false)
    expect(isSafeLinkAddress("/settings")).toBe(false)
  })
})
