// biome-ignore-all lint/plugin/fs-write-via-guard: this module is the DeviceGuard; it makes home and project links
import { Clock, Config, Effect, FileSystem, Layer, Option, Path, Schema } from "effect"
import { Git, GitCli } from "../../git/index.ts"
import {
  Consent,
  DeviceGuard,
  GuardError,
  type GuardState,
  HomeNotOurs,
  HomeNotSetUp,
  ProjectLinkTaken,
  RealHomeInTests,
  WriteOutsideAllowed,
} from "../DeviceGuard.ts"
import { Home } from "../Home.ts"

export const MARKER_FILE = ".agent-os-home"
export const PROJECT_DIR = ".agent-os"

/** `<home>/.agent-os-home`: proves that Agent OS made this folder, and records the consent. */
export const Marker = Schema.Struct({
  v: Schema.Literal(1),
  tool: Schema.Literal("agent-os"),
  createdAt: Schema.DateTimeUtcFromString,
  consent: Consent,
})
export type Marker = typeof Marker.Type

const MarkerJson = Schema.fromJsonString(Marker)

/** `NODE_ENV=test` (set by `bun test`) and the real `$HOME/.agent-os`. */
const TestContext = Config.all({
  nodeEnv: Config.String("NODE_ENV").pipe(Config.option),
  // biome-ignore lint/plugin/no-real-home: the guard refuses the real $HOME/.agent-os under bun test
  userHome: Config.String("HOME").pipe(Config.option),
})

