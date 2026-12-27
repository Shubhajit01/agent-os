import type { ProjectId } from "@agent-os/domain"
import { Show } from "solid-js"
import { CommandText } from "@/ui/command-text.tsx"
import { GuideCard, GuideCardFocus } from "@/ui/guide-card.tsx"
import { createMissingMergedCode } from "../stores/missing-merged-code.ts"
import { missingMergedCodeText, stepBeforeMergedCodeOf } from "../utils/merged-code-words.ts"

/**
 * Agent OS gets merged code into the user's folder on its own. A card when it could not: what the
 * user does first. Nothing when the folder has it all.
 */
export function MissingMergedCodeNotice(props: { project: ProjectId }) {
  const missingMergedCode = createMissingMergedCode(props.project)
  return (
    <Show when={missingMergedCode()}>
      {(missing) => {
        const step = () => stepBeforeMergedCodeOf(missing().status)
        return (
          <GuideCard>
            <GuideCardFocus>
              <div class="flex min-w-0 flex-col gap-1">
                <span class="text-sm font-medium">{missingMergedCodeText(missing().status)}</span>
                <span class="truncate font-mono text-xs text-zinc-500">{missing().folder}</span>
              </div>
              <div class="flex flex-col gap-2">
                <span class="text-sm text-zinc-600">{step().reason}</span>
                <Show when={step().command}>
                  {(command) => <CommandText command={command()} />}
                </Show>
              </div>
            </GuideCardFocus>
          </GuideCard>
        )
      }}
    </Show>
  )
}
