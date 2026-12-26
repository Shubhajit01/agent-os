import {
  type ColorPanelMessage,
  PageBesideColorPanel,
  WHAT_AGENT_OS_DOES,
  WORK_IS_SAVED,
} from "@/components/page-beside-color-panel.tsx"
import { CommandText } from "@/ui/command-text.tsx"
import { PageHeader } from "@/ui/page-header.tsx"

function OpenAgentOsAgainPage(props: { title: string; message: ColorPanelMessage }) {
  return (
    <PageBesideColorPanel message={props.message}>
      <PageHeader
        title={props.title}
        lead="Run this command in a terminal. It opens this page with a new sign-in."
      />
      <CommandText command="agent-os open" />
    </PageBesideColorPanel>
  )
}

export function SignInNeededPage() {
  return <OpenAgentOsAgainPage title="Connect to Agent OS" message={WHAT_AGENT_OS_DOES} />
}

/** While the daemon restarts: the page connects again on its own. */
export function RestartingPage() {
  return (
    <PageBesideColorPanel message={WORK_IS_SAVED} isBusy>
      <PageHeader title="Restarting Agent OS" lead="This page comes back by itself." />
    </PageBesideColorPanel>
  )
}

export function ConnectionLostPage() {
  return <OpenAgentOsAgainPage title="Agent OS stopped" message={WORK_IS_SAVED} />
}
