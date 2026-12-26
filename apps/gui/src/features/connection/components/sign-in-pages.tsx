import type { JSX } from "@solidjs/web"
import {
  type ColorPanelMessage,
  PageBesideColorPanel,
} from "@/components/page-beside-color-panel.tsx"
import {
  RobotAsleepPicture,
  RobotBesideLockedWindowPicture,
  RobotWakingUpPicture,
} from "@/components/robot-pictures.tsx"
import { CommandText } from "@/ui/command-text.tsx"
import { GuideCard, GuideCardFocus } from "@/ui/guide-card.tsx"
import { PageHeader } from "@/ui/page-header.tsx"

const WHY_A_NEW_SIGN_IN: ColorPanelMessage = {
  title: "A sign-in link works once",
  text: "So nobody else can open your projects with it.",
}

const WHAT_A_RESTART_DOES_TO_TASKS: ColorPanelMessage = {
  title: "Your work is saved",
  text: "Tasks that did not finish start again after the restart.",
}

const AGENTS_STOPPED_TOO: ColorPanelMessage = {
  title: "Your agents stopped too",
  text: "No task runs until you open Agent OS again.",
}

function OpenAgentOsAgainPage(props: {
  title: string
  message: ColorPanelMessage
  picture: JSX.Element
}) {
  return (
    <PageBesideColorPanel message={props.message} picture={props.picture}>
      <PageHeader
        title={props.title}
        lead="Run this command in a terminal. It opens this page with a new sign-in."
      />
      <GuideCard>
        <GuideCardFocus>
          <CommandText command="agent-os open" />
        </GuideCardFocus>
      </GuideCard>
    </PageBesideColorPanel>
  )
}

export function SignInNeededPage() {
  return (
    <OpenAgentOsAgainPage
      title="Connect to Agent OS"
      message={WHY_A_NEW_SIGN_IN}
      picture={<RobotBesideLockedWindowPicture />}
    />
  )
}

/** While the daemon restarts: the page connects again on its own. */
export function RestartingPage() {
  return (
    <PageBesideColorPanel
      message={WHAT_A_RESTART_DOES_TO_TASKS}
      picture={<RobotWakingUpPicture />}
      isBusy
    >
      <PageHeader title="Restarting Agent OS" lead="This page comes back by itself." />
    </PageBesideColorPanel>
  )
}

export function ConnectionLostPage() {
  return (
    <OpenAgentOsAgainPage
      title="Agent OS stopped"
      message={AGENTS_STOPPED_TOO}
      picture={<RobotAsleepPicture />}
    />
  )
}
