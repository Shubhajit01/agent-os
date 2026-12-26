/**
 * Three dots that jump one after the other: someone is writing. Put it after the text that says who
 * writes, because screen readers skip the dots.
 */
export function WritingDots() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
      <circle class="writing-dot" cx="4" cy="12" r="3" />
      <circle class="writing-dot [animation-delay:100ms]" cx="12" cy="12" r="3" />
      <circle class="writing-dot [animation-delay:200ms]" cx="20" cy="12" r="3" />
    </svg>
  )
}
