import { RUN_LOG_KEPT_FOR_DAYS } from "@agent-os/domain"
import type { JSX } from "@solidjs/web"
import { For } from "solid-js"
import type { SetupStatusBeforeReady } from "../api/connect-to-daemon.ts"

const HOME_FOLDER_CONTENTS = [
  "The state of your projects, requirements and tasks (one SQLite file)",
  `Agent run logs, kept for ${RUN_LOG_KEPT_FOR_DAYS} days`,
  "The forge data, if Agent OS runs Gitea for you",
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

function SetupPage(props: { title: string; lead: string; children?: JSX.Element }) {
  return (
    <main class="mx-auto flex max-w-140 flex-col gap-8 px-8 pt-24 pb-16">
      <AgentOsMark />
      <div class="flex flex-col gap-2">
        <h1 class="text-3xl font-semibold tracking-tight">{props.title}</h1>
        <p class="text-base text-zinc-600">{props.lead}</p>
      </div>
      {props.children}
    </main>
  )
}

/**
 * The first page on a new computer: what the home folder holds, and the user's yes. Nothing is
 * written before "Make the folder".
 */
export function SetupConsentPage(props: { home: string; onAccept: () => void }) {
  return (
    <SetupPage
      title="Welcome to Agent OS"
      lead="First, Agent OS needs one folder on this computer. Nothing is written before you say yes."
    >
      <div class="flex flex-col gap-3">
        <span class="font-mono text-sm">{props.home}</span>
        <ul class="list-disc pl-5 text-sm leading-6 text-zinc-600">
          <For each={HOME_FOLDER_CONTENTS}>{(line) => <li>{line}</li>}</For>
        </ul>
        <span class="text-xs text-zinc-500">
          Secrets go to the system keychain. Where there is none,{" "}
          <code class="font-mono">agent-os setup</code> asks before it keeps them in this folder.
          Your repos are not changed.
        </span>
      </div>
      <div>
        <button
          type="button"
          class="h-8 rounded-lg bg-zinc-900 px-3 text-sm font-medium whitespace-nowrap text-white"
          onClick={() => props.onAccept()}
        >
          Make the folder
        </button>
      </div>
    </SetupPage>
  )
}

/** The home folder is there but Agent OS did not make it: the GUI never takes it over. */
export function HomeNotOursPage(props: { home: string }) {
  return (
    <SetupPage
      title="This folder is not ours"
      lead="The home folder of Agent OS is there, is not empty, and Agent OS did not make it."
    >
      <p class="text-sm text-zinc-600">
        Run <code class="font-mono">agent-os setup</code> in a terminal. It shows what is in{" "}
        <span class="font-mono">{props.home}</span> and asks before it uses it.
      </p>
    </SetupPage>
  )
}

/** After the yes: the folder is made and the full daemon starts in the same process. */
export function FinishingSetupPage() {
  return (
    <SetupPage
      title="Setting up"
      lead="Agent OS makes its folder and starts. This page goes on by itself."
    />
  )
}

/** The page for a daemon in setup mode, by its setup status. */
export function SetupNeededPage(props: { status: SetupStatusBeforeReady; onAccept: () => void }) {
  return props.status._tag === "WaitingForConsent" ? (
    <SetupConsentPage home={props.status.home} onAccept={props.onAccept} />
  ) : (
    <HomeNotOursPage home={props.status.home} />
  )
}
