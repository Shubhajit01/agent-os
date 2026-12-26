import { Show } from "solid-js"
import { ButtonLink } from "@/ui/button.tsx"
import type { ToolHelp } from "../utils/tool-help.ts"

/** What the user does where Agent OS cannot: an install or a start that needs admin rights. */
export function ToolHelpBox(props: { help: ToolHelp }) {
  return (
    <div class="flex flex-col gap-3">
      <p class="text-sm text-zinc-600">{props.help.steps} This page sees it by itself.</p>
      <Show when={props.help.command}>
        {(command) => (
          <code class="self-start rounded-lg bg-zinc-50 px-3 py-2 font-mono text-xs text-zinc-700 select-all">
            {command()}
          </code>
        )}
      </Show>
      <Show when={props.help.officialPage}>
        {(page) => (
          <div>
            <ButtonLink href={page().href} opensNewTab>
              {page().label}
            </ButtonLink>
          </div>
        )}
      </Show>
    </div>
  )
}
