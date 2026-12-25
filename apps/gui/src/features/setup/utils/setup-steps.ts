/** A setup step as the page shows it: done, the one to do now, or one that waits for it. */
export type SetupStepState = "Done" | "DoNow" | "WaitsForEarlierStep"

/** The setup steps in order. Each says whether its result is there. */
export interface SetupStepResults {
  readonly homeFolder: boolean
  readonly tools: boolean
  readonly forge: boolean
  readonly codingAgent: boolean
  /** The user chose on or off: `alerts.desktop` is not `notChosen`. */
  readonly desktopAlerts: boolean
}

export const SETUP_STEP_ORDER: ReadonlyArray<keyof SetupStepResults> = [
  "homeFolder",
  "tools",
  "forge",
  "codingAgent",
  "desktopAlerts",
]

/** Each step's state: the first step with no result is the one to do now; later ones wait. */
export const setupStepStates = (
  results: SetupStepResults,
): Record<keyof SetupStepResults, SetupStepState> => {
  const firstNotDone = SETUP_STEP_ORDER.findIndex((step) => !results[step])
  return Object.fromEntries(
    SETUP_STEP_ORDER.map((step, index) => [
      step,
      results[step] ? "Done" : index === firstNotDone ? "DoNow" : "WaitsForEarlierStep",
    ]),
  ) as Record<keyof SetupStepResults, SetupStepState>
}
