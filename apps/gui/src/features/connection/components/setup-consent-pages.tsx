import { RUN_LOG_KEPT_FOR_DAYS } from "@agent-os/domain"
import type { JSX } from "@solidjs/web"
import { For, Show } from "solid-js"
import type { SolarIconName } from "@/assets/icons/solar-icons.ts"
import {
  type ColorPanelMessage,
  PageBesideColorPanel,
} from "@/components/page-beside-color-panel.tsx"
import { Button } from "@/ui/button.tsx"
import { GuideCard, GuideCardFocus } from "@/ui/guide-card.tsx"
import { InfoTip } from "@/ui/info-tip.tsx"
import { PageHeader } from "@/ui/page-header.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import type { SetupStatusBeforeReady } from "../api/connect-to-daemon.ts"

const HOME_FOLDER_CONTENTS: ReadonlyArray<{ icon: SolarIconName; words: string }> = [
  { icon: "requirements", words: "Your projects, requirements and tasks" },
  { icon: "activity", words: `Agent logs, for ${RUN_LOG_KEPT_FOR_DAYS} days` },
  { icon: "folder-git", words: "The data of the forge, when Agent OS runs Gitea for you" },
]

const YOUR_CODE_STAYS: ColorPanelMessage = {
  title: "Your code stays where it is",
  text: "This folder is only for the data of Agent OS.",
}

const WHERE_THE_FOLDER_COMES_FROM: ColorPanelMessage = {
  title: "Did you use Agent OS before?",
  text: "An uninstall can leave this folder, with the data of the forge in it.",
}

const WHAT_SETUP_CHECKS_NEXT: ColorPanelMessage = {
  title: "Next, the tools for your agents",
  text: "Agent OS looks for Git, Docker and your coding agents.",
}

function SetupPage(props: {
  message: ColorPanelMessage
  title: string
  lead?: string
  isBusy?: boolean
  children?: JSX.Element
}) {
  return (
    <PageBesideColorPanel message={props.message} isBusy={props.isBusy ?? false}>
      <PageHeader title={props.title} lead={props.lead} />
      {props.children}
    </PageBesideColorPanel>
  )
}

function FolderPath(props: { path: string; children?: JSX.Element }) {
  return (
    <div class="flex items-center gap-3">
      <span class="text-zinc-500">
        <SolarIcon name="folder" />
      </span>
      <span class="min-w-0 font-mono text-sm break-all">{props.path}</span>
      {props.children}
    </div>
  )
}

/** The yes of the user, in line with the path above it. */
function AcceptButton(props: { label: string; onAccept: () => void }) {
  return (
    <div class="pl-8">
      <Button variant="primary" onClick={() => props.onAccept()}>
        {props.label}
      </Button>
    </div>
  )
}

/**
 * The first page on a new computer: what the home folder holds, and the user's yes. Nothing is
 * written before "Create the folder".
 */
export function SetupConsentPage(props: { home: string; onAccept: () => void }) {
  return (
    <SetupPage
      message={YOUR_CODE_STAYS}
      title="Welcome to Agent OS"
      lead="Agent OS needs one folder on this computer."
    >
      <GuideCard>
        <GuideCardFocus>
          <FolderPath path={props.home}>
            <InfoTip
              label="this folder"
              text="Secrets go to the system keychain. With no keychain, Agent OS asks before it keeps them in this folder. Your repositories do not change."
            />
          </FolderPath>
          <AcceptButton label="Create the folder" onAccept={props.onAccept} />
        </GuideCardFocus>
        <div class="flex flex-col gap-3 px-5 pt-2 pb-4">
          <h2 class="text-sm font-medium">What goes in it</h2>
          <ul class="flex flex-col gap-3">
            <For each={HOME_FOLDER_CONTENTS}>
              {(content) => (
                <li class="flex items-center gap-3 text-sm text-zinc-700">
                  <span class="text-zinc-500">
                    <SolarIcon name={content.icon} />
                  </span>
                  {content.words}
                </li>
              )}
            </For>
          </ul>
        </div>
      </GuideCard>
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
      message={WHERE_THE_FOLDER_COMES_FROM}
      title="Use this folder for Agent OS?"
      lead="Agent OS did not make this folder. It keeps the files in it and adds its own."
    >
      <GuideCard>
        <GuideCardFocus>
          <FolderPath path={props.status.home} />
          <AcceptButton label="Use this folder" onAccept={props.onAccept} />
        </GuideCardFocus>
        <div class="flex flex-col gap-2 px-5 pt-2 pb-4">
          <h2 class="text-sm font-medium">What is in it now</h2>
          <ul class="max-h-48 overflow-y-auto font-mono text-xs leading-6 text-zinc-600">
            <For each={props.status.firstEntries}>{(name) => <li class="truncate">{name}</li>}</For>
            <Show when={namesNotShown() > 0}>
              <li class="text-zinc-500">and {namesNotShown()} more</li>
            </Show>
          </ul>
        </div>
      </GuideCard>
    </SetupPage>
  )
}

/** After the yes: the folder is made and the full daemon starts in the same process. */
export function FinishingSetupPage() {
  return (
    <SetupPage
      message={WHAT_SETUP_CHECKS_NEXT}
      title="Setting up"
      lead="Agent OS starts now."
      isBusy
    />
  )
}

/** The page for a daemon in setup mode, by its setup status. */
export function SetupNeededPage(props: { status: SetupStatusBeforeReady; onAccept: () => void }) {
  return props.status._tag === "WaitingForConsent" ? (
    <SetupConsentPage home={props.status.home} onAccept={props.onAccept} />
  ) : (
    <HomeNotOursPage status={props.status} onAccept={props.onAccept} />
  )
}
