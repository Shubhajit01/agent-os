import { describe, expect, test } from "bun:test"
import { Result, Schema } from "effect"
import fc from "fast-check"
import {
  type Contract,
  conflictReasonBetween,
  deriveDependenciesAndConflicts,
  dropEdgesImpliedByLongerPaths,
  groupTasksIntoWaves,
  isAppendFile,
  keepReadyTasksWithNoConflict,
  type PlanNode,
  pathsOverlap,
  RepoPath,
  type TaskSpec,
  type UnfinishedTask,
} from "./index.ts"

interface Facts {
  readonly provides?: ReadonlyArray<string>
  readonly needs?: ReadonlyArray<string>
  readonly uses?: ReadonlyArray<string>
  readonly alters?: ReadonlyArray<string>
  readonly writes?: ReadonlyArray<string>
}

const spec = (f: Facts): TaskSpec => ({
  title: "t",
  instructions: "",
  acceptanceCriteria: [],
  provides: (f.provides ?? []) as ReadonlyArray<Contract>,
  needs: (f.needs ?? []) as ReadonlyArray<Contract>,
  uses: (f.uses ?? []) as ReadonlyArray<Contract>,
  alters: (f.alters ?? []) as ReadonlyArray<Contract>,
  writes: (f.writes ?? []) as ReadonlyArray<RepoPath>,
})
const node = (key: string, f: Facts): PlanNode => ({ key, spec: spec(f) })
const open = (key: string, f: Facts, dependsOn: ReadonlyArray<string> = []): UnfinishedTask => ({
  key,
  spec: spec(f),
  dependsOn,
})

const ok = (r: ReturnType<typeof deriveDependenciesAndConflicts>) => {
  if (Result.isFailure(r)) throw new Error(r.failure.reason)
  return r.success
}
/** Every contract here was discarded: open tasks `neededBy` need it from the new plan. */
const toProvideAgain = (contract: string, neededBy: ReadonlyArray<string>) => ({
  contract: contract as Contract,
  neededBy,
})

const reason = (r: ReturnType<typeof deriveDependenciesAndConflicts>) =>
  Result.isFailure(r) ? r.failure.reason : "no error"

describe("RepoPath and append files", () => {
  test("canonical paths only", () => {
    const is = Schema.is(RepoPath)
    for (const p of ["a.ts", "src/a.ts", "packages/daemon/src/runs/", ".github/ci.yml", "a..b"]) {
      expect(is(p)).toBe(true)
    }
    for (const p of ["", "/a", "./a", "a//b", "a/../b", "..", "a/./b", "a\\b", "a b"]) {
      expect(is(p)).toBe(false)
    }
  })

  test("barrels, manifests, the lock file and the migrations list are append files", () => {
    expect(isAppendFile("packages/domain/src/index.ts")).toBe(true)
    expect(isAppendFile("packages/daemon/package.json")).toBe(true)
    expect(isAppendFile("bun.lock")).toBe(true)
    expect(isAppendFile("packages/daemon/src/state/live/migrations.ts")).toBe(true)
    expect(isAppendFile("packages/domain/src/Task.ts")).toBe(false)
    expect(isAppendFile("src/")).toBe(false)
  })

  test("overlap: same path, or a folder holds the other", () => {
    expect(pathsOverlap("a/b.ts", "a/b.ts")).toBe(true)
    expect(pathsOverlap("a/", "a/b.ts")).toBe(true)
    expect(pathsOverlap("a/b.ts", "a/")).toBe(true)
    expect(pathsOverlap("a/", "ab/c.ts")).toBe(false)
    expect(pathsOverlap("a/b.ts", "a/c.ts")).toBe(false)
  })
})

