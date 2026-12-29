import { marked, type Token } from "marked"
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
