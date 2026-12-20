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

// agent-os config set <key> <value>
const set = Command.make(
  "set",
  { key: Argument.Literals("key", SettingKey.literals), value: Argument.String("value") },
  ({ key, value }) =>
    withExplain(
      Effect.gen(function* () {
        const settings = yield* (yield* DaemonClient).settingsSet(key, value)
        yield* Console.log(`Set ${key} = ${settings[key]}.`)
      }),
    ),
).pipe(Command.withDescription("Change a setting of this device, such as execution.parallel."))

// agent-os config: the settings
export const config = Command.make("config", {}, () => showSettings).pipe(
  Command.withDescription("Show the settings of this device."),
  Command.withSubcommands([set]),
)
