import type { DaemonLogEntry } from "@agent-os/domain"
import { Effect, Fiber, Stream } from "effect"
import { type Accessor, createSignal, onSettled } from "solid-js"
import { useDaemonClient } from "@/lib/daemon-client.ts"
import { type LogLine, linesOfLogEntry } from "../utils/log-lines.ts"

export type DaemonLogState =
  | { readonly _tag: "ReadingKeptEntries" }
  | { readonly _tag: "Following" }
  | { readonly _tag: "LogUnavailable" }

export interface DaemonLogOnScreen {
  readonly lineCount: Accessor<number>
  readonly lineAt: (index: number) => LogLine | undefined
  readonly logState: Accessor<DaemonLogState>
  /** Cuts every entry again when the width of the log changed. */
  readonly fitTo: (charactersPerLine: number) => void
}

/**
 * The daemon's log as lines that fit the screen: what the log still has, then new lines as they
 * come (`daemon.logs`). It follows the log only while the component that made it is on the page.
 * A new entry adds its own lines and leaves the others as they are, so a long log stays fast.
 */
export function createDaemonLogOnScreen(): DaemonLogOnScreen {
  const daemon = useDaemonClient()
  const [logState, setLogState] = createSignal<DaemonLogState>({ _tag: "ReadingKeptEntries" })
  const [shownLines, setShownLines] = createSignal<{
    readonly all: ReadonlyArray<LogLine>
    readonly count: number
  }>({ all: [], count: 0 })
  const entries: Array<DaemonLogEntry> = []
  let lines: Array<LogLine> = []
  let width: number | undefined

  const showLines = () => setShownLines({ all: lines, count: lines.length })

  const addLinesOf = (newEntries: ReadonlyArray<DaemonLogEntry>) => {
    if (width === undefined) return
    for (const entry of newEntries) lines.push(...linesOfLogEntry(entry, width))
    showLines()
  }

  const fitTo = (charactersPerLine: number) => {
    if (charactersPerLine === width) return
    width = charactersPerLine
    lines = []
    addLinesOf(entries)
  }

  const followTheLog = daemon["daemon.logs"]().pipe(
    Stream.runForEach((newEntries) =>
      Effect.sync(() => {
        for (const entry of newEntries) entries.push(entry)
        addLinesOf(newEntries)
        setLogState({ _tag: "Following" })
      }),
    ),
    Effect.catchCause(() =>
      Effect.sync(() => {
        setLogState({ _tag: "LogUnavailable" })
      }),
    ),
  )

  onSettled(() => {
    const following = Effect.runFork(followTheLog)
    return () => {
      Effect.runFork(Fiber.interrupt(following))
    }
  })

  return {
    lineCount: () => shownLines().count,
    lineAt: (index) => shownLines().all[index],
    logState,
    fitTo,
  }
}
