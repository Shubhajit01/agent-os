import type { JSX } from "@solidjs/web"
import { Button as UnstyledButton } from "@ui-sdk/solid/button"
import { Textarea as UnstyledTextarea } from "@ui-sdk/solid/textarea"
import { type Accessor, createContext, Show, useContext } from "solid-js"

const ComposerContext = createContext<{
  canSend: Accessor<boolean>
  stop: Accessor<(() => void) | undefined>
}>()

/**
 * A soft gray frame around a `Composer`. `context` is a row on top that says where the message goes,
 * such as the project and its branch.
 */
export function ComposerFrame(props: {
  context?: JSX.Element
  class?: string
  children: JSX.Element
}) {
  return (
    <div
      class={[
        "flex flex-col rounded-[22px] border border-zinc-200/80 bg-zinc-100/70 p-1",
        props.class,
      ]}
    >
      <Show when={props.context}>
        <div class="flex h-9 items-center gap-4 px-3 text-sm text-zinc-600">{props.context}</div>
      </Show>
      {props.children}
    </div>
  )
}

/** One fact of a `ComposerFrame`'s `context` row: an icon and a short text. */
export function ComposerContextItem(props: { icon: JSX.Element; children: JSX.Element }) {
  return (
    <span class="flex min-w-0 items-center gap-1.5 [&>svg]:shrink-0 [&>svg]:text-zinc-500">
      {props.icon}
      <span class="truncate">{props.children}</span>
    </span>
  )
}

/**
 * The box to write a message in: a `ComposerTextBox`, with `ComposerActions` under it. While
 * `canSend` is false, neither the send button nor Enter runs `onSend`. While `onStop` is set, the
 * send button is a stop button that runs it.
 */
export function Composer(props: {
  canSend: boolean
  onSend: () => void
  onStop?: (() => void) | undefined
  class?: string
  children: JSX.Element
}) {
  return (
    <form
      class={[
        "flex flex-col gap-3 rounded-[18px] border border-zinc-200 bg-white px-4 pt-3.5 pb-2.5 shadow-xs",
        props.class,
      ]}
      onSubmit={(event) => {
        event.preventDefault()
        if (props.canSend) props.onSend()
      }}
    >
      <ComposerContext value={{ canSend: () => props.canSend, stop: () => props.onStop }}>
        {props.children}
      </ComposerContext>
    </form>
  )
}

export function ComposerTextBox(props: {
  label: string
  placeholder: string
  value: string
  onValueChange: (value: string) => void
  /** Enter sends the message, and Shift+Enter starts a new line. */
  enterSends?: boolean
  ref?: (textBox: HTMLTextAreaElement) => void
}) {
  return (
    <UnstyledTextarea
      ref={(textBox) => props.ref?.(textBox)}
      rows={1}
      autoResize
      aria-label={props.label}
      placeholder={props.placeholder}
      class="max-h-60 resize-none bg-transparent text-[15px] leading-6 text-zinc-900 outline-none placeholder:text-zinc-400"
      value={props.value}
      onValueChange={(value) => props.onValueChange(value)}
      {...(props.enterSends ? { submitShortcut: "enter" as const } : {})}
    />
  )
}

/** The row under the text: choices for the message at the start, the send button at the end. */
export function ComposerActions(props: { children: JSX.Element }) {
  return <div class="-mx-1.5 flex flex-wrap items-center gap-1 text-sm">{props.children}</div>
}

const ROUND_BUTTON_AT_THE_END =
  "focus-ring press-feedback ml-auto flex size-8 items-center justify-center rounded-full bg-zinc-900 text-white data-disabled:opacity-40"

/** The round arrow button at the end of the actions, or the square one that stops. */
export function ComposerSendButton() {
  const composer = useContext(ComposerContext)
  return (
    <Show
      when={composer.stop()}
      fallback={
        <UnstyledButton
          type="submit"
          aria-label="Send"
          disabled={!composer.canSend()}
          class={ROUND_BUTTON_AT_THE_END}
        >
          <svg
            aria-hidden="true"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.2"
            stroke-linecap="round"
          >
            <path d="M12 19V5M6 11l6-6 6 6" />
          </svg>
        </UnstyledButton>
      }
    >
      {(stop) => (
        <UnstyledButton
          type="button"
          aria-label="Stop the reply"
          onClick={() => stop()()}
          class={ROUND_BUTTON_AT_THE_END}
        >
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
            <rect x="6" y="6" width="12" height="12" rx="2" />
          </svg>
        </UnstyledButton>
      )}
    </Show>
  )
}

/**
 * A short answer in one compact row: the text box, then a small round send button. It looks like a
 * `Composer` in a smaller size, for a reply inside a list, such as the answer to a question. Enter
 * sends; while `canSend` is false, nothing is sent.
 */
export function ShortReply(props: {
  label: string
  placeholder: string
  /** The name of the send button, such as "Answer". */
  sendLabel: string
  value: string
  onValueChange: (value: string) => void
  canSend: boolean
  onSend: () => void
}) {
  return (
    <form
      class="flex items-end gap-2 rounded-[14px] border border-zinc-200 bg-white py-1 pr-1 pl-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (props.canSend) props.onSend()
      }}
    >
      <UnstyledTextarea
        rows={1}
        autoResize
        aria-label={props.label}
        placeholder={props.placeholder}
        class="max-h-32 grow resize-none bg-transparent py-1 text-sm leading-5 text-zinc-900 outline-none placeholder:text-zinc-400"
        value={props.value}
        onValueChange={(value) => props.onValueChange(value)}
        submitShortcut="enter"
      />
      <UnstyledButton
        type="submit"
        aria-label={props.sendLabel}
        disabled={!props.canSend}
        class="focus-ring press-feedback flex size-7 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-white data-disabled:opacity-40"
      >
        <svg
          aria-hidden="true"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.2"
          stroke-linecap="round"
        >
          <path d="M12 19V5M6 11l6-6 6 6" />
        </svg>
      </UnstyledButton>
    </form>
  )
}
