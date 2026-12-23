import { Result } from "effect"
import { type Contract, isAppendFile, pathsOverlap } from "./Contract.ts"
import { InvalidPlan } from "./Errors.ts"
import { MAX_PLAN_TASKS } from "./Plan.ts"
import type { TaskSpec } from "./Task.ts"

/**
 * The task graph model (docs/planning.md): the agent states facts per task, code derives the
 * graph. Pure functions; no I/O.
 */

/** A task of the new plan: its key in the draft and its spec. */
export interface PlanNode {
  readonly key: string
  readonly spec: TaskSpec
}

/** An unfinished task of the project (any requirement), already stored with its edges. */
export interface UnfinishedTask extends PlanNode {
  readonly dependsOn: ReadonlyArray<string>
}

/** `from` waits for `to`, because `to` provides `contract` and `from` needs it. */
export interface GraphEdge {
  readonly from: string
  readonly to: string
  readonly contract: Contract
}

/** Two tasks that must not run at the same time (not ordered, and they touch the same thing). */
export interface GraphConflict {
  readonly a: string
  readonly b: string
  readonly reason: string
}

/**
 * A contract that a discarded task provided and that open tasks of other requirements still need
 * (slice 8). The plan of the replacement must provide it (V8).
 */
export interface ContractToProvideAgain {
  readonly contract: Contract
  /** Keys of the open tasks that need it. */
  readonly neededBy: ReadonlyArray<string>
}

export interface DerivedGraph {
  /** New edges only: each one starts at a task of the plan. */
  readonly edges: ReadonlyArray<GraphEdge>
  /**
   * New edges from open tasks that waited for a discarded provider, to the plan task that
   * provides the contract again (V8). Their edges to the discarded task go.
   */
  readonly edgesFromWaitingTasks: ReadonlyArray<GraphEdge>
  /** Conflicts with at least one task of the plan. */
  readonly conflicts: ReadonlyArray<GraphConflict>
}

const invalid = (reason: string) => Result.fail(new InvalidPlan({ reason }))

