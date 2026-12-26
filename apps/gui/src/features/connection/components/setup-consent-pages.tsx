import { RUN_LOG_KEPT_FOR_DAYS } from "@agent-os/domain"
import type { JSX } from "@solidjs/web"
import { For, Show } from "solid-js"
import { Button } from "@/ui/button.tsx"
import { InfoTip } from "@/ui/info-tip.tsx"
import { PageHeader } from "@/ui/page-header.tsx"
import type { SetupStatusBeforeReady } from "../api/connect-to-daemon.ts"

const HOME_FOLDER_CONTENTS = [
  "It holds your projects, requirements and tasks.",
  `It keeps agent logs for ${RUN_LOG_KEPT_FOR_DAYS} days.`,
  "It holds the forge data when Agent OS runs Gitea for you.",
]

function AgentOsMark() {
  return (
    <span
      class="flex size-8 items-center justify-center rounded-lg bg-brand"
      role="img"
      aria-label="Agent OS"
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        aria-hidden="true"
        class="stroke-white stroke-[2.8]"
        stroke-linecap="round"
      >
        <path d="M12 3v6M12 15v6M3 12h6M15 12h6" />
      </svg>
    </span>
  )
}

function SetupPage(props: { title: string; lead?: string; children?: JSX.Element }) {
  return (
    <main class="mx-auto flex max-w-140 flex-col gap-8 px-8 pt-24 pb-16">
      <AgentOsMark />
      <PageHeader title={props.title} lead={props.lead} />
      {props.children}
    </main>
  )
}

/**
 * The first page on a new computer: what the home folder holds, and the user's yes. Nothing is
 * written before "Create the folder".
 */
export function SetupConsentPage(props: { home: string; onAccept: () => void }) {
  return (
    <SetupPage title="Welcome to Agent OS" lead="Agent OS needs one folder on this computer.">
      <div class="flex items-center gap-2">
        <span class="font-mono text-sm">{props.home}</span>
        <InfoTip
          label="this folder"
          text={`${HOME_FOLDER_CONTENTS.join(" ")} Secrets go to the system keychain. With no keychain, Agent OS asks before it keeps them in this folder. Your repositories do not change.`}
        />
      </div>
      <div>
        <Button variant="primary" onClick={() => props.onAccept()}>
          Create the folder
        </Button>
      </div>
    </SetupPage>
  )
}

/**
 * The home folder is there but Agent OS did not make it, for example what an uninstall left.
 * The page shows what is in it, and "Use this folder" is the yes that adopts it.
 */
export function HomeNotOursPage(props: {
  status: Extract<SetupStatusBeforeReady, { readonly _tag: "HomeNotOurs" }>
  onAccept: () => void
}) {
  const namesNotShown = () => props.status.entryCount - props.status.firstEntries.length
  return (
    <SetupPage
      title="Use this folder for Agent OS?"
      lead="Agent OS did not make this folder. It keeps the files in it and adds its own."
    >
      <div class="flex flex-col gap-3">
        <span class="font-mono text-sm">{props.status.home}</span>
        <ul class="max-h-48 overflow-y-auto rounded-lg border border-zinc-200 px-3 py-2 font-mono text-xs leading-6 text-zinc-600">
          <For each={props.status.firstEntries}>{(name) => <li class="truncate">{name}</li>}</For>
          <Show when={namesNotShown() > 0}>
            <li class="text-zinc-500">and {namesNotShown()} more</li>
          </Show>
        </ul>
      </div>
      <div>
        <Button variant="primary" onClick={() => props.onAccept()}>
          Use this folder
        </Button>
      </div>
    </SetupPage>
  )
}

/** After the yes: the folder is made and the full daemon starts in the same process. */
export function FinishingSetupPage() {
  return <SetupPage title="Setting up" />
}

/** The page for a daemon in setup mode, by its setup status. */
export function SetupNeededPage(props: { status: SetupStatusBeforeReady; onAccept: () => void }) {
  return props.status._tag === "WaitingForConsent" ? (
    <SetupConsentPage home={props.status.home} onAccept={props.onAccept} />
  ) : (
    <HomeNotOursPage status={props.status} onAccept={props.onAccept} />
  )
}
