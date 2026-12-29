import {
  type PermissionAnswer,
  type ProjectId,
  type ProposalCard,
  type ProposedChange,
  type Requirement,
  type RequirementId,
  requirementDisplayName,
  requirementNumberText,
  type TaskId,
  type TaskInList,
  taskNumberText,
} from "@agent-os/domain"
import type { JSX } from "@solidjs/web"
import { For, Match, Show, Switch } from "solid-js"
import { InlineMarkdown, Markdown } from "@/components/markdown.tsx"
import { createProposalCardAnswering } from "@/features/chat/stores/proposal-card-answering.ts"
import {
  AUTONOMY_LEVEL_CHOICES,
  toolKindInWords,
} from "@/features/permissions/utils/permission-rule-rows.ts"
import { settingValueInWords } from "@/features/settings/utils/settings-words.ts"
import { whyItPaused } from "@/features/tasks/utils/paused-project.ts"
import { projectHomeRequirementPanelPath } from "@/lib/screen-paths.ts"
import { SETTING_NAMES } from "@/lib/setting-names.ts"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button } from "@/ui/button.tsx"
import { LinkStack, LinkStackRow } from "@/ui/link-stack.tsx"

type Change<Tag extends ProposedChange["_tag"]> = Extract<ProposedChange, { _tag: Tag }>

/** The names that a card needs. The loaded chat has them. */
interface CardNames {
  project: ProjectId
  requirements: ReadonlyArray<Requirement>
  tasks: ReadonlyArray<TaskInList>
}

const ANSWER_WORDS: Readonly<Record<PermissionAnswer, string>> = {
  AllowOnce: "Allow once",
  AllowForTask: "Allow for this task",
  AllowAlways: "Always allow",
  DenyOnce: "Deny",
  DenyAlways: "Always deny",
}

/** What the button that makes the change says. */
const actionOf = (change: ProposedChange): string => {
  switch (change._tag) {
    case "ChangeSetting":
      return "Change the setting"
    case "ChangeAutonomy":
      return "Change the level"
    case "AnswerPermissionRequest":
      return ANSWER_WORDS[change.answer]
    case "LockAndPlanRequirement":
      return "Lock and plan"
    case "ApprovePlan":
      return "Approve plan"
    case "CancelRequirement":
      return "Cancel requirement"
    case "DiscardDraft":
      return "Discard draft"
    case "RetryTask":
      return "Try again"
    case "ResumeWork":
      return "Resume"
    case "RunApp":
      return "Run the app"
  }
}

const requirementOf = (names: CardNames, id: RequirementId) =>
  names.requirements.find((requirement) => requirement.id === id)

const requirementNumberOf = (names: CardNames, id: RequirementId) => {
  const requirement = requirementOf(names, id)
  return requirement === undefined ? "the requirement" : requirementNumberText(requirement)
}

const taskNameOf = (names: CardNames, id: TaskId) => {
  const task = names.tasks.find((candidate) => candidate.id === id)
  return task === undefined ? "the task" : `${taskNumberText(task)} ${task.spec.title}`
}

function CardText(props: { children: JSX.Element }) {
  return <p class="text-sm leading-relaxed wrap-anywhere text-zinc-800">{props.children}</p>
}

function CardCode(props: { children: JSX.Element }) {
  return <code class="font-mono text-xs break-all text-zinc-600">{props.children}</code>
}

/** The requirement that the card is about. It opens the requirement's panel. */
function RequirementOfCard(props: { names: CardNames; id: RequirementId }) {
  return (
    <Show when={requirementOf(props.names, props.id)}>
      {(requirement) => (
        <LinkStack label="Requirement">
          <LinkStackRow
            href={projectHomeRequirementPanelPath(props.names.project, requirement().id)}
          >
            <span class="truncate font-medium">{requirementDisplayName(requirement())}</span>
          </LinkStackRow>
        </LinkStack>
      )}
    </Show>
  )
}

function FormList(props: { title: string; items: ReadonlyArray<string> }) {
  return (
    <Show when={props.items.length > 0}>
      <div class="flex flex-col gap-1">
        <h4 class="text-xs font-medium text-zinc-500">{props.title}</h4>
        <ul class="list-disc pl-5 text-sm wrap-anywhere text-zinc-800">
          <For each={props.items}>
            {(item) => (
              <li>
                <InlineMarkdown text={item} />
              </li>
            )}
          </For>
        </ul>
      </div>
    </Show>
  )
}

function LockAndPlanWords(props: { names: CardNames; change: Change<"LockAndPlanRequirement"> }) {
  return (
    <>
      <CardText>
        Lock {requirementNumberOf(props.names, props.change.requirement)} and plan its tasks.
      </CardText>
      <div class="text-sm leading-relaxed text-zinc-800">
        <Markdown text={props.change.structured.goal} />
      </div>
      <FormList title="Done when" items={props.change.structured.acceptanceCriteria} />
      <FormList title="Constraints" items={props.change.structured.constraints} />
      <FormList title="Out of scope" items={props.change.structured.outOfScope} />
      <RequirementOfCard names={props.names} id={props.change.requirement} />
    </>
  )
}

