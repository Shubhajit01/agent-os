import { Match, Show, Switch } from "solid-js"
import type { AdapterInstall, AdapterToInstall } from "@/lib/adapter-install.ts"

const agentTitle = (adapter: AdapterToInstall) =>
  adapter.agent.charAt(0).toUpperCase() + adapter.agent.slice(1)

const adapterOf = (adapterInstall: AdapterInstall) => {
  const state = adapterInstall.installState()
  return state._tag === "NothingToInstall" ? undefined : state.adapter
}

/**
 * Asks before Agent OS installs a missing ACP adapter, then shows the install. Nothing is
 * downloaded before "Install". Shown while the offer is open.
 */
export function AdapterInstallDialog(props: { adapterInstall: AdapterInstall }) {
  const showAsModal = (dialog: HTMLDialogElement) => {
    requestAnimationFrame(() => {
      if (!dialog.open) dialog.showModal()
    })
  }
  const installing = () => props.adapterInstall.installState()._tag === "Installing"
  const failure = () => {
    const state = props.adapterInstall.installState()
    return state._tag === "InstallFailed" ? state.reason : undefined
  }
  return (
    <Show when={adapterOf(props.adapterInstall)}>
      {(adapter) => (
        <dialog
          ref={showAsModal}
          aria-labelledby="adapter-install-title"
          class="m-auto w-[min(480px,calc(100%-32px))] rounded-2xl bg-white p-8 text-zinc-900 shadow-2xl backdrop:bg-zinc-900/25"
          onCancel={(event) => {
            event.preventDefault()
            props.adapterInstall.dropTheOffer()
          }}
        >
          <div class="flex flex-col gap-6">
            <div class="flex flex-col gap-2">
              <h2 id="adapter-install-title" class="text-xl font-semibold tracking-tight">
                Install the {agentTitle(adapter())} adapter?
              </h2>
              <p class="text-sm leading-6 text-zinc-600">
                Agent OS talks to {agentTitle(adapter())} through its ACP adapter,{" "}
                <span class="font-mono text-xs">{adapter().npmPackage}</span>. It is not on this
                computer yet. Agent OS can download it from npm and keep it in its own folder. No
                admin rights are needed.
              </p>
            </div>
            <Switch>
              <Match when={installing()}>
                <p class="text-sm text-zinc-600" role="status">
                  Installing. This can take a minute.
                </p>
              </Match>
              <Match when={failure()}>
                {(reason) => (
                  <p class="text-sm text-red-700" role="alert">
                    Not installed: {reason()}
                  </p>
                )}
              </Match>
            </Switch>
            <div class="flex justify-end gap-2">
              <button
                type="button"
                class="h-8 rounded-lg px-3 text-sm text-zinc-600 hover:text-zinc-900 disabled:opacity-50"
                disabled={installing()}
                onClick={() => props.adapterInstall.dropTheOffer()}
              >
                Not now
              </button>
              <button
                type="button"
                class="h-8 rounded-lg bg-zinc-900 px-3 text-sm font-medium whitespace-nowrap text-white disabled:opacity-50"
                disabled={installing()}
                onClick={() => props.adapterInstall.installAdapterAndAddAgent()}
              >
                {installing() ? "Installing" : failure() === undefined ? "Install" : "Try again"}
              </button>
            </div>
          </div>
        </dialog>
      )}
    </Show>
  )
}
