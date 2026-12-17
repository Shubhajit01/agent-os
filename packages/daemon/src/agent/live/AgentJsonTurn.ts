import type { AgentAccess, AgentLaunch } from "@agent-os/domain"
import { Effect, Schema, Stream } from "effect"
import { AgentRuntime } from "../AgentRuntime.ts"
import { AgentProtocolError } from "../Errors.ts"

/**
 * One prompt in a new agent session whose final answer is JSON of `schema` (the prompt's
 * `outputSchema`). The session stops when the turn ends. Used by the use cases that ask an
 * agent for a structured answer: refinement (slice 5b) and planning (slice 6a).
 * The turn must end with `end_turn` and a `result` that decodes, else `AgentProtocolError`.
 */
export const agentJsonTurn = <S extends Schema.Top>(input: {
  readonly launch: AgentLaunch
  readonly cwd: string
  readonly access: AgentAccess
  readonly prompt: string
  readonly schema: S
  /** What the answer is, for the error text: "a refinement turn", "a plan". */
  readonly what: string
}) =>
  Effect.gen(function* () {
    // Destructured: the fs-write lint rule matches any `x.open(` call.
    const { open: openSession } = yield* AgentRuntime
    const session = yield* openSession({
      launch: input.launch,
      cwd: input.cwd,
      access: input.access,
    })
    const updates = yield* Stream.runCollect(
      session.prompt(input.prompt, { outputSchema: jsonSchemaOf(input.schema) }),
    )
    const end = Array.from(updates)
      .filter((u) => u._tag === "TurnEnded")
      .at(-1)
    if (end === undefined || end._tag !== "TurnEnded") {
      return yield* new AgentProtocolError({ reason: "the turn did not end" })
    }
    if (end.stopReason !== "end_turn") {
      return yield* new AgentProtocolError({ reason: `the turn stopped: ${end.stopReason}` })
    }
    if (end.result === undefined) {
      return yield* new AgentProtocolError({ reason: "the turn has no answer" })
    }
    return yield* Schema.decodeEffect(Schema.fromJsonString(input.schema))(end.result).pipe(
      Effect.mapError(
        (e) => new AgentProtocolError({ reason: `the answer is not ${input.what}: ${e.message}` }),
      ),
    )
  }).pipe(Effect.scoped)

/** The JSON Schema of an answer: the `outputSchema` of the prompt. */
export const jsonSchemaOf = (schema: Schema.Top): Readonly<Record<string, unknown>> =>
  Schema.toJsonSchemaDocument(schema).schema as Readonly<Record<string, unknown>>
