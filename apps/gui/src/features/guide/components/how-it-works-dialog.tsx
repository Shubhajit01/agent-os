import type { JSX } from "@solidjs/web"
import { For } from "solid-js"
import { Dialog, DialogHeader } from "@/ui/dialog.tsx"
import {
  MergedCodeDrawing,
  NeedsYourAnswerDrawing,
  SplitIntoTasksDrawing,
  TasksInCopiesDrawing,
  WriteRequirementDrawing,
} from "./how-it-works-drawings.tsx"

interface Step {
  readonly title: string
  readonly explanation: string
  readonly Drawing: () => JSX.Element
}

const STEPS: ReadonlyArray<Step> = [
  {
    title: "Say what you want",
    explanation:
      "Say it in the chat on a project's Home. A draft starts, and an agent talks with you until the requirement is clear.",
    Drawing: WriteRequirementDrawing,
  },
  {
    title: "Lock and plan",
    explanation:
      'When the requirement is clear, you press "Lock and plan". The work is split into small tasks. A task that needs another one waits for it.',
    Drawing: SplitIntoTasksDrawing,
  },
  {
    title: "Agents do the tasks",
    explanation:
      "Each agent works on its own copy of your code, so it does not disturb your work. Some tasks run at the same time.",
    Drawing: TasksInCopiesDrawing,
  },
  {
    title: "Agent OS checks and merges",
    explanation:
      'Each change becomes a pull request. Agent OS merges it when it passes the checks, and brings the code into your folder. You can choose to merge yourself. Press "Run" at the top of a project to start your app.',
    Drawing: MergedCodeDrawing,
  },
  {
    title: "You answer when asked",
    explanation:
      "When an agent needs your answer or permission, your project's Home shows it. A notice tells you when a task fails.",
    Drawing: NeedsYourAnswerDrawing,
  },
]

/** The whole way from a wish to merged code, one step and one small picture at a time. */
export function HowItWorksDialog(props: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={props.open} onClose={props.onClose}>
      <DialogHeader title="How Agent OS works" />
      <ol class="flex flex-col gap-5">
        <For each={STEPS}>
          {(step, index) => (
            <li class="flex items-center gap-4">
              <div class="flex h-20 w-32 shrink-0 items-center justify-center rounded-xl bg-zinc-50">
                <step.Drawing />
              </div>
              <div class="flex min-w-0 flex-col gap-1">
                <h3 class="font-medium">
                  {index() + 1}. {step.title}
                </h3>
                <p class="text-zinc-600">{step.explanation}</p>
              </div>
            </li>
          )}
        </For>
      </ol>
    </Dialog>
  )
}
