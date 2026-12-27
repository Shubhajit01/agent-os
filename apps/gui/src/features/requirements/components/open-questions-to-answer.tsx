import type { Discussion, ProjectId } from "@agent-os/domain"
import { For, Show } from "solid-js"
import { AlertText } from "@/ui/alert-text.tsx"
import { ShortReply } from "@/ui/composer.tsx"
import { createQuestionAnswer } from "../stores/question-answer.ts"

function QuestionToAnswer(props: { project: ProjectId; discussion: Discussion }) {
  const answer = createQuestionAnswer(props.project, props.discussion)
  const canSend = () => answer.answerState()._tag !== "Sending" && answer.answerText().trim() !== ""
  const waitingTasks = () => props.discussion.blocks.length
  return (
    <article class="flex flex-col gap-2 px-3 pt-2.5 pb-3">
      <div class="flex items-baseline gap-3">
        <h4 class="text-sm leading-5 text-zinc-800">{props.discussion.question}</h4>
        <Show when={waitingTasks() > 0}>
          <span class="ml-auto shrink-0 text-xs font-medium text-amber-700">
            {waitingTasks()} {waitingTasks() === 1 ? "task waits" : "tasks wait"}
          </span>
        </Show>
      </div>
      <ShortReply
        label="Your answer"
        placeholder="Your answer"
        sendLabel="Answer"
        value={answer.answerText()}
        onValueChange={(text) => answer.changeAnswerText(text)}
        canSend={canSend()}
        onSend={() => void answer.sendAnswer()}
      />
      <Show when={answer.answerState()._tag === "SendFailed"}>
        <AlertText>The answer was not sent. Try again.</AlertText>
      </Show>
    </article>
  )
}

/**
 * The questions the agent asked on a requirement, right above the box at the bottom of the chat,
 * each with a short answer box. Nothing when none is open.
 */
export function OpenQuestionsToAnswer(props: {
  project: ProjectId
  discussions: ReadonlyArray<Discussion>
}) {
  return (
    <Show when={props.discussions.length > 0}>
      <section
        aria-labelledby="open-questions-heading"
        class="flex max-h-80 flex-col overflow-y-auto rounded-[22px] border border-zinc-200/80 bg-zinc-100/70 p-1"
      >
        <h3 id="open-questions-heading" class="flex h-8 items-center px-3 text-sm text-zinc-600">
          Questions for you
        </h3>
        <div class="flex flex-col divide-y divide-zinc-200/70">
          <For each={props.discussions} keyed={(discussion) => discussion.id}>
            {(discussion) => <QuestionToAnswer project={props.project} discussion={discussion()} />}
          </For>
        </div>
      </section>
    </Show>
  )
}
