import { expect, test } from "bun:test"
import type { AgentName, ProjectId } from "@agent-os/domain"
import { TOKENS } from "@/lib/spending-amounts.ts"
import { agentBarsOf, projectBarsOf } from "./spending-ranking.ts"

const DOLLARS = { _tag: "Cost", currency: "USD" } as const

const byAgent = [
  {
    agent: "codex" as AgentName,
    total: { runs: 1, runsWithoutCost: 1, tokens: 9000, costs: [] },
  },
  {
    agent: "claude" as AgentName,
    total: {
      runs: 1,
      runsWithoutCost: 0,
      tokens: 500,
      costs: [{ currency: "USD", amount: 2 }],
    },
  },
]

test("the largest comes first, by what the user looks at", () => {
  expect(agentBarsOf(byAgent, DOLLARS)).toEqual([
    { name: "Claude Code", amount: 2, amountInWords: "$2.00" },
    { name: "Codex", amount: 0, amountInWords: "No cost given" },
  ])
  expect(agentBarsOf(byAgent, TOKENS).map(({ name }) => name)).toEqual(["Codex", "Claude Code"])
})

test("a project that is not in Agent OS any more still shows its spending", () => {
  const removed = {
    project: "prj_1" as ProjectId,
    total: { runs: 1, runsWithoutCost: 1, tokens: 20, costs: [] },
  }
  expect(projectBarsOf([removed], TOKENS)).toEqual([
    { name: "Removed project", amount: 20, amountInWords: "20 tokens" },
  ])
})
