import { ProjectCommand } from "@agent-os/domain"
import { Effect, type FileSystem, Option, type Path, Schema } from "effect"
import { findPackageManager, PackageJson } from "./findCommandsInFolder.ts"

/** The `package.json` scripts that start an app, the most usual first. */
const START_SCRIPTS = ["dev", "start", "serve"]

const COMPOSE_FILES = ["docker-compose.yml", "docker-compose.yaml", "compose.yml", "compose.yaml"]

/** A `dev:` or `run:` rule. `dev :=` sets a variable and is no rule. */
const MAKE_TARGETS = ["dev", "run"].map((target) => ({
  target,
  rule: new RegExp(`^${target}[ \\t]*:(?!:?=)`, "m"),
}))

/** `npm ci` deletes `node_modules` on each run, so the Run button does not use it. */
const NPM_INSTALL_THAT_KEEPS_FILES = "npm install --no-save"

interface UserFolder {
  readonly hasFile: (name: string) => Effect.Effect<boolean>
  /** `None` when the file is not there or cannot be read. */
  readonly readFile: (name: string) => Effect.Effect<Option.Option<string>>
}

const findInPackageJson = (folder: UserFolder) =>
  Effect.gen(function* () {
    const text = yield* folder.readFile("package.json")
    if (Option.isNone(text)) return Option.none<string>()
    const packageJson = yield* Effect.option(Schema.decodeEffect(PackageJson)(text.value))
    if (Option.isNone(packageJson)) return Option.none<string>()
    const script = START_SCRIPTS.find((name) => packageJson.value.scripts?.[name] !== undefined)
    if (script === undefined) return Option.none<string>()
    const manager = yield* findPackageManager(folder.hasFile)
    const name = manager?.name ?? "npm"
    const install = name === "npm" ? NPM_INSTALL_THAT_KEEPS_FILES : manager?.install
    return Option.some(`${install} && ${name} run ${script}`)
  })

const findComposeCommand = (folder: UserFolder) =>
  Effect.map(Effect.findFirst(COMPOSE_FILES, folder.hasFile), Option.as("docker compose up"))

const findCommandWhenFilesAreThere = (
  folder: UserFolder,
  files: ReadonlyArray<string>,
  command: string,
) =>
  Effect.map(Effect.forEach(files, folder.hasFile), (found) =>
    found.every(Boolean) ? Option.some(command) : Option.none<string>(),
  )

const findInMakefile = (folder: UserFolder) =>
  Effect.map(folder.readFile("Makefile"), (text) =>
    Option.flatMapNullishOr(
      text,
      (makefile) => MAKE_TARGETS.find(({ rule }) => rule.test(makefile))?.target,
    ).pipe(Option.map((target) => `make ${target}`)),
  )

/**
 * The command that the files of a folder suggest to start its app, or `None`. Code reads the
 * files: no agent. The first match wins (docs/plans/run-the-app.md).
 */
export const findAppRunCommandInFolder = (
  fs: FileSystem.FileSystem,
  path: Path.Path,
  folderPath: string,
): Effect.Effect<Option.Option<ProjectCommand>> => {
  const folder: UserFolder = {
    hasFile: (name) => Effect.orElseSucceed(fs.exists(path.join(folderPath, name)), () => false),
    readFile: (name) => Effect.option(fs.readFileString(path.join(folderPath, name))),
  }
  const searches = [
    findInPackageJson(folder),
    findComposeCommand(folder),
    findCommandWhenFilesAreThere(folder, ["manage.py"], "python manage.py runserver"),
    findCommandWhenFilesAreThere(folder, ["Cargo.toml"], "cargo run"),
    findCommandWhenFilesAreThere(folder, ["go.mod", "main.go"], "go run ."),
    findInMakefile(folder),
  ]
  return Effect.reduce(searches, Option.none<string>, (found, search) =>
    Option.isSome(found) ? Effect.succeed(found) : search,
  ).pipe(Effect.map(Option.map((command) => ProjectCommand.make(command))))
}
