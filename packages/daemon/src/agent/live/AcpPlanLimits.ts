import type {
  PlanLimit,
  PlanLimitAmount,
  PlanLimitGroup,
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

const planLimitOf = (meter: QuotaMeter): PlanLimit => {
  const amount = amountOf(meter)
  const resetsAt = DateTime.make(meter.resetsAt ?? "")
  return {
    ...(meter.label ? { name: meter.label } : {}),
    ...(meter.usedPercent == null ? {} : { usedPercent: meter.usedPercent }),
    ...(amount === undefined ? {} : { amount }),
    ...(Option.isSome(resetsAt) ? { resetsAt: DateTime.toUtc(resetsAt.value) } : {}),
    status: limitStatusOf(meter),
  }
}

/** The pools of ACP `quota/status`. A pool with no meter, such as extra usage that is off, is left out. */
export const planLimitsOfQuotaPools = (pools: ReadonlyArray<QuotaPool>): PlanLimits =>
  pools.flatMap(({ label, meters }): ReadonlyArray<PlanLimitGroup> => {
    const [first, ...others] = meters.map(planLimitOf)
    if (first === undefined) return []
    return [{ ...(label ? { name: label } : {}), limits: [first, ...others] }]
  })
