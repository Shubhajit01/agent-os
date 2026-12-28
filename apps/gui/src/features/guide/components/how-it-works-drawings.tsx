import type { JSX } from "@solidjs/web"

/** The frame of every step's picture: thin gray lines, and orange for one thing only. */
function Drawing(props: { children: JSX.Element }) {
  return (
    <svg
      viewBox="0 0 112 64"
      aria-hidden="true"
      class="h-16 w-28 fill-none stroke-zinc-300 stroke-[1.5]"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      {props.children}
    </svg>
  )
}

/** A card with its corner at `x`, `y`. */
function Card(props: { x: number; y: number; width: number; height: number }) {
  return (
    <rect
      class="fill-white"
      x={props.x}
      y={props.y}
      width={props.width}
      height={props.height}
      rx="5"
    />
  )
}

/** A message from the user, and the requirement that comes from it. */
export function WriteRequirementDrawing() {
  return (
    <Drawing>
      <path
        class="fill-white"
        d="M42 6h56a6 6 0 0 1 6 6v16l-6-4H42a6 6 0 0 1-6-6v-6a6 6 0 0 1 6-6z"
      />
      <path class="stroke-3" d="M46 15h46" />
      <Card x={8} y={30} width={66} height={28} />
      <circle class="stroke-brand stroke-2" cx="18" cy="39" r="2.500" />
      <circle cx="18" cy="50" r="2.500" />
      <path class="stroke-3" d="M27 39h36M27 50h26" />
    </Drawing>
  )
}

/** One requirement that splits into two tasks, and one task that waits for both. */
export function SplitIntoTasksDrawing() {
  return (
    <Drawing>
      <path d="M36 32h8M44 32c6 0 4-18 12-18M44 32c6 0 4 18 12 18M82 14c10 0 4 18 12 18M82 50c10 0 4-18 12-18" />
      <Card x={6} y={22} width={30} height={20} />
      <circle class="fill-brand stroke-none" cx="21" cy="32" r="3.500" />
      <Card x={56} y={5} width={26} height={18} />
      <Card x={56} y={41} width={26} height={18} />
      <Card x={90} y={23} width={18} height={18} />
    </Drawing>
  )
}

function CodeCopy(props: { x: number; y: number; isFirst?: boolean }) {
  return (
    <>
      <Card x={props.x} y={props.y} width={42} height={42} />
      <path
        class={["stroke-2", props.isFirst ? "stroke-brand" : "stroke-zinc-400"]}
        d={`M${props.x + 15} ${props.y + 9}l-5 5 5 5M${props.x + 27} ${props.y + 9}l5 5-5 5`}
      />
      <path
        class="stroke-3"
        d={`M${props.x + 10} ${props.y + 28}h22M${props.x + 10} ${props.y + 35}h13`}
      />
    </>
  )
}

/** Two copies of the code, side by side: one for each task. */
export function TasksInCopiesDrawing() {
  return (
    <Drawing>
      <CodeCopy x={10} y={5} isFirst />
      <CodeCopy x={60} y={17} />
    </Drawing>
  )
}

/** A task's line that passes its check and joins the main line of the code. */
export function MergedCodeDrawing() {
  return (
    <Drawing>
      <path d="M10 46h92M26 46c12 0 8-28 22-28h16c14 0 10 28 22 28" />
      <circle class="fill-white" cx="26" cy="46" r="5" />
      <circle class="fill-white" cx="86" cy="46" r="5" />
      <circle class="fill-white stroke-brand stroke-2" cx="56" cy="18" r="10" />
      <path class="stroke-brand stroke-2" d="m51 18 4 4 7-8" />
    </Drawing>
  )
}

/** A question from an agent, with its answer button. */
export function NeedsYourAnswerDrawing() {
  return (
    <Drawing>
      <Card x={8} y={10} width={96} height={44} />
      <circle class="stroke-brand stroke-2" cx="24" cy="26" r="7" />
      <path class="stroke-brand stroke-2" d="M22 24a2 2 0 1 1 2 2.500M24 29.500h.01" />
      <path class="stroke-3" d="M39 23h52M39 31h34" />
      <rect class="fill-zinc-900 stroke-none" x="68" y="40" width="28" height="8" rx="3" />
    </Drawing>
  )
}
