import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunServices } from "@effect/platform-bun"
import { Effect, FileSystem, Option, Path } from "effect"
import { findAppRunCommandInFolder } from "./findAppRunCommandInFolder.ts"

let folder: string
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "app-run-command-"))
})
afterEach(() => rm(folder, { recursive: true, force: true }))

const commandFoundWith = async (files: Readonly<Record<string, string>>) => {
  for (const [name, text] of Object.entries(files)) await writeFile(join(folder, name), text)
  return Effect.runPromise(
    Effect.gen(function* () {
      const found = yield* findAppRunCommandInFolder(
        yield* FileSystem.FileSystem,
        yield* Path.Path,
        folder,
      )
      return Option.getOrUndefined(found)
    }).pipe(Effect.provide(BunServices.layer)),
  )
}

const packageJson = (scripts: Record<string, string>) => JSON.stringify({ name: "p", scripts })

describe("findAppRunCommandInFolder", () => {
  const found: Array<[string, Record<string, string>, string]> = [
    [
      "bun, dev before start",
      { "package.json": packageJson({ start: "s", dev: "d" }), "bun.lock": "" },
      "bun install --frozen-lockfile && bun run dev",
    ],
    [
      "pnpm, start",
      { "package.json": packageJson({ start: "s" }), "pnpm-lock.yaml": "" },
      "pnpm install --frozen-lockfile && pnpm run start",
    ],
    [
      "Yarn 2, serve",
      { "package.json": packageJson({ serve: "s" }), "yarn.lock": "", ".yarnrc.yml": "" },
      "yarn install --immutable && yarn run serve",
    ],
    [
      "npm with a lock file",
      { "package.json": packageJson({ dev: "d" }), "package-lock.json": "{}" },
      "npm install --no-save && npm run dev",
    ],
    [
      "no lock file",
      { "package.json": packageJson({ dev: "d" }) },
      "npm install --no-save && npm run dev",
    ],
    ["compose", { "compose.yaml": "" }, "docker compose up"],
    ["Django", { "manage.py": "" }, "python manage.py runserver"],
    ["Cargo", { "Cargo.toml": "" }, "cargo run"],
    ["Go", { "go.mod": "", "main.go": "" }, "go run ."],
    ["Makefile dev", { Makefile: "build:\n\tx\ndev:\n\ty\n" }, "make dev"],
    ["Makefile run", { Makefile: "run: build\n\ty\n" }, "make run"],
    [
      "a package.json with no start script falls through to the next file",
      { "package.json": packageJson({ test: "t" }), "Cargo.toml": "" },
      "cargo run",
    ],
  ]

  test.each(found)("%s", async (_name, files, command) => {
    expect<string | undefined>(await commandFoundWith(files)).toBe(command)
  })

  const nothing: Array<[string, Record<string, string>]> = [
    ["an empty folder", {}],
    ["a broken package.json", { "package.json": "{ broken" }],
    ["a Go library", { "go.mod": "" }],
    ["a Makefile variable", { Makefile: "dev := 1\nrun ::= 2\nbuild:\n\tx\n" }],
  ]

  test.each(nothing)("finds nothing in %s", async (_name, files) => {
    expect(await commandFoundWith(files)).toBeUndefined()
  })
})
