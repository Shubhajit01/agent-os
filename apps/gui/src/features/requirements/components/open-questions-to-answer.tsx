import type { Discussion, ProjectId, RequirementId } from "@agent-os/domain"
import { For, Show } from "solid-js"
import { InlineMarkdown } from "@/components/markdown.tsx"
import { ComposerFrame, ShortReply } from "@/ui/composer.tsx"
import { createQuestionAnswers, type QuestionAnswers } from "../stores/question-answers.ts"

function QuestionToAnswer(props: { discussion: Discussion; answers: QuestionAnswers }) {
  const answerText = () => props.answers.answerTextOf(props.discussion.id)
  const waitingTasks = () => props.discussion.blocks.length
  return (
    <article class="flex flex-col gap-2 px-3 pt-2.5 pb-3">
      <div class="flex items-baseline gap-3">
        <h4 class="text-sm leading-5 text-zinc-800">
          <InlineMarkdown text={props.discussion.question} />
        </h4>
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
        value={answerText()}
        onValueChange={(text) => props.answers.changeAnswerText(props.discussion.id, text)}
        canSend={answerText().trim() !== ""}
        onSend={() => props.answers.sendAnswer(props.discussion.id)}
      />
    </article>
  )
}

/**
 * The questions the agent asked on a requirement, right above the box at the bottom of the chat,
 * each with a short answer box. Nothing when none is open.
 */
export function OpenQuestionsToAnswer(props: {
  project: ProjectId
  requirement: RequirementId
  discussions: ReadonlyArray<Discussion>
}) {
  const answers = createQuestionAnswers(props.project, props.requirement)
  return (
    <Show when={props.discussions.length > 0}>
      <section aria-labelledby="open-questions-heading">
        <ComposerFrame
          class="max-h-80 overflow-y-auto"
          context={<h3 id="open-questions-heading">Questions for you</h3>}
        >
          <div class="flex flex-col divide-y divide-zinc-200/70">
            <For each={props.discussions} keyed={(discussion) => discussion.id}>
              {(discussion) => <QuestionToAnswer discussion={discussion()} answers={answers} />}
            </For>
          </div>
        </ComposerFrame>
      </section>
    </Show>
  )
}
