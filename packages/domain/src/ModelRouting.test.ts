import { describe, expect, test } from "bun:test"
import fc from "fast-check"
import {
  AGENT_PRESETS,
  type AgentEffortLimit,
  type AgentOfferedValue,
  type Contract,
  chooseEffortWithinLimit,
  chooseModelTier,
  findModelForTier,
  type ModelTier,
  modelSettingsForRequirement,
  sessionModelRequestFor,
  type TaskComplexity,
  type TaskSpec,
  type WorkForModel,
} from "./index.ts"

const TIER_ORDER: ReadonlyArray<ModelTier> = ["light", "everyday", "best"]
const rankOf = (tier: ModelTier) => TIER_ORDER.indexOf(tier)

const specWith = (facts: {
  readonly complexity?: TaskComplexity | undefined
  readonly alters?: ReadonlyArray<string>
}): TaskSpec => ({
  title: "t",
  instructions: "",
  acceptanceCriteria: [],
  provides: [],
  needs: [],
  uses: [],
  alters: (facts.alters ?? []) as ReadonlyArray<Contract>,
  writes: [],
  ...(facts.complexity === undefined ? {} : { complexity: facts.complexity }),
})

const taskAttempt = (
  facts: Parameters<typeof specWith>[0] & {
    readonly failedAttempts?: number
    readonly attemptsBeforeLastRetry?: number
    readonly reworkRounds?: number
    readonly tasksThatNeedItsContracts?: number
  },
): WorkForModel => ({
  _tag: "TaskAttempt",
  spec: specWith(facts),
  failedAttempts: facts.failedAttempts ?? 0,
  attemptsBeforeLastRetry: facts.attemptsBeforeLastRetry ?? 0,
  reworkRounds: facts.reworkRounds ?? 0,
  tasksThatNeedItsContracts: facts.tasksThatNeedItsContracts ?? 0,
})

const arbitraryTaskAttempt = fc
  .record({
    complexity: fc.option(fc.constantFrom<TaskComplexity>("small", "usual", "hard"), {
      nil: undefined,
    }),
    alters: fc.array(fc.constant("Contract"), { maxLength: 2 }),
    failedAttempts: fc.integer({ min: 0, max: 2 }),
    attemptsBeforeLastRetry: fc.integer({ min: 0, max: 5 }),
    reworkRounds: fc.integer({ min: 0, max: 3 }),
    tasksThatNeedItsContracts: fc.integer({ min: 0, max: 6 }),
  })
  .map((facts) => ({ facts, work: taskAttempt(facts) }))

describe("chooseModelTier", () => {
  test("planning always gets the best tier, and requirement chat the everyday tier", () => {
    expect(chooseModelTier({ _tag: "Planning" })).toBe("best")
    expect(chooseModelTier({ _tag: "RequirementChat" })).toBe("everyday")
  })

  test("a first attempt of a task that nothing shares gets the tier of its complexity", () => {
    expect(chooseModelTier(taskAttempt({ complexity: "small" }))).toBe("light")
    expect(chooseModelTier(taskAttempt({ complexity: "usual" }))).toBe("everyday")
    expect(chooseModelTier(taskAttempt({ complexity: "hard" }))).toBe("best")
    expect(chooseModelTier(taskAttempt({}))).toBe("everyday")
  })

  test("a small task that changes main or that three tasks need is at least everyday", () => {
    expect(chooseModelTier(taskAttempt({ complexity: "small", alters: ["Api"] }))).toBe("everyday")
    expect(
      chooseModelTier(taskAttempt({ complexity: "small", tasksThatNeedItsContracts: 3 })),
    ).toBe("everyday")
  })

  test("an attempt after a failed one, a retry by the user or a rework round goes one tier up", () => {
    expect(chooseModelTier(taskAttempt({ complexity: "small", failedAttempts: 1 }))).toBe(
      "everyday",
    )
    expect(chooseModelTier(taskAttempt({ complexity: "small", attemptsBeforeLastRetry: 1 }))).toBe(
      "everyday",
    )
    expect(chooseModelTier(taskAttempt({ complexity: "usual", reworkRounds: 1 }))).toBe("best")
    expect(chooseModelTier(taskAttempt({ complexity: "hard", failedAttempts: 2 }))).toBe("best")
  })

  test("code never gives a task a lower tier than its complexity", () => {
    const complexityTier: Record<TaskComplexity, ModelTier> = {
      small: "light",
      usual: "everyday",
      hard: "best",
    }
    fc.assert(
      fc.property(arbitraryTaskAttempt, ({ facts, work }) => {
        const fromComplexity = complexityTier[facts.complexity ?? "usual"]
        expect(rankOf(chooseModelTier(work))).toBeGreaterThanOrEqual(rankOf(fromComplexity))
      }),
    )
  })

  test("a retry never gets a lower tier than the first attempt", () => {
    fc.assert(
      fc.property(arbitraryTaskAttempt, ({ facts }) => {
        const first = chooseModelTier(
          taskAttempt({ ...facts, failedAttempts: 0, attemptsBeforeLastRetry: 0, reworkRounds: 0 }),
        )
        const retry = chooseModelTier(taskAttempt({ ...facts, failedAttempts: 1 }))
        expect(rankOf(retry)).toBeGreaterThanOrEqual(rankOf(first))
      }),
    )
  })
})

