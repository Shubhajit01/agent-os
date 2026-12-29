import { type AgentName, agentDisplayName } from "@agent-os/domain"
import { AgentSignInSteps } from "@/components/agent-sign-in-steps.tsx"
import { AlertText } from "@/ui/alert-text.tsx"

/** The agent refused to work because it has no login: what the user does about it. */
export function AgentSignInNotice(props: {
  agent: AgentName
  /** What the user does after the sign-in, such as "Then send your message again." */
  nextStep: string
}) {
  return (
    <div class="flex flex-col items-start gap-3">
      <AlertText>{agentDisplayName(props.agent)} is not signed in.</AlertText>
      <AgentSignInSteps agent={props.agent} />
      <span class="text-sm text-zinc-600">{props.nextStep}</span>
    </div>
  )
}
