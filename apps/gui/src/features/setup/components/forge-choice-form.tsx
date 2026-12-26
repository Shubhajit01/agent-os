import { For } from "solid-js"
import { Field, FieldError } from "@/ui/field.tsx"
import { Input } from "@/ui/input.tsx"
import { RadioGroup, RadioOption } from "@/ui/radio-group.tsx"
import type { ForgeChoice, ForgeKind } from "../stores/forge-choice.ts"

const FORGE_KIND_CHOICES: ReadonlyArray<{ kind: ForgeKind; title: string; detail: string }> = [
  {
    kind: "Managed",
    title: "Managed Gitea",
    detail: "Agent OS runs Gitea in Docker on this computer. Recommended.",
  },
  {
    kind: "External",
    title: "My own Gitea",
    detail: "Give its address and a token. The token goes to the system keychain.",
  },
]

/** Which forge: the managed one, or the user's own. */
export function ForgeKindChoice(props: { choice: ForgeChoice }) {
  return (
    <RadioGroup
      label="Forge"
      value={props.choice.kind()}
      onValueChange={(kind) => props.choice.pickKind(kind)}
    >
      <For each={FORGE_KIND_CHOICES}>
        {(option) => (
          <RadioOption value={option.kind} title={option.title} description={option.detail} />
        )}
      </For>
    </RadioGroup>
  )
}

/** The address and the token of the user's own Gitea. */
export function OwnGiteaFields(props: { choice: ForgeChoice }) {
  return (
    <div class="flex flex-col gap-3">
      <Field invalid={props.choice.addressIsInvalid()}>
        <Input
          aria-label="Gitea address"
          placeholder="https://gitea.example.com"
          value={props.choice.address()}
          onValueChange={(address) => props.choice.setAddress(address)}
        />
        <FieldError>
          Write the address as https://host or https://host/path, with no slash at the end.
        </FieldError>
      </Field>
      <Input
        aria-label="Gitea token"
        type="password"
        autocomplete="off"
        placeholder="Access token"
        value={props.choice.token()}
        onValueChange={(token) => props.choice.setToken(token)}
      />
    </div>
  )
}