describe("modelSettingsForRequirement", () => {
  const agentSettings = {
    modelChoice: { _tag: "Auto" },
    effortLimit: { _tag: "UpTo", effort: "medium" },
  } as const
  test("the agent's settings stay until the requirement has its own", () => {
    expect(modelSettingsForRequirement(agentSettings, {})).toEqual(agentSettings)
  })
  test("the requirement's limit replaces the agent's, also above it; the model choice stays", () => {
    expect(
      modelSettingsForRequirement(agentSettings, { effortLimit: { _tag: "UpTo", effort: "high" } }),
    ).toEqual({
      modelChoice: { _tag: "Auto" },
      effortLimit: { _tag: "UpTo", effort: "high" },
    })
  })
  test("the requirement's model replaces the agent's; the effort limit stays", () => {
    expect(
      modelSettingsForRequirement(agentSettings, {
        modelChoice: { _tag: "OneModel", model: "opus" },
      }),
    ).toEqual({
      modelChoice: { _tag: "OneModel", model: "opus" },
      effortLimit: { _tag: "UpTo", effort: "medium" },
    })
  })
})

describe("sessionModelRequestFor", () => {
  const limit: AgentEffortLimit = { _tag: "UpTo", effort: "medium" }

  test("the agent's own choice asks for no model and keeps the limit", () => {
    expect(
      sessionModelRequestFor(
        { modelChoice: { _tag: "AgentsOwnChoice" }, effortLimit: limit },
        { _tag: "Planning" },
      ),
    ).toEqual({ model: { _tag: "AgentsOwnChoice" }, effortLimit: limit })
  })

  test("one model asks for that model for all work", () => {
    expect(
      sessionModelRequestFor(
        { modelChoice: { _tag: "OneModel", model: "sonnet" }, effortLimit: limit },
        taskAttempt({ complexity: "hard" }),
      ).model,
    ).toEqual({ _tag: "OneModel", model: "sonnet" })
  })

  test("auto asks for the tier of the work", () => {
    expect(
      sessionModelRequestFor(
        { modelChoice: { _tag: "Auto" }, effortLimit: { _tag: "NoLimit" } },
        taskAttempt({ complexity: "small" }),
      ).model,
    ).toEqual({ _tag: "Tier", tier: "light" })
  })
})

const offered = (...values: ReadonlyArray<string>): ReadonlyArray<AgentOfferedValue> =>
  values.map((value) => ({ value, name: value }))