/** Needs `Git` (to find the git dir). `DeviceGuardLive` below adds the git CLI Layer. */
export const DeviceGuardWithGit = Layer.effect(
  DeviceGuard,
  Effect.gen(function* () {
    const home = yield* Home
    const git = yield* Git
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const ctx = yield* TestContext.pipe(
      Effect.mapError((e) => new GuardError({ reason: String(e) })),
    )

    const root = path.resolve(home.root)
    const markerPath = path.join(root, MARKER_FILE)
    const projectsDir = path.resolve(home.projectsDir)
    const guardError = (e: unknown) => new GuardError({ reason: String(e) })

    const readMarker = fs
      .readFileString(markerPath)
      .pipe(Effect.flatMap(Schema.decodeUnknownEffect(MarkerJson)), Effect.option)

    const state: Effect.Effect<GuardState, GuardError> = Effect.gen(function* () {
      if (!(yield* fs.exists(root))) return "missing" as const
      if (Option.isSome(yield* readMarker)) return "ready" as const
      const entries = yield* fs.readDirectory(root)
      return entries.length === 0 ? ("missing" as const) : ("foreign" as const)
    }).pipe(Effect.mapError(guardError))

    /** Targets of the links in `projects/`, i.e. each project's `<repo>/.agent-os`. */
    const linkTargets = fs.readDirectory(projectsDir).pipe(
      Effect.flatMap((names) =>
        Effect.forEach(names, (n) =>
          fs.readLink(path.join(projectsDir, n)).pipe(
            Effect.map((t) => path.resolve(projectsDir, t)),
            Effect.option,
          ),
        ),
      ),
      Effect.map((ts) => ts.flatMap((t) => (Option.isSome(t) ? [t.value] : []))),
      Effect.orElseSucceed((): ReadonlyArray<string> => []),
    )

    /** The real path of `p`, or of its nearest existing parent plus the rest (no symlink escape). */
    const realish = (p: string): Effect.Effect<string> =>
      fs.realPath(p).pipe(
        Effect.catch(() => {
          const parent = path.dirname(p)
          return parent === p
            ? Effect.succeed(p)
            : Effect.map(realish(parent), (rp) => path.join(rp, path.basename(p)))
        }),
      )

    const inside = (target: string, base: string) =>
      target === base || target.startsWith(base.endsWith(path.sep) ? base : base + path.sep)

    return DeviceGuard.of({
      state,

      setup: (consent) =>
        Effect.gen(function* () {
          const realHome = Option.map(ctx.userHome, (h) => path.resolve(h, ".agent-os"))
          if (
            Option.contains(ctx.nodeEnv, "test") &&
            Option.isSome(realHome) &&
            realHome.value === root
          ) {
            return yield* new RealHomeInTests({ root })
          }
          const current = yield* state
          if (current === "ready") return
          if (current === "foreign" && !consent.adoptExisting) {
            return yield* new HomeNotOurs({ root })
          }
          const now = yield* Clock.currentTimeMillis
          const marker = yield* Schema.encodeEffect(MarkerJson)({
            v: 1,
            tool: "agent-os",
            createdAt: yield* Schema.decodeUnknownEffect(Schema.DateTimeUtcFromString)(
              new Date(now).toISOString(),
            ),
            consent,
          }).pipe(Effect.mapError(guardError))
          yield* Effect.gen(function* () {
            yield* fs.makeDirectory(root, { recursive: true, mode: 0o700 })
            yield* fs.chmod(root, 0o700)
            yield* fs.writeFileString(markerPath, `${marker}\n`, { mode: 0o600 })
          }).pipe(Effect.mapError(guardError))
        }).pipe(Effect.mapError((e) => (e._tag === "SchemaError" ? guardError(e) : e))),

      ensureReady: Effect.flatMap(
        state,
        (s): Effect.Effect<void, HomeNotSetUp | HomeNotOurs> =>
          s === "ready"
            ? Effect.void
            : s === "missing"
              ? Effect.fail(new HomeNotSetUp({ root }))
              : Effect.fail(new HomeNotOurs({ root })),
      ),

      allowWrite: (target) =>
        Effect.gen(function* () {
          const real = yield* realish(path.resolve(target))
          const bases = [root, ...(yield* linkTargets)]
          for (const base of bases) {
            if (inside(real, yield* realish(base))) return
          }
          return yield* new WriteOutsideAllowed({ path: target })
        }),

      linkProject: ({ project, repo }) =>
        Effect.gen(function* () {
          const repoRoot = path.resolve(repo)
          const dir = path.join(repoRoot, PROJECT_DIR)
          const link = path.join(projectsDir, path.basename(home.projectDir(project)))
          const existing = yield* fs.readLink(link).pipe(Effect.option)
          if (Option.isSome(existing) && path.resolve(projectsDir, existing.value) !== dir) {
            return yield* new ProjectLinkTaken({ project, target: existing.value })
          }
          yield* Effect.gen(function* () {
            yield* fs.makeDirectory(dir, { recursive: true, mode: 0o700 })
            yield* fs.chmod(dir, 0o700)
            // Keep .agent-os/ out of git without touching the user's .gitignore.
            // `git rev-parse --git-path` also works when `.git` is a file (worktree, submodule).
            const excludePath = yield* git.gitPath(repoRoot, "info/exclude")
            if (Option.isSome(excludePath)) {
              const exclude = excludePath.value
              yield* fs.makeDirectory(path.dirname(exclude), { recursive: true })
              const current = yield* fs.readFileString(exclude).pipe(Effect.orElseSucceed(() => ""))
              if (!current.split("\n").some((l) => l.trim() === `/${PROJECT_DIR}/`)) {
                const sep = current === "" || current.endsWith("\n") ? "" : "\n"
                yield* fs.writeFileString(exclude, `${current}${sep}/${PROJECT_DIR}/\n`)
              }
            }
            if (Option.isNone(existing)) {
              yield* fs.makeDirectory(projectsDir, { recursive: true, mode: 0o700 })
              yield* fs.symlink(dir, link)
            }
          }).pipe(Effect.mapError(guardError))
          return dir
        }),

      unlinkProject: (project) =>
        Effect.gen(function* () {
          const link = path.join(projectsDir, path.basename(home.projectDir(project)))
          // Only a symlink is removed; a real folder there is left alone.
          if (Option.isSome(yield* fs.readLink(link).pipe(Effect.option))) {
            yield* fs.remove(link)
          }
        }).pipe(Effect.mapError(guardError)),
    })
  }),
)

/** The device guard with the git CLI for the git dir. Needs the Effect platform services. */
export const DeviceGuardLive = DeviceGuardWithGit.pipe(Layer.provide(GitCli))
