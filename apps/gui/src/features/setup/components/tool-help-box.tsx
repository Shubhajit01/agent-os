import { Show } from "solid-js"
import { ButtonLink } from "@/ui/button.tsx"
import { CommandText } from "@/ui/command-text.tsx"
import type { ToolHelp } from "../utils/tool-help.ts"

/** What the user does where Agent OS cannot: an install or a start that needs admin rights. */
export function ToolHelpBox(props: { help: ToolHelp }) {
  return (
    <div class="flex flex-col gap-3">
      <p class="text-sm text-zinc-600">{props.help.steps} This page sees it by itself.</p>
      <Show when={props.help.command}>{(command) => <CommandText command={command()} />}</Show>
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
