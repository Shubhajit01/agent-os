import type { JSX } from "@solidjs/web"
import { AgentOsMark } from "@/components/agent-os-mark.tsx"
import { ColorGlow } from "@/ui/color-glow.tsx"

/** What the color panel says: one fact that helps on this page. */
export interface ColorPanelMessage {
  readonly title: string
  readonly text: string
}

export const WHAT_AGENT_OS_DOES: ColorPanelMessage = {
  title: "Describe what you want to build",
  text: "Agent OS makes a plan with tasks. Coding agents do the tasks on this computer.",
}

export const WORK_IS_SAVED: ColorPanelMessage = {
  title: "Your work is saved on this computer",
  text: "Tasks that did not finish start again when Agent OS runs.",
}

/**
 * A page without the sidebar: a panel with an indigo glow and a short message on the left, the page on
 * the right. The panel stays in place while the page scrolls; a narrow window shows only the page.
 */
export function PageBesideColorPanel(props: {
  message: ColorPanelMessage
  /** `top` for a page that grows and shrinks, so that its title does not move. */
  contentPlace?: "middle" | "top"
  isBusy?: boolean
  children: JSX.Element
}) {
  return (
    <div class="grid min-h-screen w-full lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <aside class="sticky top-0 hidden h-screen p-3 lg:block">
        <ColorGlow class="flex h-full flex-col items-center justify-center gap-4 rounded-2xl border border-line px-12 text-center">
          <p class="max-w-100 text-3xl leading-tight font-medium tracking-tight text-balance">
            {props.message.title}
          </p>
          <p class="max-w-80 text-base text-balance text-zinc-700">{props.message.text}</p>
        </ColorGlow>
      </aside>
      <main
        class={[
          "mx-auto flex w-full max-w-160 flex-col gap-8 px-8",
          props.contentPlace === "top" ? "pt-12 pb-4" : "justify-center py-16",
        ]}
        aria-busy={props.isBusy ? "true" : undefined}
      >
        <AgentOsMark size="large" />
        {props.children}
      </main>
    </div>
  )
}