describe("TaskGraph.derive: the worked example (docs/planning.md, Example)", () => {
  const D = "packages/daemon/src"
  const openWork = [
    open("a1", { provides: ["service:RunLog"], writes: [`${D}/runs/`, `${D}/index.ts`] }),
    open("a2", { needs: ["service:RunLog"], writes: [`${D}/runs/live/`] }, ["a1"]),
    open(
      "a3",
      {
        provides: ["rpc:task.logs"],
        needs: ["service:RunLog"],
        writes: ["packages/protocol/src/TaskRpcs.ts", `${D}/runs/handlers.ts`],
      },
      ["a1"],
    ),
  ]
  const plan = [
    node("b1", {
      provides: ["schema:TaskEvent"],
      writes: ["packages/domain/src/TaskEvent.ts", "packages/domain/src/index.ts"],
    }),
    node("b2", {
      provides: ["rpc:task.watch"],
      needs: ["schema:TaskEvent"],
      writes: ["packages/protocol/src/TaskRpcs.ts", `${D}/planning/handlers.ts`],
    }),
    node("b3", {
      provides: ["client:watch"],
      needs: ["rpc:task.watch", "rpc:task.logs"],
      writes: [`${D}/rpc/DaemonClient.ts`],
    }),
    node("b4", {
      needs: ["client:watch", "rpc:task.watch"],
      writes: ["apps/cli/src/commands/tasks.ts"],
    }),
    node("b5", { writes: ["docs/cli.md"] }),
  ]

  test("edges with reasons, one across requirements; one conflict; the reduction", () => {
    const graph = ok(deriveDependenciesAndConflicts({ plan, open: openWork }))
    expect(graph.edges.map((e) => `${e.from}->${e.to} ${e.contract}`).sort()).toEqual([
      "b2->b1 schema:TaskEvent",
      "b3->a3 rpc:task.logs",
      "b3->b2 rpc:task.watch",
      "b4->b2 rpc:task.watch",
      "b4->b3 client:watch",
    ])
    expect(graph.conflicts).toEqual([
      { a: "b2", b: "a3", reason: "both write packages/protocol/src/TaskRpcs.ts" },
    ])
    expect(
      dropEdgesImpliedByLongerPaths(graph.edges).map((e) => `${e.from}->${e.to}`),
    ).not.toContain("b4->b2")
    expect(groupTasksIntoWaves(["b1", "b2", "b3", "b4", "b5"], graph.edges)).toEqual([
      ["b1", "b5"],
      ["b2"],
      ["b3"],
      ["b4"],
    ])
  })
})

describe("TaskGraph.derive: the rules", () => {
  const w = (p: string) => ({ writes: [p] })
  const cases: Array<[string, ReadonlyArray<PlanNode>, ReadonlyArray<UnfinishedTask>, string]> = [
    ["V6 none", [], [], "no tasks"],
    ["V6 too many", Array.from({ length: 31 }, (_, i) => node(`t${i}`, w("a"))), [], "31 tasks"],
    ["key", [node("t1", w("a")), node("t1", w("b"))], [], "duplicate key t1"],
    ["V5", [node("t1", {})], [], "t1 writes nothing"],
    [
      "V3",
      [node("t1", { provides: ["rpc:x"], needs: ["rpc:x"], writes: ["a"] })],
      [],
      "t1 needs rpc:x, which it provides",
    ],
    [
      "V1 in the plan",
      [
        node("t1", { provides: ["rpc:x"], ...w("a") }),
        node("t2", { provides: ["rpc:x"], ...w("b") }),
      ],
      [],
      "rpc:x has two providers: t1 and t2",
    ],
    [
      "V1 with open work",
      [node("t1", { provides: ["rpc:x"], ...w("a") })],
      [open("o1", { provides: ["rpc:x"], ...w("b") })],
      "rpc:x has two providers: o1 and t1",
    ],
    [
      "V2 with a close name",
      [
        node("t1", { provides: ["rpc:task.logs"], ...w("a") }),
        node("t2", { needs: ["rpc:task.log"], ...w("b") }),
      ],
      [],
      "t2 needs rpc:task.log, which no task provides; did you mean rpc:task.logs?",
    ],
    [
      "V4",
      [
        node("t1", { provides: ["rpc:a"], needs: ["rpc:b"], ...w("a") }),
        node("t2", { provides: ["rpc:b"], needs: ["rpc:a"], ...w("b") }),
        node("t3", w("c")),
      ],
      [],
      "cycle between t1, t2",
    ],
  ]
  for (const [name, plan, openWork, expected] of cases) {
    test(name, () => {
      expect(reason(deriveDependenciesAndConflicts({ plan, open: openWork }))).toContain(expected)
    })
  }

  test("V8: the plan must provide each contract that a waiting task needs again", () => {
    const result = deriveDependenciesAndConflicts({
      plan: [node("t1", w("a"))],
      open: [open("o1", { needs: ["rpc:auth"], ...w("b") })],
      contractsToProvideAgain: [toProvideAgain("rpc:auth", ["o1"])],
    })
    expect(reason(result)).toContain(
      "the plan must provide rpc:auth, which o1 need (their provider was discarded)",
    )
  })

  test("V8: the waiting task gets an edge to the new provider; a cycle through it is refused", () => {
    const provided = deriveDependenciesAndConflicts({
      plan: [node("t1", { provides: ["rpc:auth"], ...w("a") })],
      open: [open("o1", { needs: ["rpc:auth"], ...w("b") })],
      contractsToProvideAgain: [toProvideAgain("rpc:auth", ["o1"])],
    })
    expect(Result.getOrThrow(provided).edgesFromWaitingTasks).toEqual([
      { from: "o1", to: "t1", contract: "rpc:auth" as Contract },
    ])
    const cycle = deriveDependenciesAndConflicts({
      plan: [node("t1", { provides: ["rpc:auth"], needs: ["rpc:billing"], ...w("a") })],
      open: [open("o1", { provides: ["rpc:billing"], needs: ["rpc:auth"], ...w("b") })],
      contractsToProvideAgain: [toProvideAgain("rpc:auth", ["o1"])],
    })
    expect(reason(cycle)).toContain("cycle between t1")
  })

  test("V7: a folder on main must be 3 levels deep", () => {
    const existing = new Set(["src/", "packages/daemon/src/"])
    expect(
      reason(
        deriveDependenciesAndConflicts({
          plan: [node("t1", w("src/"))],
          open: [],
          existingFolders: existing,
        }),
      ),
    ).toContain("at least 3 levels deep")
    expect(
      Result.isSuccess(
        deriveDependenciesAndConflicts({
          plan: [node("t1", w("packages/daemon/src/"))],
          open: [],
          existingFolders: existing,
        }),
      ),
    ).toBe(true)
    expect(
      Result.isSuccess(
        deriveDependenciesAndConflicts({
          plan: [node("t1", w("new/"))],
          open: [],
          existingFolders: existing,
        }),
      ),
    ).toBe(true)
  })

  test("a step: contract makes an empty footprint valid", () => {
    expect(
      Result.isSuccess(
        deriveDependenciesAndConflicts({
          plan: [node("t1", { provides: ["step:migrate"] })],
          open: [],
        }),
      ),
    ).toBe(true)
  })

  test("conflicts: alters a contract that another uses; ordered tasks never conflict", () => {
    const graph = ok(
      deriveDependenciesAndConflicts({
        plan: [
          node("t1", { alters: ["service:Git"], writes: ["a.ts"] }),
          node("t2", { uses: ["service:Git"], writes: ["b.ts"] }),
          node("t3", { provides: ["rpc:x"], writes: ["c/"] }),
          node("t4", { needs: ["rpc:x"], writes: ["c/d.ts"] }),
        ],
        open: [],
      }),
    )
    expect(graph.conflicts).toEqual([{ a: "t1", b: "t2", reason: "alters service:Git" }])
  })
})

