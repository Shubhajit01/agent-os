import { Show } from "solid-js"
import { Button, ButtonLink } from "@/ui/button.tsx"
import {
  type ComputerSystem,
  type ToolWithInstallHelp,
  toolInstallHelp,
} from "../utils/tool-install-help.ts"

const TOOL_NAME: Record<ToolWithInstallHelp, string> = { git: "git", docker: "Docker" }

/**
 * How to install a missing tool on this computer, and "Check again". Agent OS does not install it
 * itself: the install needs admin rights, and Agent OS never asks for more rights.
 */
export function ToolInstallHelpBox(props: {
  tool: ToolWithInstallHelp
  system: ComputerSystem
  why?: string
  onCheckAgain: () => void
}) {
  const help = () => toolInstallHelp(props.tool, props.system)
  return (
    <section class="flex flex-col gap-3" aria-label={`Install ${TOOL_NAME[props.tool]}`}>
      <div class="flex flex-col gap-1">
        <p class="text-sm font-medium">{TOOL_NAME[props.tool]} is not on this computer</p>
        <p class="text-sm text-zinc-600">
          {props.why === undefined ? help().steps : `${props.why} ${help().steps}`}
        </p>
      </div>
      <Show when={help().command}>
        {(command) => (
          <code class="self-start rounded-lg bg-zinc-50 px-3 py-2 font-mono text-xs text-zinc-700 select-all">
            {command()}
          </code>
        )}
      </Show>
      <div class="flex items-center gap-2">
        <ButtonLink variant="outline" href={help().officialPage.href} opensNewTab>
          {help().officialPage.label}
        </ButtonLink>
        <Button variant="quiet" onClick={() => props.onCheckAgain()}>
          Check again
        </Button>
      </div>
    </section>
  )
}
