/** Whether each word of `search` is in one of `texts`, with no care for upper and lower case. */
export const matchesSearch = (search: string, texts: ReadonlyArray<string>): boolean => {
  const searched = texts.join("\n").toLocaleLowerCase()
  return search
    .toLocaleLowerCase()
    .split(/\s+/)
    .every((word) => searched.includes(word))
}
