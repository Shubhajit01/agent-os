import { Match, Show, Switch } from "solid-js"
import type { AdapterInstall, AdapterToInstall } from "@/lib/adapter-install.ts"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button } from "@/ui/button.tsx"
import { Dialog, DialogActions, DialogDescription, DialogHeader } from "@/ui/dialog.tsx"

const agentTitle = (adapter: AdapterToInstall) =>
  adapter.agent.charAt(0).toUpperCase() + adapter.agent.slice(1)

const adapterOnOffer = (adapterInstall: AdapterInstall) => {
  const state = adapterInstall.installState()
  return state._tag === "NothingToInstall" ? undefined : state.adapter
}

/**
 * Asks before Agent OS installs a missing ACP adapter, then shows the install. Nothing is
 * downloaded before "Install". Open while the offer is open.
 */
export function AdapterInstallDialog(props: { adapterInstall: AdapterInstall }) {
  const installing = () => props.adapterInstall.installState()._tag === "Installing"
  const failure = () => {
    const state = props.adapterInstall.installState()
    return state._tag === "InstallFailed" ? state.reason : undefined
  }
  return (
    <Show when={adapterOnOffer(props.adapterInstall)}>
      {(adapter) => (
        <Dialog open onClose={() => props.adapterInstall.dropTheOffer()}>
          <DialogHeader title={`Install the ${agentTitle(adapter())} adapter?`} />
          <DialogDescription>
            Agent OS talks to {agentTitle(adapter())} through its ACP adapter,{" "}
            <span class="font-mono text-xs">{adapter().npmPackage}</span>. It is not on this
            computer yet. Agent OS can download it from npm and keep it in its own folder. No admin
            rights are needed.
          </DialogDescription>
          <Switch>
            <Match when={installing()}>
              <p class="text-sm text-zinc-600" role="status">
                Installing. This can take a minute.
              </p>
            </Match>
            <Match when={failure()}>
              {(reason) => <AlertText>Not installed: {reason()}</AlertText>}
            </Match>
          </Switch>
          <DialogActions>
            <Button
              variant="quiet"
              disabled={installing()}
              onClick={() => props.adapterInstall.dropTheOffer()}
            >
              Not now
            </Button>
            <Button
              variant="primary"
              disabled={installing()}
              onClick={() => props.adapterInstall.installAdapterAndAddAgent()}
            >
              {installing() ? "Installing" : failure() === undefined ? "Install" : "Try again"}
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </Show>
  )
}
