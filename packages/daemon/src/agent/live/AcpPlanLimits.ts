import type {
  PlanLimit,
  PlanLimitAmount,
  PlanLimitGroup,
  PlanLimitGroupStatus,
  PlanLimitStatus,
  PlanLimits,
} from "@agent-os/domain"
import type { QuotaMeter, QuotaPool } from "@agentclientprotocol/sdk/unstable"
import { DateTime, Option } from "effect"

const limitStatusOf = ({ status, usedPercent }: QuotaMeter): PlanLimitStatus => {
  if (status === "exceeded" || (usedPercent ?? 0) >= 100) return "LimitReached"
  return status === "warning" ? "NearLimit" : "WithinLimit"
}

const amountOf = ({ unit, used, limit, remaining }: QuotaMeter): PlanLimitAmount | undefined => {
  if (!unit || (used ?? limit ?? remaining) == null) return undefined
  return {
    unit,
    ...(used == null ? {} : { used }),
    ...(limit == null ? {} : { limit }),
    ...(remaining == null ? {} : { remaining }),
  }
}

/** ACP gives an ISO 8601 duration, such as `PT5H` or `P7D`. A month has no fixed length, so none. */
const windowMinutesOf = (window: string): number | undefined => {
  const parts = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(window)
  if (parts === null) return undefined
  const [days = 0, hours = 0, minutes = 0] = parts.slice(1).map((part) => Number(part ?? 0))
  const total = (days * 24 + hours) * 60 + minutes
  return total > 0 ? total : undefined
}

const planLimitOf = (meter: QuotaMeter): PlanLimit => {
  const amount = amountOf(meter)
  const resetsAt = DateTime.make(meter.resetsAt ?? "")
  const windowMinutes = windowMinutesOf(meter.window ?? "")
  return {
    ...(meter.label ? { name: meter.label } : {}),
    ...(meter.usedPercent == null ? {} : { usedPercent: meter.usedPercent }),
    ...(amount === undefined ? {} : { amount }),
    ...(Option.isSome(resetsAt) ? { resetsAt: DateTime.toUtc(resetsAt.value) } : {}),
    ...(windowMinutes === undefined ? {} : { windowMinutes }),
    status: limitStatusOf(meter),
  }
}

/** ACP: a client treats a state that it does not know as `unavailable`. No state: the agent does not know. */
const canBeUsedNowOrLater = ({ state }: QuotaPool): boolean =>
  state == null || state === "available" || state === "exhausted"

const groupStatusOf = (
  { state }: QuotaPool,
  limits: ReadonlyArray<PlanLimit>,
): PlanLimitGroupStatus => {
  if (state === "exhausted") return "UsedUp"
  if (state === "available") return "Available"
  return limits.some(({ status }) => status === "LimitReached") ? "UsedUp" : "Available"
}

/** The pools of ACP `quota/status`, without the ones that are off or say nothing. */
export const planLimitsOfQuotaPools = (pools: ReadonlyArray<QuotaPool>): PlanLimits =>
  pools.filter(canBeUsedNowOrLater).flatMap((pool): ReadonlyArray<PlanLimitGroup> => {
    const limits = pool.meters.map(planLimitOf)
    const status = groupStatusOf(pool, limits)
    if (limits.length === 0 && status === "Available") return []
    return [{ ...(pool.label ? { name: pool.label } : {}), status, limits }]
  })
