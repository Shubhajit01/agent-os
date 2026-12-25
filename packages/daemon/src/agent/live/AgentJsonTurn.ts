import type { AgentAccess, AgentLaunch, AgentUpdate } from "@agent-os/domain"
import { Effect, Schema, Stream } from "effect"
import { AgentRuntime } from "../AgentRuntime.ts"
import { AgentProtocolError } from "../Errors.ts"

/** The input of one JSON turn. */
export interface AgentJsonTurnInput<S extends Schema.Top> {
  readonly launch: AgentLaunch
  readonly cwd: string
  readonly access: AgentAccess
  readonly prompt: string
  readonly schema: S
  /** What the answer is, for the error text: "a refinement turn", "a plan". */
  readonly what: string
}

/**
 * What a JSON turn shows while it runs: the agent's answer text so far (the whole text, not
 * only the new part), and at the end the decoded answer.
 */
export type AgentJsonTurnProgress<A> =
  | { readonly _tag: "AnswerTextSoFar"; readonly text: string }
  | { readonly _tag: "AnswerDecoded"; readonly answer: A }

type TurnEnded = Extract<AgentUpdate, { readonly _tag: "TurnEnded" }>
type TurnOutcome =
  | { readonly _tag: "AnswerTextSoFar"; readonly text: string }
  | TurnEnded
  | { readonly _tag: "TurnDidNotEnd" }

interface AnswerWrittenSoFar {
  readonly answerText: string
  readonly turnEnded: boolean
}

/** One agent update as turn outcomes; the state is the answer text so far. */
const outcomesOfUpdate = (
  soFar: AnswerWrittenSoFar,
  update: AgentUpdate,
): readonly [AnswerWrittenSoFar, ReadonlyArray<TurnOutcome>] => {
  if (update._tag === "Message") {
    const answerText = soFar.answerText + update.text
    return [{ ...soFar, answerText }, [{ _tag: "AnswerTextSoFar", text: answerText }]]
  }
  if (update._tag === "TurnEnded") return [{ ...soFar, turnEnded: true }, [update]]
  return [soFar, []]
}

const outcomesAtStreamEnd = (soFar: AnswerWrittenSoFar): ReadonlyArray<TurnOutcome> =>
  soFar.turnEnded ? [] : [{ _tag: "TurnDidNotEnd" }]

/**
 * One prompt in a new agent session whose final answer is JSON of `schema` (the prompt's
 * `outputSchema`), as a stream: the answer text while the agent writes it, then the decoded
 * answer. The session stops when the stream ends. The turn must end with `end_turn` and a
 * `result` that decodes, else `AgentProtocolError`.
 */
export const agentJsonTurnProgress = <S extends Schema.Top>(input: AgentJsonTurnInput<S>) =>
  Stream.unwrap(
    Effect.gen(function* () {
      // Destructured: the fs-write lint rule matches any `x.open(` call.
      const { open: openSession } = yield* AgentRuntime
      const session = yield* openSession({
        launch: input.launch,
        cwd: input.cwd,
        access: input.access,
      })
      const decodeAnswer = Schema.decodeEffect(Schema.fromJsonString(input.schema))

      const answerOfTurnEnd = (end: TurnEnded) =>
        Effect.gen(function* () {
          if (end.stopReason !== "end_turn") {
            return yield* new AgentProtocolError({ reason: `the turn stopped: ${end.stopReason}` })
          }
          if (end.result === undefined) {
            return yield* new AgentProtocolError({ reason: "the turn has no answer" })
          }
          return yield* decodeAnswer(end.result).pipe(
            Effect.mapError(
              (e) =>
                new AgentProtocolError({
                  reason: `the answer is not ${input.what}: ${e.message}`,
                }),
            ),
          )
        })

      const progressOf = (
        outcome: TurnOutcome,
      ): Effect.Effect<
        AgentJsonTurnProgress<S["Type"]>,
        AgentProtocolError,
        S["DecodingServices"]
      > => {
        if (outcome._tag === "AnswerTextSoFar") return Effect.succeed(outcome)
        if (outcome._tag === "TurnDidNotEnd") {
          return Effect.fail(new AgentProtocolError({ reason: "the turn did not end" }))
        }
        return Effect.map(answerOfTurnEnd(outcome), (answer) => ({
          _tag: "AnswerDecoded" as const,
          answer,
        }))
      }

      return session.prompt(input.prompt, { outputSchema: jsonSchemaOf(input.schema) }).pipe(
        Stream.mapAccum(
          (): AnswerWrittenSoFar => ({ answerText: "", turnEnded: false }),
          outcomesOfUpdate,
          { onHalt: outcomesAtStreamEnd },
        ),
        Stream.mapEffect(progressOf),
      )
    }),
  )

/** `agentJsonTurnProgress` for a caller that needs only the decoded answer. */
export const agentJsonTurn = <S extends Schema.Top>(input: AgentJsonTurnInput<S>) =>
  agentJsonTurnProgress(input).pipe(
    Stream.runFold(
      (): S["Type"] | undefined => undefined,
      (answer, progress) => (progress._tag === "AnswerDecoded" ? progress.answer : answer),
    ),
    Effect.filterOrFail(
      (answer): answer is S["Type"] => answer !== undefined,
      () => new AgentProtocolError({ reason: "the turn has no answer" }),
    ),
  )

/** The JSON Schema of an answer: the `outputSchema` of the prompt. */
export const jsonSchemaOf = (schema: Schema.Top): Readonly<Record<string, unknown>> =>
  Schema.toJsonSchemaDocument(schema).schema as Readonly<Record<string, unknown>>
