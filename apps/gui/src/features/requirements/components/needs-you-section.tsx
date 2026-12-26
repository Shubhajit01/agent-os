import { requirementDisplayName } from "@agent-os/domain"
import { For, Show } from "solid-js"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button } from "@/ui/button.tsx"
import { Composer, ComposerActions, ComposerTextBox } from "@/ui/composer.tsx"
import { SectionHeading } from "@/ui/page-header.tsx"
import type { OpenQuestion } from "../api/requirement-overview.ts"
import { createExpandedQuestion } from "../stores/expanded-question.ts"
import { createQuestionAnswer } from "../stores/question-answer.ts"

function QuestionSource(props: { question: OpenQuestion }) {
  const waitingTasks = () => props.question.discussion.blocks.length
  return (
    <div class="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
      <span class="inline-flex items-center gap-2 font-medium text-zinc-700">
        <ProjectIcon appearance={props.question.row.project.appearance} />
        {props.question.row.project.name}
      </span>
      <span class="max-w-120 min-w-0 truncate">
        {requirementDisplayName(props.question.row.requirement)}
      </span>
      <Show when={waitingTasks() > 0}>
        <span class="ml-auto font-medium text-amber-700">
          {waitingTasks()} {waitingTasks() === 1 ? "task waits" : "tasks wait"}
        </span>
      </Show>
    </div>
  )
}

function ExpandedQuestionCard(props: { question: OpenQuestion }) {
  const answer = createQuestionAnswer(props.question.row.project.id, props.question.discussion)
  const canSend = () => answer.answerState()._tag !== "Sending" && answer.answerText().trim() !== ""
  return (
    <article class="flex flex-col gap-4 border-t border-line py-6">
      <QuestionSource question={props.question} />
      <h3 class="text-xl leading-snug font-medium tracking-tight">
        {props.question.discussion.question}
      </h3>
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

function FoldedQuestionRow(props: { question: OpenQuestion; onExpand: () => void }) {
  return (
    <article class="flex flex-wrap items-center gap-3 border-t border-line py-4">
      <ProjectIcon appearance={props.question.row.project.appearance} size={20} />
      <span class="flex min-w-0 flex-[1_1_280px] flex-col gap-0.5">
        <span class="text-sm font-medium">{props.question.discussion.question}</span>
        <span class="flex flex-wrap gap-x-3 text-xs text-zinc-500">
          <span>{props.question.row.project.name}</span>
          <span class="max-w-120 min-w-0 truncate">
            {requirementDisplayName(props.question.row.requirement)}
          </span>
        </span>
      </span>
      <Button onClick={() => props.onExpand()}>Answer</Button>
    </article>
  )
}

/** The questions the agents asked: the first one open, the others one line each. */
export function NeedsYouSection(props: { questions: ReadonlyArray<OpenQuestion> }) {
  const expanded = createExpandedQuestion()
  const isExpanded = (question: OpenQuestion) => {
    const chosen = expanded.expandedQuestionId()
    const chosenIsStillOpen = props.questions.some((q) => q.discussion.id === chosen)
    const shownInFull = chosenIsStillOpen ? chosen : props.questions[0]?.discussion.id
    return shownInFull === question.discussion.id
  }
  return (
    <Show when={props.questions.length > 0}>
      <section aria-labelledby="needs-you-heading" class="flex flex-col gap-4">
        <SectionHeading id="needs-you-heading">Needs you</SectionHeading>
        <div class="flex flex-col border-b border-line">
          <For each={props.questions} keyed={(question) => question.discussion.id}>
            {(question) => (
              <Show
                when={isExpanded(question())}
                fallback={
                  <FoldedQuestionRow
                    question={question()}
                    onExpand={() => expanded.expandQuestion(question().discussion.id)}
                  />
                }
              >
                <ExpandedQuestionCard question={question()} />
              </Show>
            )}
          </For>
        </div>
      </section>
    </Show>
  )
}
