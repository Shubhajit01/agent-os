const MOST_STEPS = 4

const ROUND_STEPS = [1, 2, 2.5, 5, 10]

/** The smallest round step (1, 2, 2.5 or 5 times a power of ten) that reaches `largest` in time. */
const roundStepTo = (largest: number, smallestStep: number) => {
  const exactStep = largest / MOST_STEPS
  const power = 10 ** Math.floor(Math.log10(exactStep))
  const step = power * (ROUND_STEPS.find((round) => round * power >= exactStep) ?? 10)
  return Math.max(step, smallestStep)
}

export interface ChartScale {
  readonly step: number
  /** The amounts that get a line, from zero to the top of the chart. */
  readonly lines: ReadonlyArray<number>
  readonly top: number
}

/**
 * Round amounts from zero to at least `largest`. `smallestStep` is 1 for things that have no
 * halves, such as tokens.
 */
export const chartScaleTo = (largest: number, smallestStep = 0): ChartScale => {
  const step = largest > 0 ? roundStepTo(largest, smallestStep) : 1
  const stepCount = Math.max(1, Math.ceil(largest / step - 1e-9))
  const lines = Array.from({ length: stepCount + 1 }, (_, index) =>
    Number((index * step).toPrecision(12)),
  )
  return { step, lines, top: stepCount * step }
}

const MOST_BAR_LABELS = 8

/** Which of `barCount` bars get a label: the last one, and others with the same space between. */
export const barHasLabel = (index: number, barCount: number): boolean => {
  const barsPerLabel = barCount <= 12 ? 1 : Math.ceil(barCount / MOST_BAR_LABELS)
  return (barCount - 1 - index) % barsPerLabel === 0
}
