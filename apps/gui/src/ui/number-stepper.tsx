import {
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
} from "@ui-sdk/solid/number-input"
import { createSignal } from "solid-js"

/** The number while the user types or holds a button; else the saved number. */
const createNumberBeforeCommit = (savedNumber: () => number) => {
  const [number, setNumber] = createSignal<number | null>(savedNumber)
  return { number, setNumber, goBackToSavedNumber: () => setNumber(savedNumber()) }
}

const STEP_BUTTON = "focus-ring size-8 rounded-lg data-disabled:opacity-50"

/** A small whole number with a minus and a plus button. The user can also type it. */
export function NumberStepper(props: {
  label: string
  value: number
  min: number
  disabled?: boolean
  /**
   * Runs once the user is done: a button let go, Enter, or the focus gone. Then the stepper shows
   * `value` again, so the caller gives the new number in `value` at once, while it saves it.
   */
  onValueCommit: (value: number) => void
}) {
  const beforeCommit = createNumberBeforeCommit(() => props.value)
  return (
    <NumberInput
      min={props.min}
      smallStep={1}
      value={beforeCommit.number()}
      disabled={props.disabled ?? false}
      onValueChange={(value) => beforeCommit.setNumber(value)}
      onValueCommit={(value) => {
        if (value !== null && value !== props.value) props.onValueCommit(value)
        beforeCommit.goBackToSavedNumber()
      }}
    >
      <NumberInputGroup class="inline-flex h-8 items-center rounded-lg border border-zinc-200 focus-within:border-zinc-400">
        <NumberInputDecrement aria-label="Fewer" class={STEP_BUTTON}>
          −
        </NumberInputDecrement>
        <NumberInputControl
          aria-label={props.label}
          class="w-6 bg-transparent text-center text-sm tabular-nums outline-none"
        />
        <NumberInputIncrement aria-label="More" class={STEP_BUTTON}>
          +
        </NumberInputIncrement>
      </NumberInputGroup>
    </NumberInput>
  )
}
