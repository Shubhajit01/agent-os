import { Lexer, marked, type Token, type Tokens } from "marked"
import remend from "remend"

export type { Token, Tokens } from "marked"

/**
 * `text` as markdown parts. An agent's message keeps its line breaks. While the agent still writes,
 * marks that are not closed yet, such as `**bold`, are closed first, so that they do not show.
 */
export const markdownPartsOf = (text: string, stillBeingWritten: boolean): ReadonlyArray<Token> =>
  marked.lexer(stillBeingWritten ? remend(text, { linkMode: "text-only", katex: false }) : text, {
    gfm: true,
    breaks: true,
  })

/** The parts of one line: marks in words, such as bold and code. A heading or list mark stays text. */
export const markdownPartsOfOneLine = (text: string): ReadonlyArray<Token> =>
  Lexer.lexInline(text, { gfm: true, breaks: true })

const partsInside = (part: Token): ReadonlyArray<Token> | undefined => {
  if (part.type === "list") return (part as Tokens.List).items
  if (part.type === "table") {
    const table = part as Tokens.Table
    return [table.header, ...table.rows]
      .flat()
      .flatMap((cell) => [...cell.tokens, { type: "space", raw: " " }])
  }
  return "tokens" in part ? part.tokens : undefined
}

/** Parts whose parts inside are blocks: a space goes between their words. */
const HOLDS_BLOCKS = new Set(["list", "list_item", "blockquote"])

const wordsOfPart = (part: Token): string => {
  const inside = partsInside(part)
  if (inside !== undefined) {
    return inside.map(wordsOfPart).join(HOLDS_BLOCKS.has(part.type) ? " " : "")
  }
  if (part.type === "br" || part.type === "space") return " "
  if (part.type === "checkbox") return ""
  return "text" in part ? withCharactersForEntities(String(part.text)) : ""
}

/** A message without its marks, for a place that has one line. */
export const plainWordsOfMarkdown = (text: string): string =>
  markdownPartsOf(text, false).map(wordsOfPart).join(" ").replace(/\s+/g, " ").trim()

const CHARACTER_OF_NAME: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
}

const LAST_CODE_POINT = 0x10ffff

/** `&amp;` as `&`. The parser leaves these in the words; a name it does not know stays. */
export const withCharactersForEntities = (words: string): string =>
  words.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (entity, name: string) => {
    if (!name.startsWith("#")) return CHARACTER_OF_NAME[name.toLowerCase()] ?? entity
    const code =
      name[1]?.toLowerCase() === "x" ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1))
    return code <= LAST_CODE_POINT ? String.fromCodePoint(code) : entity
  })

/** An agent can write any address. Only web and mail addresses become links. */
export const isSafeLinkAddress = (address: string): boolean =>
  /^(https?:\/\/|mailto:)/i.test(address)
