import type { ProjectId } from "@agent-os/domain"
import { Effect, Fiber, Stream } from "effect"
import { type Accessor, createMemo, createSignal, onSettled } from "solid-js"
import { useDaemonClient } from "@/lib/daemon-client.ts"
import { linesOfAppOutput } from "../utils/app-output-lines.ts"

/** An app can print for days: the page keeps the end. */
const MOST_CHARACTERS_KEPT = 200_000

export interface AppOutputOnScreen {
  readonly lines: Accessor<ReadonlyArray<string>>
  /** Cuts the lines again when the width of the box changed. */
  readonly fitTo: (charactersPerLine: number) => void
}

/** What the app printed, then what it prints, while the component that made it is on the page. */
export function createAppOutputOnScreen(project: ProjectId): AppOutputOnScreen {
  const daemon = useDaemonClient()
  const [output, setOutput] = createSignal("")
  const [width, setWidth] = createSignal(80)

  const followTheOutput = daemon["project.appRunOutput"]({ project }).pipe(
    Stream.runForEach(({ text }) =>
      Effect.sync(() => {
        setOutput((before) => (before + text).slice(-MOST_CHARACTERS_KEPT))
      }),
    ),
    Effect.ignore,
  )

  onSettled(() => {
    const following = Effect.runFork(followTheOutput)
    return () => {
      Effect.runFork(Fiber.interrupt(following))
    }
  })

  return {
    lines: createMemo(() => linesOfAppOutput(output(), width())),
    fitTo: (charactersPerLine) => setWidth(Math.max(20, charactersPerLine)),
  }
}
