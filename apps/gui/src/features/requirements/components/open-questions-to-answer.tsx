import type { Discussion, ProjectId } from "@agent-os/domain"
import { For, Show } from "solid-js"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button } from "@/ui/button.tsx"
import { Composer, ComposerActions, ComposerTextBox } from "@/ui/composer.tsx"
import { createQuestionAnswer } from "../stores/question-answer.ts"

function QuestionToAnswer(props: { project: ProjectId; discussion: Discussion }) {
  const answer = createQuestionAnswer(props.project, props.discussion)
  const canSend = () => answer.answerState()._tag !== "Sending" && answer.answerText().trim() !== ""
  const waitingTasks = () => props.discussion.blocks.length
  return (
    <article class="flex flex-col gap-3">
      <Show when={waitingTasks() > 0}>
        <span class="text-xs font-medium text-amber-700">
          {waitingTasks()} {waitingTasks() === 1 ? "task waits" : "tasks wait"}
        </span>
      </Show>
      <h4 class="text-base leading-snug">{props.discussion.question}</h4>
      <Composer canSend={canSend()} onSend={() => void answer.sendAnswer()}>
        <ComposerTextBox
          label="Your answer"
          placeholder="Your answer"
          value={answer.answerText()}
          onValueChange={(text) => answer.changeAnswerText(text)}
        />
        <ComposerActions>
          <Show when={answer.answerState()._tag === "SendFailed"}>
            <AlertText>The answer was not sent. Try again.</AlertText>
          </Show>
          <Button type="submit" variant="primary" class="ml-auto" disabled={!canSend()}>
            Answer
          </Button>
        </ComposerActions>
      </Composer>
    </article>
  )
}

/** The questions the agent asked on a requirement, each with its answer box; nothing when none is open. */
export function OpenQuestionsToAnswer(props: {
  project: ProjectId
  discussions: ReadonlyArray<Discussion>
}) {
  return (
    <Show when={props.discussions.length > 0}>
      <section aria-labelledby="open-questions-heading" class="flex flex-col gap-4">
        <h3 id="open-questions-heading" class="text-sm font-medium">
          Questions for you
        </h3>
        <For each={props.discussions} keyed={(discussion) => discussion.id}>
          {(discussion) => <QuestionToAnswer project={props.project} discussion={discussion()} />}
        </For>
      </section>
    </Show>
  )
}