/** Edit distance, for near-miss contract names in `InvalidPlan`. */
const distance = (a: string, b: string): number => {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(
        (prev[j] ?? 0) + 1,
        (row[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
    }
    prev = row
  }
  return prev[b.length] ?? 0
}

/** Up to 3 known contracts close to `name`. */
export const similarContractNames = (
  name: string,
  known: Iterable<string>,
): ReadonlyArray<string> =>
  [...known]
    .map((k) => ({ k, d: distance(name.toLowerCase(), k.toLowerCase()) }))
    .filter(({ d }) => d <= Math.max(2, Math.floor(name.length / 4)))
    .sort((x, y) => x.d - y.d || x.k.localeCompare(y.k))
    .slice(0, 3)
    .map(({ k }) => k)

/** The tasks reachable from `start` along `next` (not `start` itself). */
const reachable = (start: string, next: ReadonlyMap<string, ReadonlyArray<string>>) => {
  const seen = new Set<string>()
  const stack = [...(next.get(start) ?? [])]
  for (let n = stack.pop(); n !== undefined; n = stack.pop()) {
    if (seen.has(n)) continue
    seen.add(n)
    stack.push(...(next.get(n) ?? []))
  }
  return seen
}

/** Why `s` and `t` conflict, or `undefined`. Ordering is checked by the caller. */
export const conflictReasonBetween = (s: TaskSpec, t: TaskSpec): string | undefined => {
  const ws = s.writes.filter((p) => !isAppendFile(p))
  const wt = t.writes.filter((p) => !isAppendFile(p))
  for (const p of ws) {
    const q = wt.find((q) => pathsOverlap(p, q))
    if (q !== undefined) return p === q ? `both write ${p}` : `${p} overlaps ${q}`
  }
  const touched = (x: TaskSpec) => new Set<string>([...x.needs, ...x.uses, ...x.alters])
  const sAltersT = s.alters.find((c) => touched(t).has(c))
  if (sAltersT !== undefined) return `alters ${sAltersT}`
  const tAltersS = t.alters.find((c) => touched(s).has(c))
  if (tAltersS !== undefined) return `alters ${tAltersS}`
  return undefined
}

/**
 * Checks a plan against the open work (V1 to V7) and derives its edges and conflicts.
 * `existingFolders`: folders on `main`; such a folder is a footprint only 3 or more levels deep.
 * `contractsToProvideAgain`: set when the plan replaces a requirement (V8).
 */
export const deriveDependenciesAndConflicts = (input: {
  readonly plan: ReadonlyArray<PlanNode>
  readonly open: ReadonlyArray<UnfinishedTask>
  readonly existingFolders?: ReadonlySet<string>
  readonly contractsToProvideAgain?: ReadonlyArray<ContractToProvideAgain>
}): Result.Result<DerivedGraph, InvalidPlan> => {
  const { plan, open } = input
  // V6
  if (plan.length === 0) return invalid("the plan has no tasks")
  if (plan.length > MAX_PLAN_TASKS) {
    return invalid(`the plan has ${plan.length} tasks; the most is ${MAX_PLAN_TASKS}`)
  }
  const keys = new Set<string>(open.map((t) => t.key))
  for (const t of plan) {
    if (keys.has(t.key)) return invalid(`duplicate key ${t.key}`)
    keys.add(t.key)
  }
  // V7 (the schema checks the canonical form)
  for (const t of plan) {
    for (const p of t.spec.writes) {
      if (p.endsWith("/") && input.existingFolders?.has(p) && p.split("/").length - 1 < 3) {
        return invalid(`${t.key} writes ${p}: a folder on main must be at least 3 levels deep`)
      }
    }
  }
  // V5, V3
  for (const t of plan) {
    if (t.spec.writes.length === 0 && !t.spec.provides.some((c) => c.startsWith("step:"))) {
      return invalid(`${t.key} writes nothing and provides no step: contract`)
    }
    const self = t.spec.needs.find((c) => t.spec.provides.includes(c))
    if (self !== undefined) return invalid(`${t.key} needs ${self}, which it provides`)
  }
  // V1
  const provider = new Map<string, string>()
  for (const t of [...open, ...plan]) {
    for (const c of t.spec.provides) {
      const other = provider.get(c)
      if (other !== undefined && other !== t.key) {
        return invalid(`${c} has two providers: ${other} and ${t.key}`)
      }
      provider.set(c, t.key)
    }
  }
  // V2 and the edges
  const edges: Array<GraphEdge> = []
  for (const t of plan) {
    for (const c of new Set(t.spec.needs)) {
      const to = provider.get(c)
      if (to === undefined) {
        const close = similarContractNames(c, provider.keys())
        return invalid(
          `${t.key} needs ${c}, which no task provides` +
            (close.length > 0 ? `; did you mean ${close.join(", ")}?` : ""),
        )
      }
      edges.push({ from: t.key, to, contract: c })
    }
  }
  // V8 and the edges from waiting tasks
  const planKeys = new Set(plan.map((t) => t.key))
  const edgesFromWaitingTasks: Array<GraphEdge> = []
  for (const { contract, neededBy } of input.contractsToProvideAgain ?? []) {
    const to = provider.get(contract)
    if (to === undefined || !planKeys.has(to)) {
      return invalid(
        `the plan must provide ${contract}, which ${[...neededBy].sort().join(", ")} need` +
          " (their provider was discarded)",
      )
    }
    for (const from of neededBy) edgesFromWaitingTasks.push({ from, to, contract })
  }
  // V4: each new edge starts or ends at a plan task, so a new cycle goes through the plan.
  const next = new Map<string, Array<string>>()
  for (const t of open) next.set(t.key, [...t.dependsOn])
  for (const e of [...edges, ...edgesFromWaitingTasks]) {
    next.set(e.from, [...(next.get(e.from) ?? []), e.to])
  }
  const cycle = plan.filter((t) => reachable(t.key, next).has(t.key)).map((t) => t.key)
  if (cycle.length > 0) return invalid(`cycle between ${cycle.sort().join(", ")}`)
  // Conflicts: not ordered, at least one task of the plan.
  const below = new Map([...keys].map((k) => [k, reachable(k, next)]))
  const all = [...plan, ...open]
  const conflicts: Array<GraphConflict> = []
  for (let i = 0; i < plan.length; i++) {
    const s = plan[i] as PlanNode
    for (const t of all.slice(i + 1)) {
      if (below.get(s.key)?.has(t.key) || below.get(t.key)?.has(s.key)) continue
      const reason = conflictReasonBetween(s.spec, t.spec)
      if (reason !== undefined) conflicts.push({ a: s.key, b: t.key, reason })
    }
  }
  return Result.succeed({ edges, edgesFromWaitingTasks, conflicts })
}

/** The transitive reduction, for display: drops an edge when a longer path gives the same order. */
export const dropEdgesImpliedByLongerPaths = (
  edges: ReadonlyArray<GraphEdge>,
): ReadonlyArray<GraphEdge> => {
  const next = new Map<string, Array<string>>()
  for (const e of edges) next.set(e.from, [...(next.get(e.from) ?? []), e.to])
  return edges.filter(
    (e) => !(next.get(e.from) ?? []).some((m) => m !== e.to && reachable(m, next).has(e.to)),
  )
}

/** Layers of an acyclic graph: wave 0 waits for nothing, wave n waits only for earlier waves. */
export const groupTasksIntoWaves = (
  keys: ReadonlyArray<string>,
  edges: ReadonlyArray<Pick<GraphEdge, "from" | "to">>,
): ReadonlyArray<ReadonlyArray<string>> => {
  const known = new Set(keys)
  const waits = new Map(keys.map((k) => [k, new Set<string>()]))
  for (const e of edges) if (known.has(e.to)) waits.get(e.from)?.add(e.to)
  const out: Array<Array<string>> = []
  const done = new Set<string>()
  while (done.size < keys.length) {
    const wave = keys.filter(
      (k) => !done.has(k) && [...(waits.get(k) ?? [])].every((d) => done.has(d)),
    )
    if (wave.length === 0) break // a cycle: derive refuses it before
    for (const k of wave) done.add(k)
    out.push(wave)
  }
  return out
}

/**
 * The ready rule's conflict part (docs/execution.md, R4 and R5). `candidates` pass
 * R1 to R3, oldest first (task ids are ULIDs: id order is age order). A candidate is ready when
 * no task in flight (`claimed` to `in_review`) conflicts with it (R4) and no older candidate
 * conflicts with it (R5). An older candidate held by R4 still holds younger ones that conflict
 * with it, so a task with a large footprint is not passed over forever.
 * No deadlock: a task in flight waits for nothing in the graph (its ancestors are `done`).
 */
export const keepReadyTasksWithNoConflict = <T extends { readonly spec: TaskSpec }>(
  candidates: ReadonlyArray<T>,
  inFlight: ReadonlyArray<{ readonly spec: TaskSpec }>,
): ReadonlyArray<T> =>
  candidates.filter(
    (t, i) =>
      inFlight.every((f) => conflictReasonBetween(f.spec, t.spec) === undefined) &&
      candidates.slice(0, i).every((o) => conflictReasonBetween(o.spec, t.spec) === undefined),
  )
