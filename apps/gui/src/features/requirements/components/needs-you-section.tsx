import { For, Show } from "solid-js"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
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
      <span>Question · {props.question.row.requirement.text}</span>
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
  const textareaId = () => `answer-${props.question.discussion.id}`
  return (
    <article class="flex flex-col gap-4 border-t border-line py-6">
      <QuestionSource question={props.question} />
      <h3 class="text-xl leading-snug font-medium tracking-tight">
        {props.question.discussion.question}
      </h3>
      <form
        class="flex flex-col gap-2 rounded-2xl border border-zinc-200 px-4 pt-4 pb-2"
        onSubmit={(event) => {
          event.preventDefault()
          void answer.sendAnswer()
        }}
      >
        <label for={textareaId()} class="sr-only">
          Your answer
        </label>
        <textarea
          id={textareaId()}
          rows={2}
          placeholder="Your answer"
          class="resize-none bg-transparent text-sm outline-none"
          value={answer.answerText()}
          onInput={(event) => answer.changeAnswerText(event.currentTarget.value)}
        />
        <div class="flex items-center gap-2">
          <Show when={answer.answerState()._tag === "SendFailed"}>
            <span class="text-xs text-red-700" role="alert">
              The answer was not sent. Try again.
            </span>
          </Show>
          <span class="grow" />
          <button
            type="submit"
            class="h-8 rounded-lg bg-zinc-900 px-3 text-sm font-medium text-white disabled:opacity-50"
            disabled={answer.answerState()._tag === "Sending" || answer.answerText().trim() === ""}
          >
            Answer
          </button>
        </div>
      </form>
    </article>
  )
}

function FoldedQuestionRow(props: { question: OpenQuestion; onExpand: () => void }) {
  return (
    <article class="flex flex-wrap items-center gap-3 border-t border-line py-4">
      <ProjectIcon appearance={props.question.row.project.appearance} size={20} />
      <span class="flex min-w-0 flex-[1_1_280px] flex-col gap-0.5">
        <span class="text-sm font-medium">{props.question.discussion.question}</span>
        <span class="text-xs text-zinc-500">
          {props.question.row.project.name} · {props.question.row.requirement.text}
        </span>
      </span>
      <button
        type="button"
        class="h-8 rounded-lg border border-zinc-200 bg-white px-3 text-sm hover:bg-zinc-50"
        onClick={() => props.onExpand()}
      >
        Answer
      </button>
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
        <h2 id="needs-you-heading" class="text-xl font-semibold tracking-tight">
          Needs you
        </h2>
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
