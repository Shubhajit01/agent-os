import { GuiLauncher } from "@agent-os/daemon"
import { Console, Effect, Redacted } from "effect"
import { Command } from "effect/cli"
import { withExplain } from "../output/Explain.ts"

/** Opens the GUI: `agent-os open`, and `agent-os` with no command (D1). */
export const openGuiInBrowser = withExplain(
  Effect.gen(function* () {
    const opened = yield* (yield* GuiLauncher).openGui
    if (opened._tag === "OpenedInBrowser") {
      yield* Console.log("Agent OS is open in your browser.")
      return
    }
    yield* Console.log(
      [
        `No browser opened (${opened.reason}).`,
        "Open this link in your browser. It works once, in the next minute:",
        Redacted.value(opened.signInLink),
      ].join("\n"),
    )
  }),
)

// agent-os open
export const open = Command.make("open", {}, () => openGuiInBrowser).pipe(
  Command.withDescription("Open Agent OS in your browser. Sets up Agent OS the first time."),
)
