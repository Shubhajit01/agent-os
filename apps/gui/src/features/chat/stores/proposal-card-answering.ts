import type { ProposalCard } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"
import { askDaemon } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"
import { useDaemonClientForChanges } from "@/lib/kept-answers.ts"

export interface ProposalCardAnswering {
  /** The card as the daemon gave it last: the answer of a press, else the one in the loaded chat. */
  readonly shownCard: Accessor<ProposalCard>
  readonly isAnswering: Accessor<boolean>
  /** Why the last press did not work. The card still waits. */
  readonly failure: Accessor<string | undefined>
  readonly makeTheChange: () => void
  readonly declineTheChange: () => void
}

/** The two buttons of one card. A card on an older page is not loaded again, so its answer stays here. */
export function createProposalCardAnswering(
  loadedCard: Accessor<ProposalCard>,
): ProposalCardAnswering {
  const daemon = useDaemonClientForChanges()
  const [answeredCard, setAnsweredCard] = createSignal<ProposalCard>()
  const [isAnswering, setIsAnswering] = createSignal(false)
  const [failure, setFailure] = createSignal<string>()

  const answer = async (call: "projectChat.confirmCard" | "projectChat.declineCard") => {
    const card = loadedCard().id
    setIsAnswering(true)
    setFailure(undefined)
    try {
      setAnsweredCard(await askDaemon(daemon[call]({ card })))
    } catch (error) {
      setFailure(daemonErrorMessage(error))
    }
    setIsAnswering(false)
  }

  return {
    shownCard: () => {
      const loaded = loadedCard()
      return loaded.status._tag === "WaitingForUser" ? (answeredCard() ?? loaded) : loaded
    },
    isAnswering,
    failure,
    makeTheChange: () => void answer("projectChat.confirmCard"),
    declineTheChange: () => void answer("projectChat.declineCard"),
  }
}
