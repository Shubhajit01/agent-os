import { Config, Effect, FileSystem, Layer, Option, Path } from "effect"
import { Home } from "./Home.ts"

/** `AGENT_OS_HOME` when set (made absolute), else `$HOME/.agent-os`. */
export const resolveHomeRoot = Effect.gen(function* () {
  const path = yield* Path.Path
  const override = yield* Config.String("AGENT_OS_HOME").pipe(Config.option)
  if (Option.isSome(override) && override.value.trim() !== "") {
    return path.resolve(override.value)
  }
  const userHome = yield* Config.String("HOME")
  return path.join(userHome, ".agent-os")
})

/** The paths of a home at `root`. Pure: touches no file. */
export const makeHome = (root: string) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    return Home.of({
      root,
      socketPath: path.join(root, "daemon.sock"),
      pidPath: path.join(root, "daemon.pid"),
      logPath: path.join(root, "daemon.log"),
      projectDir: (project) => path.join(root, project),
    })
  })

/**
 * Home at a given folder. Makes the folder if needed and sets it to mode 0700,
 * because it will hold the device key and forge tokens. Use it in tests with a temp folder.
 */
export const HomeAt = (root: string) =>
  Layer.effect(
    Home,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* makeHome(root)
      yield* fs.makeDirectory(home.root, { recursive: true, mode: 0o700 })
      yield* fs.chmod(home.root, 0o700)
      return home
    }),
  )

/** Home from the environment: `AGENT_OS_HOME`, else `~/.agent-os`. */
export const HomeLive = Layer.unwrap(Effect.map(resolveHomeRoot, HomeAt))
