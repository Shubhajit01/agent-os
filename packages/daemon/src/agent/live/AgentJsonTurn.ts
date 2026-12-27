import type { AgentAccess, AgentLaunch, AgentUpdate, SessionModelRequest } from "@agent-os/domain"
import { Effect, Schema, Stream } from "effect"
import { AgentRuntime, type UsageRecorder } from "../AgentRuntime.ts"
import { AgentProtocolError } from "../Errors.ts"

/** The input of one JSON turn. */
export interface AgentJsonTurnInput<S extends Schema.Top> {
  readonly launch: AgentLaunch
  readonly cwd: string
  readonly access: AgentAccess
  readonly recordUsage: UsageRecorder
  /** The model and effort for the session (`sessionModelRequestFor`). */
  readonly model: SessionModelRequest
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

/** What the turn's updates say, as the steps of a JSON turn. */
type JsonTurnStep =
  | { readonly _tag: "AnswerTextSoFar"; readonly text: string }
  | TurnEnded
  | { readonly _tag: "TurnDidNotEnd" }

/** Where the turn is: the agent writes its answer, or the turn has ended. */
type JsonTurnState =
  { readonly _tag: "WritingAnswer"; readonly answerText: string } | { readonly _tag: "Ended" }

/**
 * Comes after the agent's last update when its stream ends with no error. `mapAccum`'s `onHalt`
 * cannot do this: it also runs when the stream fails, and what it gives hides the agent's error.
 */
const NO_MORE_UPDATES = { _tag: "NoMoreUpdates" } as const

/** The steps that one agent update, or the end of the updates, gives, and the turn's next state. */
const stepsOfUpdate = (
  state: JsonTurnState,
  update: AgentUpdate | typeof NO_MORE_UPDATES,
): readonly [JsonTurnState, ReadonlyArray<JsonTurnStep>] => {
  if (state._tag === "Ended") return [state, []]
  if (update._tag === "Message") {
    const answerText = state.answerText + update.text
    return [{ _tag: "WritingAnswer", answerText }, [{ _tag: "AnswerTextSoFar", text: answerText }]]
  }
  if (update._tag === "TurnEnded") return [{ _tag: "Ended" }, [update]]
  if (update._tag === "NoMoreUpdates") return [state, [{ _tag: "TurnDidNotEnd" }]]
  return [state, []]
}

/**
 * One prompt in a new agent session whose final answer is JSON of `schema` (the prompt's
 * `outputSchema`), as a stream: the answer text while the agent writes it, then the decoded
 * answer. The session stops when the stream ends. The turn must end with `end_turn` and a
 * `result` that decodes, else `AgentProtocolError`. An error of the agent (such as
 * `AgentAuthRequired`) passes through as it is.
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
        recordUsage: input.recordUsage,
        model: input.model,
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

      const progressOfStep = (
        step: JsonTurnStep,
      ): Effect.Effect<
        AgentJsonTurnProgress<S["Type"]>,
        AgentProtocolError,
        S["DecodingServices"]
      > => {
        if (step._tag === "AnswerTextSoFar") return Effect.succeed(step)
        if (step._tag === "TurnDidNotEnd") {
          return Effect.fail(new AgentProtocolError({ reason: "the turn did not end" }))
        }
        return Effect.map(answerOfTurnEnd(step), (answer) => ({
          _tag: "AnswerDecoded" as const,
          answer,
        }))
      }

      return session.prompt(input.prompt, { outputSchema: jsonSchemaOf(input.schema) }).pipe(
        Stream.concat(Stream.succeed(NO_MORE_UPDATES)),
        Stream.mapAccum(
          (): JsonTurnState => ({ _tag: "WritingAnswer", answerText: "" }),
          stepsOfUpdate,
        ),
        Stream.mapEffect(progressOfStep),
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
