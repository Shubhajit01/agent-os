import type { JSX } from "@solidjs/web"
import { Show } from "solid-js"
import type { SolarIconName } from "@/assets/icons/solar-icons.ts"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button } from "@/ui/button.tsx"
import { SectionHeading } from "@/ui/page-header.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import type { Confirmation } from "../stores/confirmation.ts"
import type { SettingsChange, SettingsChangeState } from "../stores/settings-change.ts"

/** One section of a settings page, with its heading and an optional line under it. */
export function SettingsSection(props: {
  title: string
  description?: string
  children: JSX.Element
}) {
  return (
    <section aria-label={props.title} class="flex flex-col gap-4">
      <div class="flex flex-col gap-1">
        <SectionHeading>{props.title}</SectionHeading>
        <Show when={props.description}>
          <p class="text-sm text-zinc-600">{props.description}</p>
        </Show>
      </div>
      <div class="flex flex-col">{props.children}</div>
    </section>
  )
}

/** One setting: its name, what it is for, its value, and the controls that change it. */
export function SettingRow(props: {
  name: string
  icon?: JSX.Element
  description?: string
  value?: JSX.Element
  children?: JSX.Element
}) {
  return (
    <div class="flex min-h-14 flex-wrap items-center gap-4 border-t border-zinc-100 py-2">
      <div class="flex min-w-0 flex-[1_1_240px] flex-col gap-0.5">
        <span class="flex items-center gap-2 text-sm font-medium">
          {props.icon}
          {props.name}
        </span>
        <Show when={props.description}>
          <span class="text-sm text-zinc-500">{props.description}</span>
        </Show>
      </div>
      <Show when={props.value}>
        <span class="flex min-w-0 items-center gap-3 text-sm text-zinc-600">{props.value}</span>
      </Show>
      {props.children}
    </div>
  )
}

/**
 * An action that asks once more before it runs: the second press shows `askAgain`. `danger` (red)
 * for what removes something, `outline` for a stop that the user can undo.
 */
export function ConfirmedButton(props: {
  confirmation: Confirmation
  confirmationKey: string
  label: string
  askAgain: string
  onConfirmed: () => void
  change: SettingsChange
  variant: "danger" | "outline"
  icon?: SolarIconName
}) {
  return (
    <Button
      variant={props.variant}
      busy={props.change.changeState()._tag === "Saving"}
      onClick={() => props.confirmation.press(props.confirmationKey, props.onConfirmed)}
    >
      <Show when={props.icon}>{(icon) => <SolarIcon name={icon()} size={16} />}</Show>
      {props.confirmation.waitingForSecondPress() === props.confirmationKey
        ? props.askAgain
        : props.label}
    </Button>
  )
}

const reasonOfFailedSave = (state: SettingsChangeState) =>
  state._tag === "SaveFailed" ? state.reason : undefined

/** Says why the last change on a settings page was not saved. Shows nothing before that. */
export function ChangeNotSavedAlert(props: { change: SettingsChange }) {
  return (
    <Show when={reasonOfFailedSave(props.change.changeState())}>
      {(reason) => <AlertText>The change was not saved: {reason()}</AlertText>}
    </Show>
  )
}
