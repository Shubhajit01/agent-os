import type { PlanLimit, PlanLimitAmount, PlanLimitGroup, PlanLimits } from "@agent-os/domain"
import { momentInWords } from "@/lib/moment-in-words.ts"
import { costInWords } from "@/lib/spending-amounts.ts"

export type PlanLimitTone = "normal" | "near" | "reached"

/** One limit as the page shows it. Nothing in `usedPercent`: the agent gave none, so no bar. */
export interface PlanLimitRow {
  readonly name: string
  readonly used: string
  readonly usedPercent: number | undefined
  readonly tone: PlanLimitTone
  readonly resets: string | undefined
}

export interface PlanLimitRowGroup {
  readonly name: string | undefined
  /** The agent refuses work, although no bar is full. */
  readonly isUsedUpBeforeItsLimits: boolean
  readonly rows: ReadonlyArray<PlanLimitRow>
}

/** Decision: Claude Code warns only while it works, so the page also warns by itself from here. */
const NEAR_LIMIT_PERCENT = 80

const percentOfAmount = ({ used, limit }: PlanLimitAmount) =>
  used === undefined || limit === undefined || limit <= 0 ? undefined : (100 * used) / limit

const usedPercentOf = ({ usedPercent, amount }: PlanLimit) =>
  usedPercent ?? (amount && percentOfAmount(amount))

const toneOf = (limit: PlanLimit): PlanLimitTone => {
  if (limit.status === "LimitReached") return "reached"
  return limit.status === "NearLimit" || (usedPercentOf(limit) ?? 0) >= NEAR_LIMIT_PERCENT
    ? "near"
    : "normal"
}

const amountInWords = ({ unit, used, limit, remaining }: PlanLimitAmount) => {
  if (used !== undefined && limit !== undefined)
    return `${costInWords(used, unit)} of ${costInWords(limit, unit)}`
  if (used !== undefined) return `${costInWords(used, unit)} used`
  return remaining === undefined || remaining <= 0
    ? undefined
    : `${costInWords(remaining, unit)} left`
}

/** `99.6` is `99% used`: only a full limit reads 100%. */
const usedInWords = ({ amount, usedPercent, status }: PlanLimit) => {
  const amountUsed = amount && amountInWords(amount)
  if (amountUsed !== undefined) return amountUsed
  if (usedPercent !== undefined) return `${Math.floor(usedPercent)}% used`
  return status === "LimitReached" && amount === undefined ? "Used up" : undefined
}

const rowOf = (limit: PlanLimit, group: PlanLimitGroup): ReadonlyArray<PlanLimitRow> => {
  const used = usedInWords(limit)
  if (used === undefined) return []
  return [
    {
      name: limit.name ?? group.name ?? "Limit",
      used,
      usedPercent: usedPercentOf(limit),
      tone: toneOf(limit),
      resets: limit.resetsAt && `Resets ${momentInWords(limit.resetsAt)}`,
    },
  ]
}

const isUsedUpBeforeItsLimits = ({ status, limits }: PlanLimitGroup) =>
  status === "UsedUp" &&
  limits.some(({ usedPercent }) => usedPercent !== undefined) &&
  limits.every((limit) => limit.status !== "LimitReached")

/**
 * What the page shows of an agent's plan. Decision: a group with nothing to count is left out. Codex
 * calls the credits of each user who bought none "used up", while the plan still works.
 */
export const planLimitRowGroupsOf = (planLimits: PlanLimits): ReadonlyArray<PlanLimitRowGroup> =>
  planLimits.flatMap((group) => {
    const rows = group.limits.flatMap((limit) => rowOf(limit, group))
    return rows.length === 0
      ? []
      : [{ name: group.name, isUsedUpBeforeItsLimits: isUsedUpBeforeItsLimits(group), rows }]
  })
