import type { ComputerSetup, SetupUserAction } from "@agent-os/domain"
import type { ForgeTarget } from "@agent-os/protocol"
import type { ColorPanelMessage } from "@/components/page-beside-color-panel.tsx"
import {
  everythingIsInstalled,
  forgeQuestionOf,
  neededPartsOf,
  onlyTheSignInIsLeft,
  onlyTheUserCanDoIt,
  phaseOfSetup,
} from "./setup-choices.ts"

const WINDOW_TO_LOOK_FOR: Record<SetupUserAction, ColorPanelMessage> = {
  AcceptTheDockerTerms: {
    title: "Look for the Docker window",
    text: "It can be behind this one.",
  },
  FinishTheGitInstaller: {
    title: "Look for the window from Apple",
    text: "It can be behind this one.",
  },
  SignInInTheBrowser: {
    title: "Look for the sign-in page",
    text: "It opened in your browser.",
  },
}

export const WHAT_AGENTS_NEED: ColorPanelMessage = {
  title: "Your agents work on this computer",
  text: "Git, a forge and one coding agent are all they need.",
}

const WHAT_COMES_AFTER_THE_INSTALL: ColorPanelMessage = {
  title: "Next, add a project",
  text: "Then describe what you want to build, and your agents do the tasks.",
}

const WHICH_FOLDER_CAN_BE_A_PROJECT: ColorPanelMessage = {
  title: "A plain folder works too",
  text: "If your project has no repository, Agent OS makes one.",
}

const WHAT_TRY_AGAIN_DOES: ColorPanelMessage = {
  title: "What is ready stays ready",
  text: "The next try installs only what is missing.",
}

const WHY_THE_USER_DOES_IT: ColorPanelMessage = {
  title: "Agent OS never asks for admin rights",
  text: "What needs them, you do yourself.",
}

const WHERE_GITEA_MAKES_TOKENS: ColorPanelMessage = {
  title: "Your Gitea makes the token",
  text: "Open its Settings, then Applications.",
}

const WHY_THE_OWN_GITEA_MUST_RUN: ColorPanelMessage = {
  title: "Your agents need your Gitea",
  text: "They push the work of each task to it.",
}

const ONLY_THE_START_IS_LEFT: ColorPanelMessage = {
  title: "Everything is installed",
  text: "It only has to start again.",
}

const WHY_THE_AGENT_NEEDS_A_LOGIN: ColorPanelMessage = {
  title: "Your agents use your own account",
  text: "You sign in on their page. Agent OS never sees your password.",
}

/** What the color panel says beside Setup: the fact that helps with what the page shows now. */
export const panelMessageOfSetup = (
  setup: ComputerSetup,
  forge: ForgeTarget | undefined,
): ColorPanelMessage => {
  const phase = phaseOfSetup(setup)
  if (phase === "Finished") return WHICH_FOLDER_CAN_BE_A_PROJECT
  const neededParts = neededPartsOf(setup, forge)
  if (phase === "Installing") {
    for (const { state } of [...neededParts, ...setup.agents]) {
      if (state._tag === "InProgress" && state.work._tag === "WaitingForUser") {
        return WINDOW_TO_LOOK_FOR[state.work.action]
      }
    }
    return WHAT_COMES_AFTER_THE_INSTALL
  }
  if (forgeQuestionOf(setup) === "NewToken") return WHERE_GITEA_MAKES_TOKENS
  if ([...neededParts, ...setup.agents].some(({ state }) => state._tag === "Failed")) {
    return WHAT_TRY_AGAIN_DOES
  }
  const partForTheUser = neededParts.find(({ state }) => onlyTheUserCanDoIt(state))
  if (partForTheUser !== undefined) {
    return partForTheUser.name === "forge" ? WHY_THE_OWN_GITEA_MUST_RUN : WHY_THE_USER_DOES_IT
  }
  if (!everythingIsInstalled(setup, forge)) return WHAT_AGENTS_NEED
  return onlyTheSignInIsLeft(setup, forge) ? WHY_THE_AGENT_NEEDS_A_LOGIN : ONLY_THE_START_IS_LEFT
}