function RequirementWords(props: { names: CardNames; id: RequirementId; sentence: string }) {
  return (
    <>
      <CardText>{props.sentence}</CardText>
      <RequirementOfCard names={props.names} id={props.id} />
    </>
  )
}

/** What the card asks, written by code from the change. The agent gives none of these words. */
function ChangeWords(props: { names: CardNames; change: ProposedChange }) {
  const as = <Tag extends ProposedChange["_tag"]>(tag: Tag) =>
    props.change._tag === tag ? (props.change as Change<Tag>) : undefined
  const levelOf = (level: Change<"ChangeAutonomy">["newAutonomy"]) =>
    AUTONOMY_LEVEL_CHOICES.find((choice) => choice.level === level)
  return (
    <Switch>
      <Match when={as("ChangeSetting")}>
        {(change) => (
          <CardText>
            Change "{SETTING_NAMES[change().key]}" from{" "}
            {settingValueInWords(change().key, change().valueNow)} to{" "}
            {settingValueInWords(change().key, change().newValue)}.
          </CardText>
        )}
      </Match>
      <Match when={as("ChangeAutonomy")}>
        {(change) => (
          <>
            <CardText>
              Change what agents do on their own from {levelOf(change().autonomyNow)?.name} to{" "}
              {levelOf(change().newAutonomy)?.name}.
            </CardText>
            <CardText>{levelOf(change().newAutonomy)?.meaning}</CardText>
          </>
        )}
      </Match>
      <Match when={as("AnswerPermissionRequest")}>
        {(change) => (
          <>
            <CardText>
              Answer the agent of {taskNameOf(props.names, change().task)}.{" "}
              {toolKindInWords(change().toolCall.toolKind)}: {change().toolCall.title}
            </CardText>
            <CardCode>{change().toolCall.subject}</CardCode>
          </>
        )}
      </Match>
      <Match when={as("LockAndPlanRequirement")}>
        {(change) => <LockAndPlanWords names={props.names} change={change()} />}
      </Match>
      <Match when={as("ApprovePlan")}>
        {(change) => (
          <RequirementWords
            names={props.names}
            id={change().requirement}
            sentence={`Approve the plan of ${requirementNumberOf(props.names, change().requirement)}.`}
          />
        )}
      </Match>
      <Match when={as("CancelRequirement")}>
        {(change) => (
          <RequirementWords
            names={props.names}
            id={change().requirement}
            sentence={`Cancel ${requirementNumberOf(props.names, change().requirement)}. Its unfinished tasks are discarded.`}
          />
        )}
      </Match>
      <Match when={as("DiscardDraft")}>
        {(change) => (
          <RequirementWords
            names={props.names}
            id={change().requirement}
            sentence={`Discard the draft ${requirementNumberOf(props.names, change().requirement)}.`}
          />
        )}
      </Match>
      <Match when={as("RetryTask")}>
        {(change) => <CardText>Try {taskNameOf(props.names, change().task)} again.</CardText>}
      </Match>
      <Match when={as("ResumeWork")}>
        {(change) => (
          <CardText>
            Resume the work.{" "}
            {whyItPaused(change().reason, (id) => {
              const task = props.names.tasks.find((candidate) => candidate.id === id)
              return task === undefined ? undefined : taskNumberText(task)
            })}
          </CardText>
        )}
      </Match>
      <Match when={as("RunApp")}>
        {(change) => (
          <>
            <CardText>Run the app with this command.</CardText>
            <CardCode>{change().command}</CardCode>
          </>
        )}
      </Match>
    </Switch>
  )
}

const ANSWERED_WORDS: Readonly<Record<ProposalCard["status"]["_tag"], string>> = {
  WaitingForUser: "",
  ChangeMade: "Done",
  DeclinedByUser: "Declined",
  OutOfDate: "This changed before you answered. Nothing was done.",
}

/** A change that the agent proposed: what it is, and the click that makes it. */
export function ProposalCardMessage(props: CardNames & { card: ProposalCard }) {
  const answering = createProposalCardAnswering(() => props.card)
  const card = answering.shownCard
  return (
    <article
      aria-label="Proposed change"
      class="flex max-w-[86%] flex-col items-start gap-3 rounded-xl border border-zinc-200 p-4"
    >
      <ChangeWords names={props} change={card().change} />
      <Show
        when={card().status._tag === "WaitingForUser"}
        fallback={<p class="text-xs text-zinc-500">{ANSWERED_WORDS[card().status._tag]}</p>}
      >
        <div class="flex flex-wrap items-center gap-2">
          <Button busy={answering.isAnswering()} onClick={() => answering.makeTheChange()}>
            {actionOf(card().change)}
          </Button>
          <Button
            variant="quiet"
            busy={answering.isAnswering()}
            onClick={() => answering.declineTheChange()}
          >
            Not now
          </Button>
        </div>
      </Show>
      <Show when={answering.failure()}>{(reason) => <AlertText>{reason()}</AlertText>}</Show>
    </article>
  )
}
