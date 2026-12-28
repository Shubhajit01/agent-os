import type { RequirementId, TaskId } from "@agent-os/domain"
import { Option, Schema } from "effect"
import { type Accessor, createSignal } from "solid-js"
import type { Point } from "../utils/graph-viewport.ts"
import type { MovedCards } from "../utils/task-graph-arrangement.ts"

const SavedCards = Schema.fromJsonString(
  Schema.Array(Schema.Tuple([Schema.String, Schema.Finite, Schema.Finite])),
)

const savedCardsKey = (requirement: RequirementId) => `agent-os.task-graph.${requirement}`

const loadMovedCards = (requirement: RequirementId): MovedCards => {
  const saved = window.localStorage.getItem(savedCardsKey(requirement))
  const cards = Option.getOrElse(Schema.decodeUnknownOption(SavedCards)(saved ?? "[]"), () => [])
  return new Map(cards.map(([task, x, y]) => [task as TaskId, { x, y }]))
}

export interface TaskArrangement {
  readonly movedCards: Accessor<MovedCards>
  readonly moveCard: (task: TaskId, place: Point) => void
  readonly saveArrangement: () => void
  /** Puts every card back where the automatic layout puts it. */
  readonly forgetArrangement: () => void
}

/**
 * Where the user put the cards of one requirement's graph. It is kept in this browser, so it is a
 * view setting and the daemon does not know it.
 */
export function createTaskArrangement(requirement: RequirementId): TaskArrangement {
  let latest = loadMovedCards(requirement)
  const [movedCards, setMovedCards] = createSignal<MovedCards>(latest)
  const show = (cards: MovedCards) => {
    latest = cards
    setMovedCards(cards)
  }
  return {
    movedCards,
    moveCard: (task, place) => show(new Map([...latest, [task, place]])),
    saveArrangement: () =>
      window.localStorage.setItem(
        savedCardsKey(requirement),
        JSON.stringify([...latest].map(([task, { x, y }]) => [task, x, y])),
      ),
    forgetArrangement: () => {
      window.localStorage.removeItem(savedCardsKey(requirement))
      show(new Map())
    },
  }
}
