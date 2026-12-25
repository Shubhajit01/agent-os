import { expect, test } from "bun:test"
import { readdir } from "node:fs/promises"
import { join, relative } from "node:path"

/** Biome checks GUI file names (useFilenamingConvention); this test checks the folder names. */
const GUI = join(import.meta.dir, "..", "apps", "gui")
const KEBAB_CASE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

const foldersIn = async (folder: string): Promise<ReadonlyArray<string>> => {
  const entries = await readdir(folder, { withFileTypes: true })
  const folders = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(folder, entry.name))
  return [...folders, ...(await Promise.all(folders.map(foldersIn))).flat()]
}

test("gui: folder names in src/ and e2e/ are kebab-case", async () => {
  const folders = [...(await foldersIn(join(GUI, "src"))), ...(await foldersIn(join(GUI, "e2e")))]
  const notKebabCase = folders
    .map((folder) => relative(GUI, folder))
    .filter((path) => !path.split("/").every((name) => KEBAB_CASE.test(name)))
  expect(notKebabCase).toEqual([])
})
