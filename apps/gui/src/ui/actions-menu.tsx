import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/solid/menu"
import { cva } from "class-variance-authority"
import { For } from "solid-js"
import { iconButtonLook } from "./button.tsx"
import { SolarIcon } from "./solar-icon.tsx"

const actionLook = cva(
  "flex h-8 cursor-pointer items-center rounded-lg px-2 outline-none data-highlighted:bg-zinc-100",
  { variants: { danger: { true: "text-red-700 data-highlighted:bg-red-50", false: "" } } },
)

export interface MenuAction {
  readonly name: string
  /** The action takes something away. */
  readonly danger?: boolean
  readonly run: () => void
}

/** A button with three dots that opens the actions of one thing, such as a row of a list. */
export function ActionsMenu(props: {
  /** Says whose actions these are, for screen readers. */
  label: string
  actions: ReadonlyArray<MenuAction>
}) {
  return (
    <Menu>
      <MenuTrigger aria-label={props.label} class={iconButtonLook()}>
        <SolarIcon name="three-dots" size={16} />
      </MenuTrigger>
      <MenuContent
        align="end"
        class="popup-motion z-50 min-w-36 rounded-xl border border-zinc-200 bg-white p-1 text-sm text-zinc-900 shadow-lg outline-none"
      >
        <For each={props.actions} keyed={(action) => action.name}>
          {(action) => (
            <MenuItem
              value={action().name}
              class={actionLook({ danger: action().danger ?? false })}
              onSelect={() => action().run()}
            >
              {action().name}
            </MenuItem>
          )}
        </For>
      </MenuContent>
    </Menu>
  )
}
