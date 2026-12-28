/** `text` in parts of at most `length` characters. Whole characters only: an emoji is not cut in two. */
export const textInPartsOf = (text: string, length: number): ReadonlyArray<string> => {
  if (text.length <= length) return [text]
  const characters = Array.from(text)
  const parts: Array<string> = []
  for (let start = 0; start < characters.length; start += length) {
    parts.push(characters.slice(start, start + length).join(""))
  }
  return parts
}
