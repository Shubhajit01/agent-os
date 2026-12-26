import type { JSX } from "@solidjs/web"
import { Button as UnstyledButton } from "@ui-sdk/solid/button"
import { Textarea as UnstyledTextarea } from "@ui-sdk/solid/textarea"
import { cva, type VariantProps } from "class-variance-authority"
import { type Accessor, createContext, useContext } from "solid-js"

const composerLook = cva("flex flex-col border border-zinc-200 px-4", {
  variants: {
    size: {
      default: "gap-2 rounded-2xl pt-4 pb-2",
      large: "gap-1 rounded-[20px] bg-white pt-3 pb-2",
    },
  },
  defaultVariants: { size: "default" },
})

type ComposerSize = VariantProps<typeof composerLook>

const ComposerContext = createContext<{
  canSend: Accessor<boolean>
  size: Accessor<ComposerSize["size"]>
}>()

/**
 * The box to write a message in: a `ComposerTextBox`, with `ComposerActions` under it. While
 * `canSend` is false, neither the send button nor Enter runs `onSend`.
 */
export function Composer(
  props: ComposerSize & {
    canSend: boolean
    onSend: () => void
    class?: string
    children: JSX.Element
  },
) {
  return (
    <form
      class={[composerLook({ size: props.size }), props.class]}
      onSubmit={(event) => {
        event.preventDefault()
        if (props.canSend) props.onSend()
      }}
    >
      <ComposerContext value={{ canSend: () => props.canSend, size: () => props.size }}>
        {props.children}
      </ComposerContext>
    </form>
  )
}

const textBoxLook = cva("resize-none bg-transparent outline-none", {
  variants: { size: { default: "text-sm", large: "max-h-60 text-base" } },
  defaultVariants: { size: "default" },
})

export function ComposerTextBox(props: {
  label: string
  placeholder: string
  value: string
  onValueChange: (value: string) => void
  /** Enter sends the message, and Shift+Enter starts a new line. */
  enterSends?: boolean
  ref?: (textBox: HTMLTextAreaElement) => void
}) {
  const composer = useContext(ComposerContext)
  return (
    <UnstyledTextarea
      ref={(textBox) => props.ref?.(textBox)}
      rows={composer.size() === "large" ? 1 : 2}
      autoResize={composer.size() === "large"}
      aria-label={props.label}
      placeholder={props.placeholder}
      class={textBoxLook({ size: composer.size() })}
      value={props.value}
      onValueChange={(value) => props.onValueChange(value)}
      {...(props.enterSends ? { submitShortcut: "enter" as const } : {})}
    />
  )
}

/**
 * A flat gray frame around a `Composer`, with a row of choices on top for where the message goes
 * (for example the project). The frame has no shadow.
 */
export function ComposerFrame(props: {
  choicesAbove: JSX.Element
  class?: string
  children: JSX.Element
}) {
  return (
    <div class={["flex flex-col rounded-3xl border border-zinc-200 bg-zinc-50 p-1", props.class]}>
      <div class="flex flex-wrap items-center gap-1 px-1.5 py-0.5">{props.choicesAbove}</div>
      {props.children}
    </div>
  )
}

export function ComposerActions(props: { children: JSX.Element }) {
  return <div class="flex flex-wrap items-center gap-2">{props.children}</div>
}

const sendButtonLook = cva(
  "focus-ring press-feedback ml-auto flex items-center justify-center rounded-full bg-zinc-900 text-white data-disabled:opacity-50",
  {
    variants: { size: { default: "size-9", large: "size-8" } },
    defaultVariants: { size: "default" },
  },
)

/** The round arrow button at the end of the actions. */
export function ComposerSendButton() {
  const composer = useContext(ComposerContext)
  return (
    <UnstyledButton
      type="submit"
      aria-label="Send"
      disabled={!composer.canSend()}
      class={sendButtonLook({ size: composer.size() })}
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
  )
}
