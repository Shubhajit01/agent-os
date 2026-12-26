import { agentDisplayName } from "@agent-os/domain"
import { Match, Show, Switch } from "solid-js"
import {
  type AdapterInstall,
  adapterOfInstallState,
  createLastOpenOffer,
} from "@/lib/adapter-install.ts"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button } from "@/ui/button.tsx"
import { Dialog, DialogActions, DialogDescription, DialogHeader } from "@/ui/dialog.tsx"
import { Spinner } from "@/ui/spinner.tsx"

/**
 * Asks before Agent OS installs a missing ACP adapter, then shows the install. Nothing is
 * downloaded before "Install". Open while the offer is open.
 */
export function AdapterInstallDialog(props: { adapterInstall: AdapterInstall }) {
  const lastOpenOffer = createLastOpenOffer(props.adapterInstall.installState)
  const installing = () => lastOpenOffer()._tag === "Installing"
  const failure = () => {
    const state = lastOpenOffer()
    return state._tag === "InstallFailed" ? state.reason : undefined
  }
  return (
    <Dialog
      open={adapterOfInstallState(props.adapterInstall.installState()) !== undefined}
      onClose={() => props.adapterInstall.dropTheOffer()}
    >
      <Show when={adapterOfInstallState(lastOpenOffer())}>
        {(adapter) => (
          <>
            <DialogHeader title={`Install the ${agentDisplayName(adapter().agent)} adapter?`} />
            <DialogDescription>
              Agent OS needs this adapter to start {agentDisplayName(adapter().agent)}. It downloads
              it into its own folder.
            </DialogDescription>
            <Switch>
              <Match when={installing()}>
                <p class="flex items-center gap-3 text-sm" role="status">
                  <Spinner label={`Installing the ${agentDisplayName(adapter().agent)} adapter`} />
                  Downloading the adapter, then starting it once. This can take a minute.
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
                {installing()
                  ? "Installing"
                  : failure() === undefined
                    ? "Install adapter"
                    : "Try again"}
              </Button>
            </DialogActions>
          </>
        )}
      </Show>
    </Dialog>
  )
}