describe("findModelForTier", () => {
  const claudeModels: ReadonlyArray<AgentOfferedValue> = [
    { value: "default", name: "Default (recommended)" },
    { value: "opus", name: "Opus 5.6" },
    { value: "sonnet", name: "Sonnet 5.6" },
    { value: "haiku", name: "Haiku 5.5" },
  ]
  const claudeTiers = AGENT_PRESETS.claude?.modelTiers

  test("finds the Claude Code model of each tier by its family name", () => {
    expect(claudeTiers).toBeDefined()
    if (claudeTiers === undefined) return
    expect(findModelForTier(claudeModels, claudeTiers.best)?.value).toBe("opus")
    expect(findModelForTier(claudeModels, claudeTiers.everyday)?.value).toBe("sonnet")
    expect(findModelForTier(claudeModels, claudeTiers.light)?.value).toBe("haiku")
  })

  test("keeps the agent's own model when no offered model matches, or the tier names none", () => {
    expect(findModelForTier(offered("gpt-6"), { modelNameHas: "mini", effort: "low" })).toBe(
      undefined,
    )
    expect(findModelForTier(offered("gpt-6"), { effort: "high" })).toBe(undefined)
  })
})

describe("chooseEffortWithinLimit", () => {
  const codexEfforts = offered("minimal", "low", "medium", "high", "xhigh")
  const noLimit: AgentEffortLimit = { _tag: "NoLimit" }
  const upTo = (effort: string): AgentEffortLimit => ({ _tag: "UpTo", effort })

  test("with no limit, sets the wanted effort when the model offers it, else changes nothing", () => {
    expect(
      chooseEffortWithinLimit({
        efforts: codexEfforts,
        currentEffort: "medium",
        wanted: "high",
        limit: noLimit,
      }),
    ).toBe("high")
    expect(
      chooseEffortWithinLimit({
        efforts: codexEfforts,
        currentEffort: "medium",
        wanted: "ultra",
        limit: noLimit,
      }),
    ).toBe(undefined)
  })

  test("with no limit, changes nothing when the wanted effort already runs", () => {
    expect(
      chooseEffortWithinLimit({
        efforts: codexEfforts,
        currentEffort: "high",
        wanted: "high",
        limit: noLimit,
      }),
    ).toBe(undefined)
  })

  test("lowers a wanted effort above the limit to the limit", () => {
    expect(
      chooseEffortWithinLimit({
        efforts: codexEfforts,
        currentEffort: "medium",
        wanted: "xhigh",
        limit: upTo("high"),
      }),
    ).toBe("high")
  })

  test("lowers the agent's own effort when it is above the limit", () => {
    expect(
      chooseEffortWithinLimit({
        efforts: codexEfforts,
        currentEffort: "xhigh",
        wanted: undefined,
        limit: upTo("medium"),
      }),
    ).toBe("medium")
  })

  test("changes nothing when the agent's own effort is within the limit", () => {
    expect(
      chooseEffortWithinLimit({
        efforts: codexEfforts,
        currentEffort: "low",
        wanted: undefined,
        limit: upTo("medium"),
      }),
    ).toBe(undefined)
  })

  test("a limit that the model does not offer counts as the highest offered effort below it", () => {
    expect(
      chooseEffortWithinLimit({
        efforts: offered("low", "medium", "high"),
        currentEffort: "high",
        wanted: undefined,
        limit: upTo("minimal"),
      }),
    ).toBe("low")
    expect(
      chooseEffortWithinLimit({
        efforts: offered("low", "high"),
        currentEffort: "high",
        wanted: undefined,
        limit: upTo("medium"),
      }),
    ).toBe("low")
  })

  test("the effort it sets is never above the limit", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 4 }),
        fc.option(fc.integer({ min: 0, max: 4 }), { nil: undefined }),
        fc.option(fc.integer({ min: 0, max: 4 }), { nil: undefined }),
        (limitIndex, currentIndex, wantedIndex) => {
          const valueAt = (index: number | undefined) =>
            index === undefined ? undefined : codexEfforts[index]?.value
          const currentEffort = valueAt(currentIndex)
          const chosen = chooseEffortWithinLimit({
            efforts: codexEfforts,
            currentEffort,
            wanted: valueAt(wantedIndex),
            limit: upTo(valueAt(limitIndex) ?? "minimal"),
          })
          const effortThatRuns = chosen ?? currentEffort
          const runningIndex = codexEfforts.findIndex((effort) => effort.value === effortThatRuns)
          expect(runningIndex).toBeGreaterThanOrEqual(0)
          expect(runningIndex).toBeLessThanOrEqual(limitIndex)
        },
      ),
    )
  })
})
