import { DaemonClient } from "@agent-os/daemon"
import { type DeviceSettings, SettingKey } from "@agent-os/domain"
import { Console, Effect } from "effect"
import { Argument, Command } from "effect/cli"
import { withExplain } from "../output/Explain.ts"

/** One `key = value` line per setting. */
export const settingsText = (settings: DeviceSettings) =>
  SettingKey.literals.map((key) => `${key} = ${settings[key]}`).join("\n")

const showSettings = withExplain(
  Effect.gen(function* () {
    yield* Console.log(settingsText(yield* (yield* DaemonClient).settingsGet))
  }),
)

// agent-os settings set <key> <value>
const set = Command.make(
  "set",
  { key: Argument.Literals("key", SettingKey.literals), value: Argument.String("value") },
  ({ key, value }) =>
    withExplain(
      Effect.gen(function* () {
        const changedSettings = yield* (yield* DaemonClient).settingsSet(key, value)
        yield* Console.log(`Set ${key} = ${changedSettings[key]}.`)
      }),
    ),
).pipe(Command.withDescription("Change a setting of this device, such as execution.parallel."))

// agent-os settings: the settings
export const settings = Command.make("settings", {}, () => showSettings).pipe(
  Command.withDescription("Show the settings of this device."),
  Command.withSubcommands([set]),
)