describe("TaskGraph: properties", () => {
  const contract = fc.integer({ min: 0, max: 7 }).map((n) => `rpc:c${n}`)
  const path = fc.constantFrom("a.ts", "b.ts", "c/", "c/d.ts", "src/index.ts", "e/f/")
  const facts = fc.record({
    provides: fc.uniqueArray(contract, { maxLength: 2 }),
    needs: fc.uniqueArray(contract, { maxLength: 2 }),
    uses: fc.uniqueArray(contract, { maxLength: 1 }),
    alters: fc.uniqueArray(contract, { maxLength: 1 }),
    writes: fc.uniqueArray(path, { minLength: 1, maxLength: 3 }),
  })
  const plans = fc
    .array(facts, { minLength: 1, maxLength: 8 })
    .map((fs) => fs.map((f, i) => node(`t${i}`, f)))

  test("a valid result: acyclic, every edge has a reason, conflicts are unordered pairs", () => {
    fc.assert(
      fc.property(plans, (plan) => {
        const r = deriveDependenciesAndConflicts({ plan, open: [] })
        if (Result.isFailure(r)) return
        const byKey = new Map(plan.map((t) => [t.key, t.spec]))
        for (const e of r.success.edges) {
          expect(byKey.get(e.to)?.provides).toContain(e.contract)
          expect(byKey.get(e.from)?.needs).toContain(e.contract)
        }
        const layers = groupTasksIntoWaves(
          plan.map((t) => t.key),
          r.success.edges,
        )
        expect(layers.flat().length).toBe(plan.length)
        const level = new Map(layers.flatMap((l, i) => l.map((k) => [k, i] as const)))
        for (const e of r.success.edges) {
          expect(level.get(e.from) ?? -1).toBeGreaterThan(level.get(e.to) ?? -1)
        }
        for (const c of r.success.conflicts) {
          expect(c.a).not.toBe(c.b)
        }
      }),
    )
  })

  test("V8: a valid result gives each waiting task an edge to a plan task that provides the contract", () => {
    fc.assert(
      fc.property(plans, fc.uniqueArray(contract, { maxLength: 3 }), (plan, needed) => {
        const waiting = open("o1", { needs: needed, writes: ["waiting/"] })
        const r = deriveDependenciesAndConflicts({
          plan,
          open: [waiting],
          contractsToProvideAgain: needed.map((c) => toProvideAgain(c, ["o1"])),
        })
        if (Result.isFailure(r)) return
        const byKey = new Map(plan.map((t) => [t.key, t.spec]))
        expect(r.success.edgesFromWaitingTasks.map((e) => String(e.contract)).sort()).toEqual(
          [...needed].sort(),
        )
        for (const e of r.success.edgesFromWaitingTasks) {
          expect(e.from).toBe("o1")
          expect(byKey.get(e.to)?.provides).toContain(e.contract)
        }
      }),
    )
  })

  test("the reduction keeps the same order (transitive closure)", () => {
    fc.assert(
      fc.property(plans, (plan) => {
        const r = deriveDependenciesAndConflicts({ plan, open: [] })
        if (Result.isFailure(r)) return
        const closure = (edges: ReadonlyArray<{ from: string; to: string }>) => {
          const next = new Map<string, Array<string>>()
          for (const e of edges) next.set(e.from, [...(next.get(e.from) ?? []), e.to])
          const out = new Set<string>()
          for (const k of next.keys()) {
            const stack = [...(next.get(k) ?? [])]
            for (let n = stack.pop(); n !== undefined; n = stack.pop()) {
              if (out.has(`${k}>${n}`)) continue
              out.add(`${k}>${n}`)
              stack.push(...(next.get(n) ?? []))
            }
          }
          return [...out].sort()
        }
        expect(closure(dropEdgesImpliedByLongerPaths(r.success.edges))).toEqual(
          closure(r.success.edges),
        )
      }),
    )
  })

  test("a conflict is symmetric", () => {
    fc.assert(
      fc.property(facts, facts, (a, b) => {
        expect(conflictReasonBetween(spec(a), spec(b)) === undefined).toBe(
          conflictReasonBetween(spec(b), spec(a)) === undefined,
        )
      }),
    )
  })
})

