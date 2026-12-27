import { For, Show } from "solid-js"
import {
  cutTextAtNumbers,
  type WorkNumberLink as LinkOfWorkNumber,
  type WorkNumberLinks,
} from "@/lib/work-number-links.ts"

/** The number of a requirement or a task, as a link to it. Its name shows on hover. */
export function WorkNumberLink(props: { number: string; link: LinkOfWorkNumber }) {
  return (
    <a
      href={props.link.href}
      title={props.link.name}
      class="focus-ring rounded-sm font-medium whitespace-nowrap underline decoration-current/30 underline-offset-3 hover:decoration-current"
    >
      {props.number}
    </a>
  )
}

/** A sentence in which each number, such as TASK-12, is a link to that requirement or task. */
export function TextWithNumberLinks(props: { text: string; links: WorkNumberLinks }) {
  return (
    <For each={cutTextAtNumbers(props.text, props.links)} keyed={false}>
      {(piece) => (
        <Show when={piece().link} fallback={piece().text}>
          {(link) => <WorkNumberLink number={piece().text} link={link()} />}
        </Show>
      )}
    </For>
  )
}
