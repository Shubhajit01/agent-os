import { Clock, Config, Effect, FileSystem, Layer, Option, Path, Ref, Schema } from "effect"
import {
  Consent,
  DeviceGuard,
  GuardError,
  type GuardState,
  HomeNotOurs,
  HomeNotSetUp,
  RealHomeInTests,
  WriteOutsideAllowed,
} from "./DeviceGuard.ts"
import { Home } from "./Home.ts"

export const MARKER_FILE = ".agent-os-home"
export const ALLOWED_ROOTS_FILE = "allowed-roots.json"

/** `<home>/.agent-os-home`: proves that Agent OS made this folder, and records the consent. */
export const Marker = Schema.Struct({
  v: Schema.Literal(1),
  tool: Schema.Literal("agent-os"),
  createdAt: Schema.DateTimeUtcFromString,
  consent: Consent,
})
export type Marker = typeof Marker.Type

const MarkerJson = Schema.fromJsonString(Marker)
const RootsJson = Schema.fromJsonString(Schema.Array(Schema.String))

/** `NODE_ENV=test` (set by `bun test`) and the real `$HOME/.agent-os`. */
const TestContext = Config.all({
  nodeEnv: Config.String("NODE_ENV").pipe(Config.option),
  userHome: Config.String("HOME").pipe(Config.option),
})

export const DeviceGuardLive = Layer.effect(
  DeviceGuard,
  Effect.gen(function* () {
    const home = yield* Home
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const ctx = yield* TestContext.pipe(
      Effect.mapError((e) => new GuardError({ reason: String(e) })),
    )

    const root = path.resolve(home.root)
    const markerPath = path.join(root, MARKER_FILE)
    const rootsPath = path.join(root, ALLOWED_ROOTS_FILE)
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

    /** Project roots added by `allowProjectRoot`, kept in `<home>/allowed-roots.json`. */
    const loadRoots = fs.readFileString(rootsPath).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(RootsJson)),
      Effect.orElseSucceed((): ReadonlyArray<string> => []),
    )
    const projectRoots = yield* Ref.make<ReadonlyArray<string>>(yield* loadRoots)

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
          const bases = [root, ...(yield* Ref.get(projectRoots))]
          for (const base of bases) {
            if (inside(real, yield* realish(base))) return
          }
          return yield* new WriteOutsideAllowed({ path: target })
        }),

      allowProjectRoot: (projectRoot) =>
        Effect.gen(function* () {
          const resolved = path.resolve(projectRoot)
          const roots = yield* Ref.get(projectRoots)
          if (roots.includes(resolved)) return
          const next = [...roots, resolved]
          const text = yield* Schema.encodeEffect(RootsJson)(next)
          yield* fs.writeFileString(rootsPath, `${text}\n`, { mode: 0o600 })
          yield* Ref.set(projectRoots, next)
        }).pipe(Effect.mapError(guardError)),
    })
  }),
)
