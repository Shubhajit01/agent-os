import { Config, Effect, Layer, Option, Path } from "effect"
import { Home } from "../Home.ts"

/** `AGENT_OS_HOME` when set (made absolute), else `$HOME/.agent-os`. */
export const resolveHomeRoot = Effect.gen(function* () {
  const path = yield* Path.Path
  const override = yield* Config.String("AGENT_OS_HOME").pipe(Config.option)
  if (Option.isSome(override) && override.value.trim() !== "") {
    return path.resolve(override.value)
  }
  // biome-ignore lint/plugin/no-real-home: Home is the one place that resolves $HOME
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
      projectsDir: path.join(root, "projects"),
      projectFile: (project) => path.join(root, "projects", `${project}.json`),
    })
  })

/**
 * Home at a given folder. Computes paths only: it never creates or writes anything
 * (device guard rule 1). `DeviceGuard.setup` makes the folder after the user agrees.
 */
export const HomeAt = (root: string) => Layer.effect(Home, makeHome(root))

/** Home from the environment: `AGENT_OS_HOME`, else `~/.agent-os`. */
export const HomeLive = Layer.unwrap(Effect.map(resolveHomeRoot, HomeAt))
