import { ProjectCommand, type ProjectCommands } from "@agent-os/domain"
import { Effect, type FileSystem, Option, type Path, Schema } from "effect"

export const PackageJson = Schema.fromJsonString(
  Schema.Struct({
    scripts: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  }),
)

interface PackageManager {
  readonly lockFile: string
  readonly name: string
  /** It changes no lock file: the work tree must stay as the last commit has it. */
  readonly install: string
}

const PACKAGE_MANAGERS: ReadonlyArray<PackageManager> = [
  { lockFile: "bun.lock", name: "bun", install: "bun install --frozen-lockfile" },
  { lockFile: "bun.lockb", name: "bun", install: "bun install --frozen-lockfile" },
  { lockFile: "pnpm-lock.yaml", name: "pnpm", install: "pnpm install --frozen-lockfile" },
  { lockFile: "yarn.lock", name: "yarn", install: "yarn install --frozen-lockfile" },
  { lockFile: "package-lock.json", name: "npm", install: "npm ci" },
]

/** Only Yarn 2 and later has this file, and it refuses `--frozen-lockfile`. */
const YARN_2_CONFIG = ".yarnrc.yml"
const YARN_2_INSTALL = "yarn install --immutable"

/** What `npm init` writes as the test script: it always fails. */
const NO_TEST_YET = "no test specified"

const NO_COMMANDS: ProjectCommands = { checks: [] }

/** A `check` script most often runs the linter and the type check too. */
const checkScriptsOf = (scripts: Readonly<Record<string, string>>): ReadonlyArray<string> =>
  ("check" in scripts ? ["check", "test"] : ["lint", "typecheck", "test"]).filter(
    (name) => scripts[name] !== undefined && !scripts[name].includes(NO_TEST_YET),
  )

/**
 * The package manager whose lock file is in the folder, with its install command. `undefined`
 * without a lock file.
 */
export const findPackageManager = (
  hasFile: (name: string) => Effect.Effect<boolean>,
): Effect.Effect<PackageManager | undefined> =>
  Effect.gen(function* () {
    const found = Option.getOrUndefined(
      yield* Effect.findFirst(PACKAGE_MANAGERS, ({ lockFile }) => hasFile(lockFile)),
    )
    const isYarn2 = found?.name === "yarn" && (yield* hasFile(YARN_2_CONFIG))
    return isYarn2 ? { ...found, install: YARN_2_INSTALL } : found
  })

/**
 * The commands that `package.json` and the lock file of a folder suggest. A folder with no
 * `package.json` that can be read gives none: the user types them.
 */
export const findCommandsInFolder = (
  fs: FileSystem.FileSystem,
  path: Path.Path,
  folder: string,
): Effect.Effect<ProjectCommands> =>
  Effect.gen(function* () {
    const hasFile = (name: string) =>
      Effect.orElseSucceed(fs.exists(path.join(folder, name)), () => false)

    const packageJson = yield* fs
      .readFileString(path.join(folder, "package.json"))
      .pipe(Effect.flatMap(Schema.decodeEffect(PackageJson)), Effect.option)
    if (Option.isNone(packageJson)) return NO_COMMANDS
    const packageManager = yield* findPackageManager(hasFile)
    const checks = checkScriptsOf(packageJson.value.scripts ?? {}).map((script) =>
      ProjectCommand.make(`${packageManager?.name ?? "npm"} run ${script}`),
    )
    if (packageManager === undefined) return { checks }
    return { install: ProjectCommand.make(packageManager.install), checks }
  })