describe("TaskGraph.keepReadyTasksWithNoConflict (R4, R5)", () => {
  const a = { id: "a", spec: spec({ writes: ["src/a/"] }) }
  const b = { id: "b", spec: spec({ writes: ["src/a/x.ts"] }) }
  const c = { id: "c", spec: spec({ writes: ["src/c.ts"] }) }
  const d = { id: "d", spec: spec({ writes: ["src/index.ts"] }) }

  test("R4: a task in flight holds the tasks that conflict with it", () => {
    expect(keepReadyTasksWithNoConflict([b, c], [a]).map((t) => t.id)).toEqual(["c"])
  })

  test("R5: the older of two conflicting candidates goes first", () => {
    expect(keepReadyTasksWithNoConflict([a, b, c], []).map((t) => t.id)).toEqual(["a", "c"])
  })

  test("R5: an older candidate held by R4 still holds a younger one", () => {
    const flight = { spec: spec({ writes: ["src/a/y.ts"] }) }
    expect(keepReadyTasksWithNoConflict([a, b, c], [flight]).map((t) => t.id)).toEqual(["c"])
  })

  test("append files and contracts: alters holds a user, append files hold nothing", () => {
    const user = { id: "u", spec: spec({ uses: ["service:Git"], writes: ["src/u.ts"] }) }
    const alter = { spec: spec({ alters: ["service:Git"], writes: ["src/g.ts", "src/index.ts"] }) }
    expect(keepReadyTasksWithNoConflict([user, d], [alter]).map((t) => t.id)).toEqual(["d"])
  })

  const path = fc.constantFrom("a.ts", "b.ts", "c/", "c/d.ts", "src/index.ts", "e/f/")
  const task = fc
    .record({
      writes: fc.uniqueArray(path, { minLength: 1, maxLength: 3 }),
      alters: fc.uniqueArray(fc.constantFrom("rpc:x", "rpc:y"), { maxLength: 1 }),
      uses: fc.uniqueArray(fc.constantFrom("rpc:x", "rpc:y"), { maxLength: 1 }),
    })
    .map((f) => ({ spec: spec(f) }))

  test("properties: no two admitted tasks conflict, none conflicts in flight, the first free one runs", () => {
    fc.assert(
      fc.property(fc.array(task, { maxLength: 8 }), fc.array(task, { maxLength: 3 }), (cs, fl) => {
        const out = keepReadyTasksWithNoConflict(cs, fl)
        for (const [i, t] of out.entries()) {
          for (const f of fl) expect(conflictReasonBetween(f.spec, t.spec)).toBeUndefined()
          for (const o of out.slice(i + 1))
            expect(conflictReasonBetween(o.spec, t.spec)).toBeUndefined()
        }
        const first = cs.find((t) =>
          fl.every((f) => conflictReasonBetween(f.spec, t.spec) === undefined),
        )
        if (first === cs[0] && first !== undefined) expect(out[0]).toBe(first)
      }),
    )
  })
})
