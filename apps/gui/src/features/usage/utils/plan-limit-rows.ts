import type { PlanLimit, PlanLimitAmount, PlanLimitGroup, PlanLimits } from "@agent-os/domain"
import { momentInWords } from "@/lib/moment-in-words.ts"
import { costInWords } from "@/lib/spending-amounts.ts"

export type PlanLimitTone = "normal" | "near" | "reached"

/** When a limit resets: `timeLeft` such as "3h 59m", `moment` such as "at 11:30 PM". */
export interface PlanLimitReset {
  readonly timeLeft: string
  readonly moment: string
}

/** One limit as the page shows it: what is left, in a big `amount` with its `word`. */
export interface PlanLimitRow {
  readonly name: string
  readonly amount: string
  readonly word: "left" | "used" | undefined
  /** Such as "$12.40 of $50.00", under a percentage. */
  readonly detail: string | undefined
  /** From 0 to 100. Nothing: the agent gave no share, so no bar. */
  readonly percentLeft: number | undefined
  /** What would be left now if the user used the limit at an even pace. */
  readonly percentLeftAtEvenPace: number | undefined
  readonly tone: PlanLimitTone
  readonly reset: PlanLimitReset | undefined
}

export interface PlanLimitRowGroup {
  readonly name: string | undefined
  /** The agent refuses work, although no bar is empty. */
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

const amountInWords = ({ unit, used, limit }: PlanLimitAmount) =>
  used === undefined || limit === undefined
    ? undefined
    : `${costInWords(used, unit)} of ${costInWords(limit, unit)}`

/** `99.6` used is `1% left`: only a full limit reads 0% left. */
const percentLeftOf = (usedPercent: number) =>
  Math.ceil(Math.min(100, Math.max(0, 100 - usedPercent)))

type AmountOfRow = Pick<PlanLimitRow, "amount" | "word" | "detail" | "percentLeft">

const amountOfRow = (limit: PlanLimit): AmountOfRow | undefined => {
  const { amount } = limit
  const detail = amount && amountInWords(amount)
  const usedPercent = usedPercentOf(limit)
  if (usedPercent !== undefined) {
    const percentLeft = percentLeftOf(usedPercent)
    return { amount: `${percentLeft}%`, word: "left", detail, percentLeft }
  }
  const only = { detail: undefined, percentLeft: undefined }
  if (amount?.remaining !== undefined && amount.remaining > 0)
    return { ...only, amount: costInWords(amount.remaining, amount.unit), word: "left" }
  if (amount?.used !== undefined)
    return { ...only, amount: costInWords(amount.used, amount.unit), word: "used" }
  return limit.status === "LimitReached" && amount === undefined
    ? { ...only, amount: "Used up", word: undefined }
    : undefined
}

const MINUTE = 60_000

/** `5d 21h`, `3h 59m` or `12m`. */
const durationInWords = (milliseconds: number) => {
  const minutes = Math.ceil(milliseconds / MINUTE)
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  if (days > 0) return `${days}d ${hours}h`
  return hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`
}

const millisecondsUntilReset = ({ resetsAt }: PlanLimit, now: Date) => {
  const left = resetsAt === undefined ? 0 : resetsAt.epochMilliseconds - now.getTime()
  return left > 0 ? left : undefined
}

const resetOf = (limit: PlanLimit, now: Date): PlanLimitReset | undefined => {
  const left = millisecondsUntilReset(limit, now)
  return left === undefined || limit.resetsAt === undefined
    ? undefined
    : { timeLeft: durationInWords(left), moment: momentInWords(limit.resetsAt, now) }
}

const percentLeftAtEvenPaceOf = (limit: PlanLimit, now: Date) => {
  const left = millisecondsUntilReset(limit, now)
  if (left === undefined || limit.windowMinutes === undefined) return undefined
  const share = (100 * left) / (limit.windowMinutes * MINUTE)
  return share <= 100 ? share : undefined
}

const rowOf = (limit: PlanLimit, group: PlanLimitGroup, now: Date): ReadonlyArray<PlanLimitRow> => {
  const amount = amountOfRow(limit)
  if (amount === undefined) return []
  return [
    {
      ...amount,
      name: limit.name ?? group.name ?? "Limit",
      percentLeftAtEvenPace:
        amount.percentLeft === undefined ? undefined : percentLeftAtEvenPaceOf(limit, now),
      tone: toneOf(limit),
      reset: resetOf(limit, now),
    },
  ]
}

const isUsedUpBeforeItsLimits = ({ status, limits }: PlanLimitGroup) =>
  status === "UsedUp" &&
  limits.some(({ usedPercent }) => usedPercent !== undefined) &&
  limits.every((limit) => limit.status !== "LimitReached")

/**
 * What the page shows of an agent's plan at `now`. Decision: a group with nothing to count is left out.
 * Codex calls the credits of each user who bought none "used up", while the plan still works.
 */
export const planLimitRowGroupsOf = (
  planLimits: PlanLimits,
  now: Date = new Date(),
): ReadonlyArray<PlanLimitRowGroup> =>
  planLimits.flatMap((group) => {
    const rows = group.limits.flatMap((limit) => rowOf(limit, group, now))
    return rows.length === 0
      ? []
      : [{ name: group.name, isUsedUpBeforeItsLimits: isUsedUpBeforeItsLimits(group), rows }]
  })
