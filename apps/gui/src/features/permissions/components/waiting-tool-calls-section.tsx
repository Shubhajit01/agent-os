import type { PermissionAnswer, ProjectId } from "@agent-os/domain"
import { For, Loading, Show } from "solid-js"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button } from "@/ui/button.tsx"
import { SectionHeading } from "@/ui/page-header.tsx"
import {
  createProjectPermissions,
  type WaitingToolCall,
  waitingToolCallsOf,
} from "../api/permission-overviews.ts"
import { createToolCallAnswer } from "../stores/tool-call-answer.ts"
import { toolKindInWords } from "../utils/permission-rule-rows.ts"

const ANSWER_BUTTONS: ReadonlyArray<{ readonly answer: PermissionAnswer; readonly label: string }> =
  [
    { answer: "AllowForTask", label: "Allow for this task" },
    { answer: "AllowAlways", label: "Always allow" },
    { answer: "DenyOnce", label: "Deny" },
    { answer: "DenyAlways", label: "Always deny" },
  ]

function WaitingToolCallRow(props: { waiting: WaitingToolCall }) {
  const answer = createToolCallAnswer(props.waiting.request.id)
  const answerButtonsOff = () => {
    const tag = answer.answerState()._tag
    return tag === "Sending" || tag === "Sent"
  }
  return (
    <article class="flex flex-col gap-3 border-t border-line py-5">
      <div class="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
        <span class="inline-flex items-center gap-2 font-medium text-zinc-700">
          <ProjectIcon appearance={props.waiting.project.appearance} />
          {props.waiting.project.name}
        </span>
        <span>{toolKindInWords(props.waiting.request.toolCall.toolKind)}</span>
        <span>{props.waiting.taskTitle}</span>
        <span class="ml-auto font-medium text-amber-700">The agent waits</span>
      </div>
      <div class="flex flex-col gap-1">
        <h3 class="text-base font-medium">{props.waiting.request.toolCall.title}</h3>
        <span class="font-mono text-xs break-all text-zinc-500">
          {props.waiting.request.toolCall.subject}
        </span>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          disabled={answerButtonsOff()}
          onClick={() => answer.sendAnswer("AllowOnce")}
        >
          Allow once
        </Button>
        <For each={ANSWER_BUTTONS}>
          {(button) => (
            <Button disabled={answerButtonsOff()} onClick={() => answer.sendAnswer(button.answer)}>
              {button.label}
            </Button>
          )}
        </For>
        <Show when={answer.answerState()._tag === "SendFailed"}>
          <AlertText>The answer was not sent. Try again.</AlertText>
        </Show>
      </div>
    </article>
  )
}

/**
 * The tool calls that agents wait on, with the answer buttons; nothing when none waits. With a
 * `project`, only that project's.
 */
export function WaitingToolCallsSection(props: { project?: ProjectId }) {
  const allPermissions = createProjectPermissions()
  const permissions = () =>
    allPermissions().filter(
      (permissions) => props.project === undefined || permissions.project.id === props.project,
    )
  return (
    <Loading>
      <Show when={waitingToolCallsOf(permissions()).length > 0}>
        <section aria-labelledby="waiting-tool-calls-heading" class="flex flex-col gap-4">
          <SectionHeading id="waiting-tool-calls-heading">
            Agents wait for your answer
          </SectionHeading>
          <div class="flex flex-col border-b border-line">
            <For each={waitingToolCallsOf(permissions())} keyed={(waiting) => waiting.request.id}>
              {(waiting) => <WaitingToolCallRow waiting={waiting()} />}
            </For>
          </div>
        </section>
      </Show>
    </Loading>
  )
}
