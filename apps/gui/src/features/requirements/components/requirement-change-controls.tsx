import type { JSX } from "@solidjs/web"
import { Match, Show, Switch } from "solid-js"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button } from "@/ui/button.tsx"
import {
  Composer,
  ComposerActions,
  ComposerFrame,
  ComposerSendButton,
  ComposerTextBox,
} from "@/ui/composer.tsx"
import { InfoTip } from "@/ui/info-tip.tsx"
import type { CancellingState, RequirementCancelling } from "../stores/requirement-cancelling.ts"
import type { RequirementReplacement } from "../stores/requirement-replacement.ts"

/**
 * In the place of the chat box once the requirement is locked: say what should change. That
 * adds a new draft, which replaces this requirement when the user locks it.
 */
export function ChangeRequirementBox(props: {
  replacement: RequirementReplacement
  /** The agent, its model and effort, at the start of the box's actions. */
  agentModelAndEffort?: JSX.Element
}) {
  const adding = () => props.replacement.replacementState()._tag === "AddingTheReplacement"
  return (
    <div class="flex flex-col gap-2">
      <Show when={props.replacement.replacementState()} keyed>
        {(state) => (
          <Show when={state._tag === "ReplacementFailed" && state.reason}>
            {(reason) => <AlertText>The change was not added: {reason()}</AlertText>}
          </Show>
        )}
      </Show>
      <ComposerFrame>
        <Composer
          canSend={!adding() && props.replacement.changeText().trim() !== ""}
          onSend={() => props.replacement.addReplacement()}
        >
          <ComposerTextBox
            label="What should change"
            placeholder="Say what should change…"
            value={props.replacement.changeText()}
            onValueChange={(text) => props.replacement.writeChangeText(text)}
            enterSends
          />
          <ComposerActions>
            {props.agentModelAndEffort}
            <InfoTip
              label="changing a requirement"
              text="A locked requirement does not change. This adds a new draft, which replaces it when you lock the draft."
            />
            <ComposerSendButton />
          </ComposerActions>
        </Composer>
      </ComposerFrame>
    </div>
  )
}

const reasonOfFailedCancel = (state: CancellingState) =>
  state._tag === "CancelFailed" ? state.reason : ""

const cancelledInWords = (state: CancellingState) => {
  const count = state._tag === "Cancelled" ? state.discardedTaskCount : 0
  return `Cancelled. ${count} unfinished ${count === 1 ? "task was" : "tasks were"} discarded; merged work stays.`
}

/** "Cancel requirement", then a yes that says what it discards. */
export function CancelRequirementControls(props: { cancelling: RequirementCancelling }) {
  const state = () => props.cancelling.cancellingState()
  return (
    <Switch>
      <Match when={state()._tag === "NotAsked"}>
        <Button variant="danger" onClick={() => props.cancelling.askToCancel()}>
          Cancel requirement
        </Button>
      </Match>
      <Match when={state()._tag === "WaitingForYes" || state()._tag === "Cancelling"}>
        <section class="flex flex-col gap-2" aria-label="Cancel this requirement?">
          <p class="text-sm">Cancel this requirement?</p>
          <p class="text-xs text-zinc-600">
            Agents stop its unfinished tasks and they are discarded. Merged work stays.
          </p>
          <div class="flex gap-2">
            <Button variant="outline" onClick={() => props.cancelling.keepRequirement()}>
              Keep it
            </Button>
            <Button
              variant="danger"
              disabled={state()._tag === "Cancelling"}
              onClick={() => props.cancelling.cancelRequirement()}
            >
              Cancel requirement
            </Button>
          </div>
        </section>
      </Match>
      <Match when={state()._tag === "Cancelled"}>
        <p class="text-sm text-zinc-600" role="status">
          {cancelledInWords(state())}
        </p>
      </Match>
      <Match when={state()._tag === "CancelFailed"}>
        <AlertText>Not cancelled: {reasonOfFailedCancel(state())}</AlertText>
        <Button variant="danger" onClick={() => props.cancelling.cancelRequirement()}>
          Cancel requirement
        </Button>
      </Match>
    </Switch>
  )
}
