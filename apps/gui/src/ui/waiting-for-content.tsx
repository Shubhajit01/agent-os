/**
 * In the place of content that is not there yet: nothing, so nothing flashes. Only when the answer
 * takes more than 1 s, a thin line moves at the top of the window, one for all parts that wait.
 * `class` keeps the space of the content, where the parts around it would move. A screen reader
 * hears `label`.
 */
export function WaitingForContent(props: { label: string; class?: string }) {
  return (
    <div role="status" aria-label={props.label} class={props.class}>
      <span aria-hidden="true" class="late-line" />
    </div>
  )
}
